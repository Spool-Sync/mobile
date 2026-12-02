// The SpoolSync server's spool, filament-type, storage and spool-holder rules,
// over the standalone database. Each function mirrors the server's service of
// the same name (backend/src/services/*Service.js) and answers the same JSON,
// so the app's hooks and screens work unchanged. Keep them in step.
import type { Db, Param } from '@/local/store';
import { normalizeUuid, resolveInstanceUuid, resolveTagFormat } from '@/local/optUuid';

// ── Plumbing ────────────────────────────────────────────────────────────────

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const notFound = () => new HttpError(404, 'Record not found.');

let makeId: () => string = () => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  throw new Error('No uuid generator: call setIdGenerator() first');
};

/** The uuid generator (the app passes expo-crypto's). */
export function setIdGenerator(fn: () => string): void {
  makeId = fn;
}
export const newId = (): string => makeId();

const now = () => new Date().toISOString();
const truthy = (v: unknown) => v === true || v === 'true';
const falsy = (v: unknown) => v === false || v === 'false';
const ci = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : '');
const placeholders = (n: number) => Array(n).fill('?').join(', ');
type Row = Record<string, unknown>;

/** A SQLite value for a JSON value (booleans as 0/1). */
function sqlValue(v: unknown): Param {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

/** UPDATE table SET <the given columns> WHERE key = id. */
async function updateRow(db: Db, table: string, key: string, id: string, data: Row): Promise<void> {
  const cols = Object.keys(data);
  if (!cols.length) return;
  await db.run(
    `UPDATE ${table} SET ${cols.map((c) => `"${c}" = ?`).join(', ')} WHERE "${key}" = ?`,
    [...cols.map((c) => sqlValue(data[c])), id],
  );
}

async function insertRow(db: Db, table: string, data: Row): Promise<void> {
  const cols = Object.keys(data);
  await db.run(
    `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${placeholders(cols.length)})`,
    cols.map((c) => sqlValue(data[c])),
  );
}

/** Only the keys of `body` that are `allowed` columns. */
function columns(body: Row, allowed: readonly string[]): Row {
  const out: Row = {};
  for (const k of allowed) if (k in body) out[k] = body[k];
  return out;
}

// ── Row shapes ──────────────────────────────────────────────────────────────

const FT_COLUMNS = [
  'name', 'brand', 'color', 'colorHex', 'material', 'diameter_mm', 'density_g_cm3', 'spoolWeight_g',
  'netWeight_g', 'nozzleTempMin', 'nozzleTempMax', 'bedTempMin', 'bedTempMax', 'reorderThreshold_g',
  'optMaterialUuid', 'custom',
] as const;

const SPOOL_COLUMNS = [
  'filamentTypeId', 'initialWeight_g', 'currentWeight_g', 'coreWeight_g', 'printStartWeight_g', 'dateAdded',
  'nfcTagId', 'optInstanceUuid', 'nfcTagFormat', 'orderStatus', 'status', 'notes', 'archivedAt',
  'archiveReason', 'archiveNote',
] as const;

const LOCATION_COLUMNS = ['name', 'type', 'description'] as const;
const ZONE_COLUMNS = ['name', 'description'] as const;
const HOLDER_COLUMNS = [
  'name', 'type', 'assignmentType', 'bleDeviceId', 'channel', 'hasLoadCell', 'hasNfc', 'loadCellOffset',
  'loadCellScale', 'lastRawAdc', 'currentWeight_g', 'associatedSpoolId', 'storageLocationId',
] as const;

export function filamentTypeOut(r: Row): Row {
  return { ...r, custom: !!r.custom };
}

// ── Spools: loading with relations ──────────────────────────────────────────

/** Spools with the relations the server's spoolInclude adds. */
async function withRelations(db: Db, rows: Row[]): Promise<Row[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.spoolId as string);
  const typeIds = [...new Set(rows.map((r) => r.filamentTypeId as string))];
  const [types, links, holders] = await Promise.all([
    db.all(`SELECT * FROM filament_types WHERE filamentTypeId IN (${placeholders(typeIds.length)})`, typeIds),
    db.all(
      `SELECT l.*, s.storageLocationId AS _id, s.name AS _name, s.type AS _type, s.description AS _desc,
              s.createdAt AS _c, s.updatedAt AS _u
         FROM storage_location_spools l JOIN storage_locations s ON s.storageLocationId = l.storageLocationId
        WHERE l.spoolId IN (${placeholders(ids.length)})`,
      ids,
    ),
    db.all(
      `SELECT spoolHolderId, name, currentWeight_g, associatedSpoolId FROM spool_holders
        WHERE associatedSpoolId IN (${placeholders(ids.length)})`,
      ids,
    ),
  ]);
  const typeById = new Map(types.map((t) => [t.filamentTypeId, filamentTypeOut(t)]));
  const linksBySpool = new Map<string, Row[]>();
  for (const l of links) {
    const { _id, _name, _type, _desc, _c, _u, ...link } = l;
    const list = linksBySpool.get(l.spoolId as string) ?? [];
    list.push({
      ...link,
      storageLocation: { storageLocationId: _id, name: _name, type: _type, description: _desc, createdAt: _c, updatedAt: _u },
    });
    linksBySpool.set(l.spoolId as string, list);
  }
  const holderBySpool = new Map(holders.map((h) => [h.associatedSpoolId, h]));
  return rows.map((r) => {
    const h = holderBySpool.get(r.spoolId);
    return {
      ...r,
      filamentType: typeById.get(r.filamentTypeId) ?? null,
      spoolHolder: h
        ? { spoolHolderId: h.spoolHolderId, name: h.name, currentWeight_g: h.currentWeight_g, attachedPrinterId: null, attachedPrinter: null }
        : null,
      storageLocations: linksBySpool.get(r.spoolId as string) ?? [],
    };
  });
}

export async function getSpool(db: Db, spoolId: string): Promise<Row> {
  const row = await db.get('SELECT * FROM spools WHERE spoolId = ?', [spoolId]);
  if (!row) throw notFound();
  return (await withRelations(db, [row]))[0];
}

async function allSpoolsFull(db: Db): Promise<Row[]> {
  return withRelations(db, await db.all('SELECT * FROM spools'));
}

async function addReading(db: Db, spoolId: string, weight_g: number, source: string): Promise<void> {
  await insertRow(db, 'weight_history', { id: newId(), spoolId, weight_g, source, recordedAt: now() });
}

// ── Spools ──────────────────────────────────────────────────────────────────

export async function createSpool(db: Db, body: Row): Promise<Row> {
  const {
    filamentTypeData, storageLocationId, filamentTypeSpoolWeight_g, filamentTypeReorderThreshold_g,
  } = body as Record<string, unknown> & { filamentTypeData?: Row };
  const spoolData = columns(body, SPOOL_COLUMNS);
  let filamentTypeId = spoolData.filamentTypeId as string | undefined;

  return db.tx(async () => {
    // A type picked from the catalogue rather than the database: find or create it.
    if (!filamentTypeId && filamentTypeData) {
      const existing = await db.get<Row>(
        `SELECT filamentTypeId FROM filament_types
          WHERE brand = ? AND name = ? AND material = ? AND color IS ?`,
        [sqlValue(filamentTypeData.brand), sqlValue(filamentTypeData.name), sqlValue(filamentTypeData.material), sqlValue(filamentTypeData.color)],
      );
      if (existing) {
        filamentTypeId = existing.filamentTypeId as string;
        const ft: Row = {};
        if (filamentTypeData.spoolWeight_g !== undefined) ft.spoolWeight_g = filamentTypeData.spoolWeight_g;
        if (filamentTypeReorderThreshold_g !== undefined) ft.reorderThreshold_g = filamentTypeReorderThreshold_g;
        if (Object.keys(ft).length) await updateRow(db, 'filament_types', 'filamentTypeId', filamentTypeId, { ...ft, updatedAt: now() });
      } else {
        filamentTypeId = newId();
        const t = now();
        await insertRow(db, 'filament_types', {
          filamentTypeId,
          brand: filamentTypeData.brand,
          name: filamentTypeData.name,
          material: filamentTypeData.material,
          color: filamentTypeData.color ?? null,
          colorHex: filamentTypeData.colorHex ?? null,
          diameter_mm: filamentTypeData.diameter_mm ?? 1.75,
          density_g_cm3: filamentTypeData.density_g_cm3 ?? null,
          spoolWeight_g: filamentTypeData.spoolWeight_g ?? 200,
          reorderThreshold_g: filamentTypeReorderThreshold_g ?? null,
          custom: filamentTypeData.custom ?? false,
          createdAt: t,
          updatedAt: t,
        });
      }
    }
    if (!filamentTypeId) throw new HttpError(400, 'A filament type is required.');
    if (!(await db.get('SELECT 1 FROM filament_types WHERE filamentTypeId = ?', [filamentTypeId]))) {
      throw new HttpError(400, 'Unknown filament type.');
    }
    if (filamentTypeSpoolWeight_g !== undefined && filamentTypeData === undefined) {
      await updateRow(db, 'filament_types', 'filamentTypeId', filamentTypeId, { spoolWeight_g: filamentTypeSpoolWeight_g, updatedAt: now() });
    }

    const initial = Number(spoolData.initialWeight_g);
    if (!Number.isFinite(initial)) throw new HttpError(400, 'initialWeight_g is required.');
    const nfcTagId = typeof spoolData.nfcTagId === 'string' && spoolData.nfcTagId ? spoolData.nfcTagId.toLowerCase() : null;
    const t = now();
    const spoolId = newId();
    const current = spoolData.currentWeight_g ?? initial;
    await insertRow(db, 'spools', {
      ...spoolData,
      spoolId,
      filamentTypeId,
      initialWeight_g: initial,
      currentWeight_g: current,
      dateAdded: spoolData.dateAdded ?? t,
      nfcTagId,
      optInstanceUuid: resolveInstanceUuid(spoolData.optInstanceUuid, nfcTagId),
      nfcTagFormat: resolveTagFormat(spoolData.nfcTagFormat, nfcTagId, spoolData.optInstanceUuid),
      orderStatus: spoolData.orderStatus ?? 'IN_STOCK',
      status: spoolData.status ?? 'ACTIVE',
      createdAt: t,
      updatedAt: t,
    });
    await addReading(db, spoolId, Number(current), 'manual');
    if (storageLocationId) {
      await insertRow(db, 'storage_location_spools', { storageLocationId, spoolId, zoneId: null, linkedAt: t });
    }
    return getSpool(db, spoolId);
  });
}

const ORDER_RANK: Record<string, number> = { IN_STOCK: 0, REORDER_NEEDED: 1, ORDERED: 2, DELIVERED: 3 };

export function hexToHue(hex: unknown): number {
  if (typeof hex !== 'string' || hex.length < 7) return 361;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 0.001) return 361;
  let h;
  if (max === r) h = (((g - b) / d) % 6) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return h < 0 ? h + 360 : h;
}

type Cmp = (a: Row, b: Row) => number;
const ft = (s: Row) => (s.filamentType ?? {}) as Row;
const byStr = (get: (s: Row) => unknown, dir: number): Cmp => (a, b) =>
  dir * String(get(a) ?? '').localeCompare(String(get(b) ?? ''));
const byNum = (get: (s: Row) => number, dir: number): Cmp => (a, b) => dir * (get(a) - get(b));
/** Nulls last whatever the direction, as Prisma's { nulls: 'last' }. */
const nullsLast = (get: (s: Row) => unknown, dir: number): Cmp => (a, b) => {
  const x = get(a), y = get(b);
  if (x == null && y == null) return 0;
  if (x == null) return 1;
  if (y == null) return -1;
  return dir * String(x).localeCompare(String(y));
};
const chain = (...cmps: Cmp[]): Cmp => (a, b) => {
  for (const c of cmps) {
    const r = c(a, b);
    if (r !== 0) return r;
  }
  return 0;
};

export async function listSpools(db: Db, q: Row = {}): Promise<Row> {
  const pg = parseInt(String(q.page)) || 1;
  const ps = Math.min(parseInt(String(q.pageSize)) || 25, 200);
  const dir = q.sortOrder === 'asc' ? 1 : -1;

  let items = await allSpoolsFull(db);
  // No printers in standalone mode: nothing sits on a printer's tool.
  if (q.printerId) items = [];
  if (!truthy(q.includeSpent)) items = items.filter((s) => s.status !== 'SPENT');
  if (q.orderStatus) items = items.filter((s) => s.orderStatus === q.orderStatus);
  if (truthy(q.archived)) items = items.filter((s) => s.archivedAt != null);
  if (falsy(q.archived)) items = items.filter((s) => s.archivedAt == null);
  if (q.filamentTypeId) items = items.filter((s) => s.filamentTypeId === q.filamentTypeId);
  if (q.locationId) {
    items = items.filter((s) => (s.storageLocations as Row[]).some((l) => l.storageLocationId === q.locationId));
  }
  if (q.material) items = items.filter((s) => ft(s).material === q.material);
  if (q.color) items = items.filter((s) => ft(s).color === q.color);
  if (q.search) {
    const needle = ci(q.search);
    items = items.filter((s) =>
      [ft(s).brand, ft(s).name, ft(s).material, ft(s).color, s.nfcTagId, s.notes].some((v) => ci(v).includes(needle)),
    );
  }

  const group: Cmp | null =
    q.groupBy === 'material' && q.sortBy !== 'material' ? byStr((s) => ft(s).material, 1)
      : q.groupBy === 'brand' && q.sortBy !== 'brand' ? byStr((s) => ft(s).brand, 1)
        : null;

  let order: Cmp;
  if (q.sortBy === 'hue') {
    const groupHue = q.groupBy === 'material' ? byStr((s) => ft(s).material, 1)
      : q.groupBy === 'brand' ? byStr((s) => ft(s).brand, 1) : null;
    order = chain(...(groupHue ? [groupHue] : []), byNum((s) => hexToHue(ft(s).colorHex), dir));
  } else {
    const sorts: Record<string, Cmp[]> = {
      weight: [byNum((s) => Number(s.currentWeight_g), dir)],
      createdAt: [byStr((s) => s.createdAt, dir)],
      brand: [byStr((s) => ft(s).brand, dir), byStr((s) => ft(s).name, dir)],
      material: [byStr((s) => ft(s).material, dir)],
      orderStatus: [byNum((s) => ORDER_RANK[s.orderStatus as string] ?? 9, dir)],
      nfcTagId: [nullsLast((s) => s.nfcTagFormat, dir), nullsLast((s) => s.nfcTagId, dir)],
    };
    const primary = sorts[q.sortBy as string] ?? sorts.createdAt;
    order = chain(...(group ? [group] : []), ...primary, byStr((s) => s.spoolId, 1));
  }
  items.sort(order);
  return { items: items.slice((pg - 1) * ps, pg * ps), total: items.length, page: pg, pageSize: ps };
}

export async function spoolFilters(db: Db, q: Row = {}): Promise<Row> {
  const spools = await allSpoolsFull(db);
  const live = truthy(q.includeSpent) ? spools : spools.filter((s) => s.status !== 'SPENT');
  const inLoc = (s: Row) =>
    !q.locationId || (s.storageLocations as Row[]).some((l) => l.storageLocationId === q.locationId);

  const forMaterials = live.filter((s) => (!q.color || ft(s).color === q.color) && inLoc(s));
  const forColors = live.filter((s) => (!q.material || ft(s).material === q.material) && inLoc(s));
  const forLocations = live.filter(
    (s) => (!q.material || ft(s).material === q.material) && (!q.color || ft(s).color === q.color),
  );

  const materials = [...new Set(forMaterials.map((s) => ft(s).material as string))].sort();
  const seen = new Set<string>();
  const colors = forColors
    .filter((s) => ft(s).color != null)
    .map((s) => ({ color: ft(s).color as string, colorHex: (ft(s).colorHex as string) ?? null }))
    .sort((a, b) => a.color.localeCompare(b.color) || String(a.colorHex).localeCompare(String(b.colorHex)))
    .filter((c) => !seen.has(c.color) && !!seen.add(c.color));
  const locs = new Map<string, string>();
  for (const s of forLocations) {
    for (const l of s.storageLocations as Row[]) {
      locs.set(l.storageLocationId as string, (l.storageLocation as Row).name as string);
    }
  }
  const locations = [...locs]
    .map(([storageLocationId, name]) => ({ storageLocationId, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { materials, colors, locations };
}

export async function findByNfc(db: Db, nfcTagId: string): Promise<Row> {
  const row = await db.get('SELECT * FROM spools WHERE nfcTagId = ?', [nfcTagId.toLowerCase()]);
  if (!row) throw new HttpError(404, 'No spool with that NFC tag');
  return (await withRelations(db, [row]))[0];
}

export async function findByOpt(db: Db, uuid: string): Promise<Row> {
  const opt = normalizeUuid(uuid);
  const row = opt ? await db.get('SELECT * FROM spools WHERE optInstanceUuid = ?', [opt]) : null;
  if (!row) throw new HttpError(404, 'No spool with that OpenPrintTag instance UUID');
  return (await withRelations(db, [row]))[0];
}

export async function updateSpool(db: Db, spoolId: string, body: Row): Promise<Row> {
  const { storageLocationId, filamentTypeSpoolWeight_g, filamentTypeReorderThreshold_g } = body;
  const data = columns(body, SPOOL_COLUMNS);
  return db.tx(async () => {
    const current = await db.get<Row>('SELECT * FROM spools WHERE spoolId = ?', [spoolId]);
    if (!current) throw notFound();

    if ('nfcTagId' in data) data.nfcTagId = typeof data.nfcTagId === 'string' && data.nfcTagId ? data.nfcTagId.toLowerCase() : null;
    if ('optInstanceUuid' in data || 'nfcTagId' in data || 'nfcTagFormat' in data) {
      const nfcTagId = 'nfcTagId' in data ? data.nfcTagId : current.nfcTagId;
      const sameTag = !!nfcTagId && nfcTagId === current.nfcTagId;
      const sent = data.optInstanceUuid;
      if ('optInstanceUuid' in data || 'nfcTagId' in data) {
        data.optInstanceUuid = sameTag && !normalizeUuid(data.optInstanceUuid)
          ? current.optInstanceUuid
          : resolveInstanceUuid(data.optInstanceUuid, nfcTagId);
      }
      data.nfcTagFormat = resolveTagFormat(data.nfcTagFormat, nfcTagId, sent) ?? (sameTag ? current.nfcTagFormat : null);
    }
    if ('archivedAt' in data && !data.archivedAt) {
      data.archivedAt = null;
      data.archiveReason = null;
      data.archiveNote = null;
    }
    await updateRow(db, 'spools', 'spoolId', spoolId, { ...data, updatedAt: now() });

    if (storageLocationId !== undefined) {
      await db.run('DELETE FROM storage_location_spools WHERE spoolId = ?', [spoolId]);
      if (storageLocationId) {
        await insertRow(db, 'storage_location_spools', { storageLocationId, spoolId, zoneId: null, linkedAt: now() });
      }
    }
    if (filamentTypeSpoolWeight_g !== undefined || filamentTypeReorderThreshold_g !== undefined) {
      const typeId = (data.filamentTypeId ?? current.filamentTypeId) as string;
      await updateRow(db, 'filament_types', 'filamentTypeId', typeId, {
        ...(filamentTypeSpoolWeight_g !== undefined && { spoolWeight_g: filamentTypeSpoolWeight_g }),
        ...(filamentTypeReorderThreshold_g !== undefined && { reorderThreshold_g: filamentTypeReorderThreshold_g }),
        updatedAt: now(),
      });
    }
    if (data.currentWeight_g !== undefined && Number(data.currentWeight_g) !== current.currentWeight_g) {
      await addReading(db, spoolId, Number(data.currentWeight_g), 'manual');
    }
    return getSpool(db, spoolId);
  });
}

export async function removeSpool(db: Db, spoolId: string): Promise<void> {
  await db.tx(async () => {
    if (!(await db.get('SELECT 1 FROM spools WHERE spoolId = ?', [spoolId]))) throw notFound();
    await db.run('DELETE FROM storage_location_spools WHERE spoolId = ?', [spoolId]);
    await db.run('DELETE FROM weight_history WHERE spoolId = ?', [spoolId]);
    await db.run('UPDATE spool_holders SET associatedSpoolId = NULL WHERE associatedSpoolId = ?', [spoolId]);
    await db.run('DELETE FROM spools WHERE spoolId = ?', [spoolId]);
  });
}

export async function associateLocation(db: Db, spoolId: string, body: Row): Promise<Row> {
  if (body.type === 'storage' && body.storageLocationId) {
    await db.run(
      `INSERT INTO storage_location_spools (storageLocationId, spoolId, zoneId, linkedAt) VALUES (?, ?, NULL, ?)
       ON CONFLICT (storageLocationId, spoolId) DO NOTHING`,
      [String(body.storageLocationId), spoolId, now()],
    );
  }
  return getSpool(db, spoolId);
}

export async function updateWeight(db: Db, spoolId: string, weight_g: number, source = 'scale'): Promise<Row> {
  if (!Number.isFinite(weight_g)) throw new HttpError(400, 'weight_g must be a number.');
  return db.tx(async () => {
    const before = await getSpool(db, spoolId);
    await updateRow(db, 'spools', 'spoolId', spoolId, { currentWeight_g: weight_g, updatedAt: now() });
    await addReading(db, spoolId, weight_g, source);
    const type = (before.filamentType ?? {}) as Row;
    const threshold = type.reorderThreshold_g as number | null;
    if (threshold && weight_g <= threshold && before.orderStatus === 'IN_STOCK') {
      await updateRow(db, 'spools', 'spoolId', spoolId, { orderStatus: 'REORDER_NEEDED' });
    }
    const shell = (type.spoolWeight_g as number | null) ?? 200;
    if (weight_g - shell <= 0 && before.status === 'ACTIVE') {
      await updateRow(db, 'spools', 'spoolId', spoolId, { status: 'SPENT' });
    }
    return getSpool(db, spoolId);
  });
}

export async function markSpent(db: Db, spoolId: string, spent = true): Promise<Row> {
  await getSpool(db, spoolId);
  await updateRow(db, 'spools', 'spoolId', spoolId, { status: spent ? 'SPENT' : 'ACTIVE', updatedAt: now() });
  return getSpool(db, spoolId);
}

export async function refill(db: Db, spoolId: string, body: Row = {}): Promise<Row> {
  return db.tx(async () => {
    const existing = await getSpool(db, spoolId);
    const initial = (body.initialWeight_g as number | undefined) ?? (existing.initialWeight_g as number);
    await updateRow(db, 'spools', 'spoolId', spoolId, {
      status: 'ACTIVE',
      filamentTypeId: (body.filamentTypeId as string | undefined) ?? existing.filamentTypeId,
      initialWeight_g: initial,
      currentWeight_g: initial,
      printStartWeight_g: null,
      updatedAt: now(),
    });
    await addReading(db, spoolId, initial, 'refill');
    return getSpool(db, spoolId);
  });
}

export async function linkNfc(db: Db, spoolId: string, body: Row): Promise<Row> {
  const tag = typeof body.nfcTagId === 'string' && body.nfcTagId ? body.nfcTagId.toLowerCase() : null;
  const current = await db.get<Row>('SELECT nfcTagId, optInstanceUuid, nfcTagFormat FROM spools WHERE spoolId = ?', [spoolId]);
  if (!current) throw notFound();
  const sameTag = !!tag && tag === current.nfcTagId;
  await updateRow(db, 'spools', 'spoolId', spoolId, {
    nfcTagId: tag,
    optInstanceUuid: sameTag && !normalizeUuid(body.optInstanceUuid)
      ? current.optInstanceUuid
      : resolveInstanceUuid(body.optInstanceUuid, tag),
    nfcTagFormat: resolveTagFormat(body.nfcTagFormat, tag, body.optInstanceUuid) ?? (sameTag ? current.nfcTagFormat : null),
    updatedAt: now(),
  });
  return getSpool(db, spoolId);
}

export async function history(db: Db, spoolId: string, days = 90): Promise<Row[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  return db.all(
    `SELECT id, weight_g, source, recordedAt FROM weight_history
      WHERE spoolId = ? AND recordedAt >= ? ORDER BY recordedAt ASC`,
    [spoolId, since],
  );
}

export async function usageTrend(db: Db, days = 30): Promise<Row[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const rows = await db.all<{ day: string; total: number }>(
    `SELECT substr(wh.recordedAt, 1, 10) AS day,
            SUM(MAX(0, wh.weight_g - COALESCE(ft.spoolWeight_g, 200))) AS total
       FROM weight_history wh
       JOIN spools s ON s.spoolId = wh.spoolId
       JOIN filament_types ft ON ft.filamentTypeId = s.filamentTypeId
      WHERE wh.recordedAt >= ?
      GROUP BY day ORDER BY day ASC`,
    [since],
  );
  return rows.map((r) => ({ date: r.day, total_g: Math.round(Number(r.total)) }));
}

export async function usageTrendByType(db: Db, days = 30): Promise<Row[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  // Each spool counts its last reading of the day, as on the server.
  const rows = await db.all<Row>(
    `WITH ranked AS (
       SELECT wh.spoolId, substr(wh.recordedAt, 1, 10) AS day, wh.weight_g,
              ROW_NUMBER() OVER (PARTITION BY wh.spoolId, substr(wh.recordedAt, 1, 10) ORDER BY wh.recordedAt DESC) AS n
         FROM weight_history wh WHERE wh.recordedAt >= ?
     )
     SELECT r.day, ft.filamentTypeId, ft.brand, ft.name, ft.colorHex, ft.color,
            SUM(MAX(0, r.weight_g - COALESCE(s.coreWeight_g, ft.spoolWeight_g, 200))) AS total
       FROM ranked r
       JOIN spools s ON s.spoolId = r.spoolId
       JOIN filament_types ft ON ft.filamentTypeId = s.filamentTypeId
      WHERE r.n = 1
      GROUP BY r.day, ft.filamentTypeId
      ORDER BY ft.filamentTypeId, r.day ASC`,
    [since],
  );
  const series = new Map<string, Row & { data: Row[] }>();
  for (const r of rows) {
    const id = r.filamentTypeId as string;
    if (!series.has(id)) {
      series.set(id, {
        filamentTypeId: id,
        label: `${r.brand} ${r.name}${r.color ? ` (${r.color})` : ''}`,
        colorHex: r.colorHex || null,
        data: [],
      });
    }
    series.get(id)!.data.push({ date: r.day, total_g: Math.round(Number(r.total)) });
  }
  return [...series.values()];
}

// ── Filament types ──────────────────────────────────────────────────────────

const distinct = (rows: Row[], key: string) =>
  [...new Set(rows.map((r) => r[key] as string).filter(Boolean))].sort((a, b) => a.localeCompare(b));

export async function listBrands(db: Db): Promise<string[]> {
  return distinct(await db.all('SELECT DISTINCT brand FROM filament_types'), 'brand');
}

export async function listMaterialTypes(db: Db, brand: string): Promise<string[]> {
  return distinct(await db.all('SELECT DISTINCT material FROM filament_types WHERE brand = ? COLLATE NOCASE', [brand]), 'material');
}

export async function listMaterials(db: Db, brand: string, materialType: string): Promise<string[]> {
  return distinct(
    await db.all('SELECT DISTINCT name FROM filament_types WHERE brand = ? COLLATE NOCASE AND material = ? COLLATE NOCASE', [brand, materialType]),
    'name',
  );
}

/**
 * The server answers brand + material from the online filament database; here
 * the catalogue is the local table, so the same query is an exact match.
 */
export async function listFilamentTypes(db: Db, q: Row = {}): Promise<Row[]> {
  const where: string[] = [];
  const params: Param[] = [];
  const exact = q.brand && q.material && q.custom === undefined;
  if (q.brand) {
    where.push(exact ? 'brand = ? COLLATE NOCASE' : 'brand LIKE ?');
    params.push(exact ? String(q.brand) : `%${q.brand}%`);
  }
  if (q.material) {
    where.push(exact ? 'material = ? COLLATE NOCASE' : 'material LIKE ?');
    params.push(exact ? String(q.material) : `%${q.material}%`);
  }
  if (q.name) {
    where.push(exact ? 'name = ? COLLATE NOCASE' : 'name LIKE ?');
    params.push(exact ? String(q.name) : `%${q.name}%`);
  }
  if (q.custom !== undefined) {
    where.push('custom = ?');
    params.push(truthy(q.custom) ? 1 : 0);
  }
  const rows = await db.all(
    `SELECT * FROM filament_types ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY brand, name`,
    params,
  );
  return rows.map(filamentTypeOut);
}

export async function searchFilamentTypes(db: Db, query: string): Promise<Row[]> {
  if (!query) return listFilamentTypes(db);
  const like = `%${query}%`;
  const rows = await db.all(
    'SELECT * FROM filament_types WHERE name LIKE ? OR brand LIKE ? OR material LIKE ? ORDER BY brand, name LIMIT 50',
    [like, like, like],
  );
  return rows.map(filamentTypeOut);
}

export async function getFilamentType(db: Db, id: string): Promise<Row> {
  const row = await db.get('SELECT * FROM filament_types WHERE filamentTypeId = ?', [id]);
  if (!row) throw notFound();
  return filamentTypeOut(row);
}

export async function createFilamentType(db: Db, body: Row): Promise<Row> {
  const data = columns(body, FT_COLUMNS);
  if (!data.name || !data.brand || !data.material) throw new HttpError(400, 'name, brand and material are required.');
  const id = newId();
  const t = now();
  await insertRow(db, 'filament_types', { ...data, filamentTypeId: id, custom: true, createdAt: t, updatedAt: t });
  return getFilamentType(db, id);
}

export async function updateFilamentType(db: Db, id: string, body: Row): Promise<Row> {
  await getFilamentType(db, id);
  await updateRow(db, 'filament_types', 'filamentTypeId', id, { ...columns(body, FT_COLUMNS), updatedAt: now() });
  return getFilamentType(db, id);
}

export async function removeFilamentType(db: Db, id: string): Promise<void> {
  await getFilamentType(db, id);
  if (await db.get('SELECT 1 FROM spools WHERE filamentTypeId = ? LIMIT 1', [id])) {
    throw new HttpError(409, 'Spools still use this filament type.');
  }
  await db.run('DELETE FROM filament_types WHERE filamentTypeId = ?', [id]);
}

// ── Storage locations and zones ─────────────────────────────────────────────

/** Locations with the relations the server's locationInclude adds. */
async function locationsFull(db: Db, ids?: string[]): Promise<Row[]> {
  const locs = ids
    ? await db.all(`SELECT * FROM storage_locations WHERE storageLocationId IN (${placeholders(ids.length)})`, ids)
    : await db.all('SELECT * FROM storage_locations');
  if (!locs.length) return [];
  const locIds = locs.map((l) => l.storageLocationId as string);
  const [zones, links] = await Promise.all([
    db.all(`SELECT * FROM storage_zones WHERE storageLocationId IN (${placeholders(locIds.length)}) ORDER BY createdAt ASC`, locIds),
    db.all(`SELECT * FROM storage_location_spools WHERE storageLocationId IN (${placeholders(locIds.length)})`, locIds),
  ]);
  const spoolIds = [...new Set(links.map((l) => l.spoolId as string))];
  const spools = spoolIds.length
    ? await db.all(`SELECT * FROM spools WHERE spoolId IN (${placeholders(spoolIds.length)})`, spoolIds)
    : [];
  const typeIds = [...new Set(spools.map((s) => s.filamentTypeId as string))];
  const types = typeIds.length
    ? await db.all(`SELECT * FROM filament_types WHERE filamentTypeId IN (${placeholders(typeIds.length)})`, typeIds)
    : [];
  const typeById = new Map(types.map((t) => [t.filamentTypeId, filamentTypeOut(t)]));
  const spoolById = new Map(spools.map((s) => [s.spoolId, { ...s, filamentType: typeById.get(s.filamentTypeId) ?? null }]));
  const zoneById = new Map(zones.map((z) => [z.zoneId, z]));
  const linkOut = (l: Row, withZone: boolean) => ({
    ...l,
    spool: spoolById.get(l.spoolId) ?? null,
    ...(withZone && { zone: l.zoneId ? { zoneId: l.zoneId, name: (zoneById.get(l.zoneId) ?? {}).name } : null }),
  });
  return locs.map((loc) => ({
    ...loc,
    spools: links.filter((l) => l.storageLocationId === loc.storageLocationId).map((l) => linkOut(l, true)),
    zones: zones
      .filter((z) => z.storageLocationId === loc.storageLocationId)
      .map((z) => ({ ...z, spools: links.filter((l) => l.zoneId === z.zoneId).map((l) => linkOut(l, false)) })),
  }));
}

export async function listLocations(db: Db): Promise<Row[]> {
  return (await locationsFull(db)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export async function getLocation(db: Db, id: string): Promise<Row> {
  const [loc] = await locationsFull(db, [id]);
  if (!loc) throw notFound();
  return loc;
}

export async function createLocation(db: Db, body: Row): Promise<Row> {
  const data = columns(body, LOCATION_COLUMNS);
  if (!data.name) throw new HttpError(400, 'A name is required.');
  const id = newId();
  const t = now();
  await insertRow(db, 'storage_locations', { type: 'OTHER', ...data, storageLocationId: id, createdAt: t, updatedAt: t });
  return getLocation(db, id);
}

export async function updateLocation(db: Db, id: string, body: Row): Promise<Row> {
  await getLocation(db, id);
  await updateRow(db, 'storage_locations', 'storageLocationId', id, { ...columns(body, LOCATION_COLUMNS), updatedAt: now() });
  return getLocation(db, id);
}

export async function removeLocation(db: Db, id: string): Promise<void> {
  await getLocation(db, id);
  await db.tx(async () => {
    await db.run('DELETE FROM storage_location_spools WHERE storageLocationId = ?', [id]);
    await db.run('DELETE FROM storage_zones WHERE storageLocationId = ?', [id]);
    await db.run('UPDATE spool_holders SET storageLocationId = NULL WHERE storageLocationId = ?', [id]);
    await db.run('DELETE FROM storage_locations WHERE storageLocationId = ?', [id]);
  });
}

export async function linkSpoolToLocation(db: Db, id: string, spoolId: string): Promise<Row> {
  await getLocation(db, id);
  await getSpool(db, spoolId);
  await db.run(
    `INSERT INTO storage_location_spools (storageLocationId, spoolId, zoneId, linkedAt) VALUES (?, ?, NULL, ?)
     ON CONFLICT (storageLocationId, spoolId) DO NOTHING`,
    [id, spoolId, now()],
  );
  return getLocation(db, id);
}

export async function unlinkSpoolFromLocation(db: Db, id: string, spoolId: string): Promise<Row> {
  const { changes } = await db.run('DELETE FROM storage_location_spools WHERE storageLocationId = ? AND spoolId = ?', [id, spoolId]);
  if (!changes) throw notFound();
  return getLocation(db, id);
}

async function zoneFull(db: Db, zoneId: string): Promise<Row> {
  const zone = await db.get<Row>('SELECT * FROM storage_zones WHERE zoneId = ?', [zoneId]);
  if (!zone) throw notFound();
  const loc = await getLocation(db, zone.storageLocationId as string);
  return ((loc.zones as Row[]).find((z) => z.zoneId === zoneId) ?? zone) as Row;
}

export async function listZones(db: Db, locationId: string): Promise<Row[]> {
  return (await getLocation(db, locationId)).zones as Row[];
}

export async function createZone(db: Db, locationId: string, body: Row): Promise<Row> {
  await getLocation(db, locationId);
  const data = columns(body, ZONE_COLUMNS);
  if (!data.name) throw new HttpError(400, 'A name is required.');
  const zoneId = newId();
  const t = now();
  await insertRow(db, 'storage_zones', { ...data, zoneId, storageLocationId: locationId, createdAt: t, updatedAt: t });
  return zoneFull(db, zoneId);
}

export async function updateZone(db: Db, zoneId: string, body: Row): Promise<Row> {
  await zoneFull(db, zoneId);
  await updateRow(db, 'storage_zones', 'zoneId', zoneId, { ...columns(body, ZONE_COLUMNS), updatedAt: now() });
  return zoneFull(db, zoneId);
}

export async function removeZone(db: Db, zoneId: string): Promise<void> {
  await zoneFull(db, zoneId);
  await db.tx(async () => {
    await db.run('UPDATE storage_location_spools SET zoneId = NULL WHERE zoneId = ?', [zoneId]);
    await db.run('DELETE FROM storage_zones WHERE zoneId = ?', [zoneId]);
  });
}

export async function assignSpoolToZone(db: Db, zoneId: string, spoolId: string): Promise<void> {
  const zone = await zoneFull(db, zoneId);
  await getSpool(db, spoolId);
  await db.run(
    `INSERT INTO storage_location_spools (storageLocationId, spoolId, zoneId, linkedAt) VALUES (?, ?, ?, ?)
     ON CONFLICT (storageLocationId, spoolId) DO UPDATE SET zoneId = excluded.zoneId`,
    [zone.storageLocationId as string, spoolId, zoneId, now()],
  );
}

export async function removeSpoolFromZone(db: Db, zoneId: string, spoolId: string): Promise<void> {
  const zone = await zoneFull(db, zoneId);
  const { changes } = await db.run(
    'UPDATE storage_location_spools SET zoneId = NULL WHERE storageLocationId = ? AND spoolId = ?',
    [zone.storageLocationId as string, spoolId],
  );
  if (!changes) throw notFound();
}

// ── Spool holders (Bluetooth scale channels) ────────────────────────────────

async function holdersFull(db: Db, where = '', params: Param[] = []): Promise<Row[]> {
  const rows = await db.all(`SELECT * FROM spool_holders ${where} ORDER BY name ASC`, params);
  if (!rows.length) return [];
  const spoolIds = rows.map((r) => r.associatedSpoolId as string).filter(Boolean);
  const spools = spoolIds.length
    ? await withRelations(db, await db.all(`SELECT * FROM spools WHERE spoolId IN (${placeholders(spoolIds.length)})`, spoolIds))
    : [];
  const locIds = rows.map((r) => r.storageLocationId as string).filter(Boolean);
  const locs = locIds.length
    ? await db.all(`SELECT storageLocationId, name FROM storage_locations WHERE storageLocationId IN (${placeholders(locIds.length)})`, locIds)
    : [];
  const spoolById = new Map(spools.map((s) => [s.spoolId, s]));
  const locById = new Map(locs.map((l) => [l.storageLocationId, l]));
  return rows.map((r) => ({
    ...r,
    hasLoadCell: !!r.hasLoadCell,
    hasNfc: !!r.hasNfc,
    attachedPrinterId: null,
    attachedPrinter: null,
    associatedSpool: r.associatedSpoolId ? spoolById.get(r.associatedSpoolId) ?? null : null,
    storageLocation: r.storageLocationId ? locById.get(r.storageLocationId) ?? null : null,
    // The scale board, as the server's esp32Device: the app finds it over
    // Bluetooth by uniqueDeviceId. No server sees it, so no online state.
    esp32Device: r.bleDeviceId
      ? { deviceId: r.bleDeviceId, name: `SpoolSync-${String(r.bleDeviceId).slice(0, 8)}`, uniqueDeviceId: r.bleDeviceId, lastSeen: null }
      : null,
  }));
}

export async function listHolders(db: Db, q: Row = {}): Promise<Row[]> {
  if (q.assignmentType) return holdersFull(db, 'WHERE assignmentType = ?', [String(q.assignmentType)]);
  return holdersFull(db);
}

export async function getHolder(db: Db, id: string): Promise<Row> {
  const [h] = await holdersFull(db, 'WHERE spoolHolderId = ?', [id]);
  if (!h) throw notFound();
  return h;
}

export async function createHolder(db: Db, body: Row): Promise<Row> {
  const data = columns(body, HOLDER_COLUMNS);
  if (!data.name) throw new HttpError(400, 'A name is required.');
  const id = newId();
  const t = now();
  await insertRow(db, 'spool_holders', { ...data, spoolHolderId: id, createdAt: t, updatedAt: t });
  return getHolder(db, id);
}

export async function updateHolder(db: Db, id: string, body: Row): Promise<Row> {
  await getHolder(db, id);
  await updateRow(db, 'spool_holders', 'spoolHolderId', id, { ...columns(body, HOLDER_COLUMNS), updatedAt: now() });
  return getHolder(db, id);
}

export async function removeHolder(db: Db, id: string): Promise<void> {
  await getHolder(db, id);
  await db.run('DELETE FROM spool_holders WHERE spoolHolderId = ?', [id]);
}

export async function calibrateHolder(db: Db, id: string, body: Row): Promise<Row> {
  await getHolder(db, id);
  await updateRow(db, 'spool_holders', 'spoolHolderId', id, {
    ...(body.offset !== undefined && { loadCellOffset: body.offset }),
    ...(body.scale !== undefined && { loadCellScale: body.scale }),
    updatedAt: now(),
  });
  return getHolder(db, id);
}

// ── Preferences (the server keeps them per user; here, per phone) ──────────

const PREF_DEFAULTS: Row = {
  favoriteBrands: [], ingestStationId: null, useIngestMode: false, defaultScaleId: null,
  autoOpenOnScale: true, spoolSortBy: 'createdAt', spoolSortOrder: 'desc', spoolGroupBy: 'material',
};
const PREF_KEYS = Object.keys(PREF_DEFAULTS);

export async function getPreferences(db: Db): Promise<Row> {
  const row = await db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'preferences'");
  let stored: Row = {};
  try {
    stored = row?.value ? JSON.parse(row.value) : {};
  } catch {
    stored = {};
  }
  return { ...PREF_DEFAULTS, ...stored, userId: 'standalone' };
}

export async function updatePreferences(db: Db, body: Row): Promise<Row> {
  const current = await getPreferences(db);
  const next: Row = {};
  for (const k of PREF_KEYS) next[k] = body[k] !== undefined ? body[k] : current[k];
  await db.run(
    "INSERT INTO meta (key, value) VALUES ('preferences', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    [JSON.stringify(next)],
  );
  return { ...next, userId: 'standalone' };
}
