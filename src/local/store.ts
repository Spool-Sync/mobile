// The standalone inventory's database: the tables the SpoolSync server keeps
// for spools, filament types, storage and spool holders, in SQLite on the
// phone. Columns are named as the server's (Prisma) fields, so a row is the
// server's JSON shape once its dates and flags are converted.
//
// The engine is behind `Db` so the same code runs on expo-sqlite in the app
// and on node:sqlite in the tests.

export type Param = string | number | null;

export interface Db {
  all<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T | null>;
  run(sql: string, params?: Param[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  /** Runs `task` in one transaction: all of it lands, or none. */
  tx<T>(task: () => Promise<T>): Promise<T>;
}

/** Schema migrations, in order. Never edit one that shipped: add another. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE filament_types (
    filamentTypeId TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    brand TEXT NOT NULL,
    color TEXT,
    colorHex TEXT,
    material TEXT NOT NULL,
    diameter_mm REAL NOT NULL DEFAULT 1.75,
    density_g_cm3 REAL,
    spoolWeight_g REAL NOT NULL DEFAULT 200,
    netWeight_g REAL,
    nozzleTempMin INTEGER,
    nozzleTempMax INTEGER,
    bedTempMin INTEGER,
    bedTempMax INTEGER,
    reorderThreshold_g REAL,
    optMaterialUuid TEXT UNIQUE,
    custom INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX filament_types_brand ON filament_types (brand, material, name);

  CREATE TABLE spools (
    spoolId TEXT PRIMARY KEY,
    filamentTypeId TEXT NOT NULL REFERENCES filament_types (filamentTypeId),
    initialWeight_g REAL NOT NULL,
    currentWeight_g REAL NOT NULL,
    coreWeight_g REAL,
    printStartWeight_g REAL,
    dateAdded TEXT NOT NULL,
    nfcTagId TEXT UNIQUE,
    optInstanceUuid TEXT UNIQUE,
    nfcTagFormat TEXT,
    orderStatus TEXT NOT NULL DEFAULT 'IN_STOCK',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    notes TEXT,
    archivedAt TEXT,
    archiveReason TEXT,
    archiveNote TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE weight_history (
    id TEXT PRIMARY KEY,
    spoolId TEXT NOT NULL REFERENCES spools (spoolId) ON DELETE CASCADE,
    weight_g REAL NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    recordedAt TEXT NOT NULL
  );
  CREATE INDEX weight_history_spool ON weight_history (spoolId, recordedAt);

  CREATE TABLE storage_locations (
    storageLocationId TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'OTHER',
    description TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE storage_zones (
    zoneId TEXT PRIMARY KEY,
    storageLocationId TEXT NOT NULL REFERENCES storage_locations (storageLocationId) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE storage_location_spools (
    storageLocationId TEXT NOT NULL REFERENCES storage_locations (storageLocationId) ON DELETE CASCADE,
    spoolId TEXT NOT NULL REFERENCES spools (spoolId) ON DELETE CASCADE,
    zoneId TEXT REFERENCES storage_zones (zoneId) ON DELETE SET NULL,
    linkedAt TEXT NOT NULL,
    PRIMARY KEY (storageLocationId, spoolId)
  );

  -- A spool holder here is a Bluetooth scale channel: the scale is found by
  -- its board id (bleDeviceId), not through a server.
  CREATE TABLE spool_holders (
    spoolHolderId TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'ACTIVE',
    assignmentType TEXT NOT NULL DEFAULT 'INGEST_POINT',
    bleDeviceId TEXT,
    channel INTEGER,
    hasLoadCell INTEGER NOT NULL DEFAULT 1,
    hasNfc INTEGER NOT NULL DEFAULT 0,
    loadCellOffset REAL,
    loadCellScale REAL,
    lastRawAdc INTEGER,
    currentWeight_g REAL,
    associatedSpoolId TEXT UNIQUE REFERENCES spools (spoolId) ON DELETE SET NULL,
    storageLocationId TEXT REFERENCES storage_locations (storageLocationId) ON DELETE SET NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
  `,
];

/** Brings the schema up to date. */
export async function migrate(db: Db): Promise<void> {
  await db.exec('PRAGMA foreign_keys = ON');
  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  const from = row?.user_version ?? 0;
  for (let v = from; v < MIGRATIONS.length; v++) {
    await db.tx(async () => {
      await db.exec(MIGRATIONS[v]);
      await db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

export async function getMeta(db: Db, key: string): Promise<string | null> {
  const row = await db.get<{ value: string | null }>('SELECT value FROM meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setMeta(db: Db, key: string, value: string | null): Promise<void> {
  await db.run(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}
