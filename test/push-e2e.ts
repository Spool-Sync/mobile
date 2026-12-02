// Manual end-to-end check: the phone's push payload into the server's import.
//   DATABASE_URL=... npx tsx test/push-e2e.ts <path/to/backend>
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

import { handleLocal } from '../src/local/router';
import { buildImportPayload } from '../src/local/push';
import { memoryDb } from './nodeDb';

async function main() {
  const backend = process.argv[2];
  const svc = await import(pathToFileURL(`${backend}/src/services/inventoryImportService.js`).href);
  const db = await memoryDb();
  const call = async (method: string, path: string, body: Record<string, unknown> = {}) =>
    JSON.parse(JSON.stringify((await handleLocal(db, { method, path, body, query: {} })).data));

  const ft = await call('POST', '/filament-types', { name: 'Galaxy Black', brand: 'Prusament', material: 'PLA' });
  const loc = await call('POST', '/storage-locations', { name: 'Dry box' });
  const zone = await call('POST', `/storage-locations/${loc.storageLocationId}/zones`, { name: 'Top' });
  const sp = await call('POST', '/spools', { filamentTypeId: ft.filamentTypeId, initialWeight_g: 1200, nfcTagId: '04:aa:bb:cc' });
  await call('POST', `/storage-locations/zones/${zone.zoneId}/assign-spool`, { spoolId: sp.spoolId });
  await call('PUT', `/spools/${sp.spoolId}/update-weight`, { weight_g: 1100 });

  const r1 = await svc.importInventory(svc.validatePayload(await buildImportPayload(db)));
  assert.deepEqual(r1.spools, { created: 1, updated: 0, kept: 0 });
  assert.equal(r1.readingsAdded, 2);
  const r2 = await svc.importInventory(svc.validatePayload(await buildImportPayload(db)));
  assert.deepEqual(r2.spools, { created: 0, updated: 0, kept: 1 });
  assert.equal(r2.readingsAdded, 0);

  // Weighed again on the phone: newer, so the server takes it.
  await new Promise((r) => setTimeout(r, 5));
  await call('PUT', `/spools/${sp.spoolId}/update-weight`, { weight_g: 900 });
  const r3 = await svc.importInventory(svc.validatePayload(await buildImportPayload(db)));
  assert.deepEqual(r3.spools, { created: 0, updated: 1, kept: 0 });
  assert.equal(r3.readingsAdded, 1);
  console.log('OK', JSON.stringify(r3));
  process.exit(0);
}
void main();
