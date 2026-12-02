// The OpenPrintTag material database, read on the phone for standalone mode.
//
// A port of the server's importer (backend/src/services/openPrintTagCatalogue.js),
// which the Prusa Connect plugin's internal/catalogue also mirrors: the same
// GitHub ZIP, the same rows, the same uuids. Keep the three in step.
//
// The phone downloads the ZIP itself; nothing about the inventory is sent.
import { strFromU8, unzipSync } from 'fflate';
import { parse as parseYaml } from 'yaml';

import { exclusive } from '@/local/lock';
import { newId } from '@/local/services';
import { getMeta, setMeta, type Db, type Param } from '@/local/store';
import { normalizeUuid, utf8, uuid5, uuidToBytes } from '@/local/optUuid';

export const DEFAULT_URL =
  'https://github.com/OpenPrintTag/openprinttag-database/archive/refs/heads/main.zip';

const MAX_ZIP_BYTES = 64 << 20;
const MAX_ENTRIES = 50_000;
const MAX_FILE_BYTES = 1 << 20;
const MAX_TOTAL_BYTES = 64 << 20;
const BRAND_NS = '5269dfb7-1559-440a-85be-aba5f3eff2d2';
const MATERIAL_NS = '616fc86d-7d99-4953-96c7-46d2836b9be9';
const FOLDERS = new Set(['brands', 'materials', 'material-packages', 'material-containers']);
/** Files parsed between two yields, so the screen keeps drawing. */
const YIELD_EVERY = 150;
/** Rows written per transaction. */
const BATCH = 400;

export interface CatalogueRow {
  optMaterialUuid: string;
  brand: string;
  name: string;
  material: string;
  colorHex: string | null;
  density_g_cm3: number | null;
  diameter_mm: number;
  spoolWeight_g: number | null;
  netWeight_g: number | null;
  nozzleTempMin: number | null;
  nozzleTempMax: number | null;
  bedTempMin: number | null;
  bedTempMax: number | null;
}

const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const int = (v: unknown) => (Number.isInteger(v) ? (v as number) : null);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** #rrggbb from an OpenPrintTag color_rgba (#rrggbbaa or #rrggbb), or null. */
export function hexOf(rgba: unknown): string | null {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(str(rgba));
  return m ? `#${m[1].toLowerCase()}` : null;
}

function topOf(names: string[]): string | null {
  for (const n of names) {
    const m = /^([^/]+\/)data\/manifest\.yaml$/.exec(n);
    if (m) return m[1];
  }
  return names.includes('data/manifest.yaml') ? '' : null;
}

/** Reads the database ZIP into rows. Pure: no database, no network. */
export async function readCatalogue(
  zipBytes: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): Promise<{ materials: CatalogueRow[]; skipped: number }> {
  if (zipBytes.length > MAX_ZIP_BYTES) throw new Error('the catalogue is larger than 64 MiB');
  let entries = 0;
  let total = 0;
  let tooBig = false;
  const files = unzipSync(zipBytes, {
    filter: (f) => {
      entries++;
      if (!f.name.endsWith('.yaml')) return false;
      const folder = /\/?data\/([^/]+)\//.exec(f.name)?.[1];
      if (f.name.endsWith('data/manifest.yaml')) return true;
      if (!folder || !FOLDERS.has(folder)) return false;
      if (f.originalSize > MAX_FILE_BYTES) return false;
      total += f.originalSize;
      if (total > MAX_TOTAL_BYTES) tooBig = true;
      return !tooBig;
    },
  });
  if (entries > MAX_ENTRIES) throw new Error('the catalogue holds too many files');
  if (tooBig) throw new Error('the catalogue unpacks to more than 64 MiB');
  const names = Object.keys(files);
  const top = topOf(names);
  if (top === null) throw new Error('the ZIP has no data/manifest.yaml: not the OpenPrintTag database');

  const brands: { uuid: string; slug: string; name: string }[] = [];
  const materials: Record<string, unknown>[] = [];
  const packages: { materialSlug: string; containerSlug: string; netWeight: number | null; diameterUm: number | null }[] = [];
  const containers: { slug: string; emptyWeight: number | null }[] = [];
  let skipped = 0;
  const prefix = `${top}data/`;

  let done = 0;
  for (const name of names) {
    if (++done % YIELD_EVERY === 0) {
      onProgress?.(done, names.length);
      await yieldNow();
    }
    if (!name.startsWith(prefix)) continue;
    const folder = name.slice(prefix.length).split('/')[0];
    if (!FOLDERS.has(folder)) continue;
    let y: Record<string, any>;
    try {
      y = parseYaml(strFromU8(files[name]));
    } catch {
      skipped++;
      continue;
    }
    if (!y || typeof y !== 'object') {
      skipped++;
      continue;
    }
    if (folder === 'brands') {
      brands.push({ uuid: str(y.uuid), slug: str(y.slug), name: str(y.name) });
    } else if (folder === 'materials') {
      const p = y.properties ?? {};
      if (str(y.class) && str(y.class) !== 'FFF') continue;
      materials.push({
        uuid: str(y.uuid), slug: str(y.slug), brandSlug: str(y.brand?.slug), name: str(y.name),
        type: str(y.type), abbreviation: str(y.abbreviation), color: hexOf(y.primary_color?.color_rgba),
        density: num(p.density),
        minPrintTemp: int(p.min_print_temperature), maxPrintTemp: int(p.max_print_temperature),
        minBedTemp: int(p.min_bed_temperature), maxBedTemp: int(p.max_bed_temperature),
      });
    } else if (folder === 'material-packages') {
      packages.push({
        materialSlug: str(y.material?.slug), containerSlug: str(y.container?.slug),
        netWeight: num(y.nominal_netto_full_weight), diameterUm: int(y.filament_diameter),
      });
    } else {
      containers.push({ slug: str(y.slug), emptyWeight: num(y.empty_weight) });
    }
  }
  onProgress?.(names.length, names.length);

  const brandBySlug = new Map<string, { uuid: string; name: string }>();
  for (const b of brands) {
    const id = normalizeUuid(b.uuid) ?? (b.name ? uuid5(BRAND_NS, utf8(b.name)) : null);
    if (!id) {
      skipped++;
      continue;
    }
    brandBySlug.set(b.slug, { uuid: id, name: b.name });
  }
  const containerBySlug = new Map(containers.map((c) => [c.slug, c]));
  const packageByMaterial = new Map<string, (typeof packages)[number]>();
  for (const p of packages) if (p.materialSlug && !packageByMaterial.has(p.materialSlug)) packageByMaterial.set(p.materialSlug, p);

  const out: CatalogueRow[] = [];
  for (const m of materials as Record<string, any>[]) {
    const brand = brandBySlug.get(m.brandSlug);
    let id = normalizeUuid(m.uuid);
    if (!id && brand && m.name) {
      const bb = uuidToBytes(brand.uuid);
      const nb = utf8(m.name);
      const name = new Uint8Array(bb.length + nb.length);
      name.set(bb, 0);
      name.set(nb, bb.length);
      id = uuid5(MATERIAL_NS, name);
    }
    if (!id || !m.name) {
      skipped++;
      continue;
    }
    const pkg = packageByMaterial.get(m.slug);
    const container = pkg ? containerBySlug.get(pkg.containerSlug) : undefined;
    out.push({
      optMaterialUuid: id,
      brand: brand?.name || m.brandSlug || 'Unknown',
      name: m.name,
      material: m.abbreviation || m.type || 'Other',
      colorHex: m.color,
      density_g_cm3: m.density,
      diameter_mm: pkg?.diameterUm ? pkg.diameterUm / 1000 : 1.75,
      spoolWeight_g: container?.emptyWeight ?? null,
      netWeight_g: pkg?.netWeight ?? null,
      nozzleTempMin: m.minPrintTemp, nozzleTempMax: m.maxPrintTemp,
      bedTempMin: m.minBedTemp, bedTempMax: m.maxBedTemp,
    });
  }
  if (!brandBySlug.size || !out.length) throw new Error('the catalogue holds no brands or materials');
  return { materials: out, skipped };
}

const ROW_COLUMNS = [
  'brand', 'name', 'material', 'colorHex', 'density_g_cm3', 'diameter_mm', 'netWeight_g',
  'nozzleTempMin', 'nozzleTempMax', 'bedTempMin', 'bedTempMax',
] as const;

/**
 * Writes the rows: a uuid the database holds is updated, a new one added.
 * A custom type is never touched (custom types carry no catalogue uuid).
 */
export async function upsertMaterials(
  db: Db,
  rows: CatalogueRow[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ imported: number; updated: number }> {
  const have = new Set(
    (await exclusive(() => db.all<{ optMaterialUuid: string }>(
      'SELECT optMaterialUuid FROM filament_types WHERE optMaterialUuid IS NOT NULL',
    ))).map((r) => r.optMaterialUuid),
  );
  let imported = 0;
  let updated = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    await exclusive(() =>
      db.tx(async () => {
        const t = new Date().toISOString();
        for (const r of batch) {
          const values = ROW_COLUMNS.map((c) => r[c] as Param);
          if (have.has(r.optMaterialUuid)) {
            const sets = [...ROW_COLUMNS.map((c) => `"${c}" = ?`), 'custom = 0', 'updatedAt = ?'];
            const params: Param[] = [...values, t];
            if (r.spoolWeight_g != null) {
              sets.push('spoolWeight_g = ?');
              params.push(r.spoolWeight_g);
            }
            await db.run(`UPDATE filament_types SET ${sets.join(', ')} WHERE optMaterialUuid = ?`, [...params, r.optMaterialUuid]);
            updated++;
          } else {
            await db.run(
              `INSERT INTO filament_types (filamentTypeId, optMaterialUuid, ${ROW_COLUMNS.map((c) => `"${c}"`).join(', ')},
                 spoolWeight_g, custom, createdAt, updatedAt)
               VALUES (?, ?, ${ROW_COLUMNS.map(() => '?').join(', ')}, ?, 0, ?, ?)`,
              [newId(), r.optMaterialUuid, ...values, r.spoolWeight_g ?? 200, t, t],
            );
            have.add(r.optMaterialUuid);
            imported++;
          }
        }
      }),
    );
    onProgress?.(Math.min(i + BATCH, rows.length), rows.length);
    await yieldNow();
  }
  return { imported, updated };
}

// ── The run, as the server's GET/POST /filament-types/sync-openprinttag ─────

export interface CatalogueStatus {
  state: 'idle' | 'running' | 'done' | 'failed';
  /** downloading | reading | writing, while running. */
  phase: string | null;
  /** 0..1 within the phase, while running. */
  progress: number | null;
  started_at: string | null;
  finished_at: string | null;
  imported: number;
  updated: number;
  skipped: number;
  error: string | null;
}

let state: CatalogueStatus = {
  state: 'idle', phase: null, progress: null, started_at: null, finished_at: null,
  imported: 0, updated: 0, skipped: 0, error: null,
};
const listeners = new Set<(s: CatalogueStatus) => void>();

function set(patch: Partial<CatalogueStatus>) {
  state = { ...state, ...patch };
  for (const l of listeners) l(state);
}

export function catalogueStatus(): CatalogueStatus {
  return { ...state };
}

/** Calls `fn` with each status change; returns the unsubscribe. */
export function onCatalogueStatus(fn: (s: CatalogueStatus) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const LAST_IMPORT_KEY = 'catalogue.finished_at';

/** When the catalogue was last imported on this phone, or null. */
export async function lastCatalogueImport(db: Db): Promise<string | null> {
  return exclusive(() => getMeta(db, LAST_IMPORT_KEY));
}

/** Starts an import unless one runs; answers the status at once. */
export function startCatalogueImport(db: Db, url = DEFAULT_URL): CatalogueStatus {
  if (state.state === 'running') return catalogueStatus();
  set({
    state: 'running', phase: 'downloading', progress: null, started_at: new Date().toISOString(),
    finished_at: null, imported: 0, updated: 0, skipped: 0, error: null,
  });
  void (async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`the catalogue download answered ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      set({ phase: 'reading', progress: 0 });
      await yieldNow();
      const { materials, skipped } = await readCatalogue(bytes, (d, t) => set({ progress: d / t }));
      set({ phase: 'writing', progress: 0, skipped });
      const { imported, updated } = await upsertMaterials(db, materials, (d, t) => set({ progress: d / t }));
      const finished = new Date().toISOString();
      await exclusive(() => setMeta(db, LAST_IMPORT_KEY, finished));
      set({ state: 'done', phase: null, progress: null, finished_at: finished, imported, updated });
    } catch (e) {
      set({
        state: 'failed', phase: null, progress: null, finished_at: new Date().toISOString(),
        error: (e as Error)?.message ?? String(e),
      });
    }
  })();
  return catalogueStatus();
}
