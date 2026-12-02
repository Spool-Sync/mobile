// The standalone Db over node:sqlite, for tests.
import { DatabaseSync } from 'node:sqlite';

import { migrate, type Db } from '../src/local/store';

export async function memoryDb(): Promise<Db> {
  const sq = new DatabaseSync(':memory:');
  const db: Db = {
    all: async (sql, params = []) => sq.prepare(sql).all(...params) as never,
    get: async (sql, params = []) => (sq.prepare(sql).get(...params) ?? null) as never,
    run: async (sql, params = []) => ({ changes: Number(sq.prepare(sql).run(...params).changes) }),
    exec: async (sql) => void sq.exec(sql),
    tx: async (task) => {
      sq.exec('BEGIN');
      try {
        const out = await task();
        sq.exec('COMMIT');
        return out;
      } catch (e) {
        sq.exec('ROLLBACK');
        throw e;
      }
    },
  };
  await migrate(db);
  return db;
}
