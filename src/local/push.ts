// "Move to server": the standalone inventory, pushed to a SpoolSync server's
// POST /inventory/import. The server matches what it already holds (by OPT
// uuid, NFC tag, id or name) and keeps the more recently changed side of each
// record, so pushing twice, or pushing onto a server that already has some of
// these spools, does not make copies.
import { exclusive } from '@/local/lock';
import type { Db } from '@/local/store';

type Row = Record<string, unknown>;

export const IMPORT_VERSION = 1;

export interface ImportCounts {
  created: number;
  updated: number;
  kept: number;
}

export interface ImportResult {
  filamentTypes: ImportCounts;
  storageLocations: ImportCounts;
  zones: ImportCounts;
  spools: ImportCounts;
  readingsAdded: number;
  warnings: string[];
}

export interface LocalInventorySize {
  spools: number;
  storageLocations: number;
  customFilamentTypes: number;
}

/** What the standalone inventory holds beyond the catalogue. */
export async function localInventorySize(db: Db): Promise<LocalInventorySize> {
  return exclusive(async () => {
    const one = async (sql: string) => Number((await db.get<{ n: number }>(sql))?.n ?? 0);
    return {
      spools: await one('SELECT COUNT(*) AS n FROM spools'),
      storageLocations: await one('SELECT COUNT(*) AS n FROM storage_locations'),
      customFilamentTypes: await one('SELECT COUNT(*) AS n FROM filament_types WHERE custom = 1'),
    };
  });
}

/**
 * The push body. Filament types: the ones a spool uses and the custom ones; the
 * rest is the catalogue, which the server imports itself.
 */
export async function buildImportPayload(db: Db): Promise<Row> {
  return exclusive(async () => {
    const types = await db.all(
      `SELECT * FROM filament_types
        WHERE custom = 1 OR filamentTypeId IN (SELECT DISTINCT filamentTypeId FROM spools)`,
    );
    const locations = await db.all('SELECT * FROM storage_locations');
    const zones = await db.all('SELECT * FROM storage_zones ORDER BY createdAt');
    const spools = await db.all('SELECT * FROM spools');
    const links = await db.all('SELECT * FROM storage_location_spools ORDER BY linkedAt');
    const readings = await db.all('SELECT * FROM weight_history ORDER BY recordedAt');

    const linkBySpool = new Map<unknown, Row>();
    for (const l of links) linkBySpool.set(l.spoolId, l); // the latest link wins
    const readingsBySpool = new Map<unknown, Row[]>();
    for (const r of readings) {
      const list = readingsBySpool.get(r.spoolId) ?? [];
      list.push({ id: r.id, weight_g: r.weight_g, source: r.source, recordedAt: r.recordedAt });
      readingsBySpool.set(r.spoolId, list);
    }

    return {
      version: IMPORT_VERSION,
      filamentTypes: types.map((t) => ({ ...t, custom: !!t.custom })),
      storageLocations: locations.map((l) => ({
        ...l,
        zones: zones.filter((z) => z.storageLocationId === l.storageLocationId),
      })),
      spools: spools.map((s) => {
        const link = linkBySpool.get(s.spoolId);
        return {
          ...s,
          location: link ? { storageLocationId: link.storageLocationId, zoneId: link.zoneId ?? null } : null,
          history: readingsBySpool.get(s.spoolId) ?? [],
        };
      }),
    };
  });
}

/** Empties the standalone inventory; the catalogue stays. */
export async function clearLocalInventory(db: Db): Promise<void> {
  await exclusive(() =>
    db.tx(async () => {
      await db.exec(`
        DELETE FROM storage_location_spools;
        DELETE FROM weight_history;
        UPDATE spool_holders SET associatedSpoolId = NULL, storageLocationId = NULL;
        DELETE FROM spools;
        DELETE FROM storage_zones;
        DELETE FROM storage_locations;
        DELETE FROM filament_types WHERE custom = 1;
      `);
    }),
  );
}
