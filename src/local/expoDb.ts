// The standalone database on the phone (expo-sqlite).
import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';

import { setIdGenerator } from '@/local/services';
import { migrate, type Db, type Param } from '@/local/store';

// Hermes has no crypto.randomUUID: new rows take expo-crypto's.
setIdGenerator(() => Crypto.randomUUID());

const DB_NAME = 'spoolsync-standalone.db';

let opening: Promise<Db> | null = null;

// Local requests run one at a time (see adapter.ts), so a transaction never
// interleaves with another request's statements.
function wrap(sq: SQLite.SQLiteDatabase): Db {
  return {
    all: (sql, params = []) => sq.getAllAsync(sql, params as Param[]) as never,
    get: async (sql, params = []) => ((await sq.getFirstAsync(sql, params as Param[])) ?? null) as never,
    run: async (sql, params = []) => ({ changes: (await sq.runAsync(sql, params as Param[])).changes }),
    exec: (sql) => sq.execAsync(sql),
    tx: async <T,>(task: () => Promise<T>) => {
      await sq.execAsync('BEGIN');
      try {
        const out = await task();
        await sq.execAsync('COMMIT');
        return out;
      } catch (e) {
        await sq.execAsync('ROLLBACK').catch(() => undefined);
        throw e;
      }
    },
  };
}

/** The standalone database, opened and migrated on first use. */
export function getLocalDb(): Promise<Db> {
  if (!opening) {
    opening = (async () => {
      const sq = await SQLite.openDatabaseAsync(DB_NAME);
      const db = wrap(sq);
      await migrate(db);
      return db;
    })().catch((e) => {
      opening = null;
      throw e;
    });
  }
  return opening;
}
