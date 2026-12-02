import { test } from 'node:test';
import assert from 'node:assert/strict';

import { handleLocal } from '../src/local/router';
import { memoryDb } from './nodeDb';
import type { Db } from '../src/local/store';

async function call(db: Db, method: string, path: string, body: Record<string, unknown> = {}, query: Record<string, unknown> = {}) {
  const res = await handleLocal(db, { method, path, body, query });
  return JSON.parse(JSON.stringify(res)) as { status: number; data: any };
}

async function seedType(db: Db) {
  const r = await call(db, 'POST', '/filament-types', { name: 'Galaxy Black', brand: 'Prusament', material: 'PLA', colorHex: '#111111', spoolWeight_g: 190, reorderThreshold_g: 400 });
  assert.equal(r.status, 201);
  return r.data;
}

test('a spool is created, found by tag, weighed, and listed like the server', async () => {
  const db = await memoryDb();
  const ft = await seedType(db);
  const loc = (await call(db, 'POST', '/storage-locations', { name: 'Dry box', type: 'DRYER' })).data;

  const created = await call(db, 'POST', '/spools', {
    filamentTypeId: ft.filamentTypeId, initialWeight_g: 1190, nfcTagId: '04:A3:2F:8B:11:22:33', storageLocationId: loc.storageLocationId,
  });
  assert.equal(created.status, 201);
  const spool = created.data;
  assert.equal(spool.nfcTagId, '04:a3:2f:8b:11:22:33');
  assert.equal(spool.optInstanceUuid, 'e7757727-6fc7-5f86-9f8f-8c3b5071ae58', 'same uuid the server derives');
  assert.equal(spool.filamentType.brand, 'Prusament');
  assert.equal(spool.storageLocations[0].storageLocation.name, 'Dry box');

  const byTag = await call(db, 'GET', '/spools/by-nfc/04:a3:2f:8b:11:22:33');
  assert.equal(byTag.data.spoolId, spool.spoolId);
  assert.equal((await call(db, 'GET', '/spools/by-nfc/ff:ff:ff:ff')).status, 404);

  // Below the reorder threshold: REORDER_NEEDED. At the shell weight: SPENT.
  let w = await call(db, 'PUT', `/spools/${spool.spoolId}/update-weight`, { weight_g: 500 });
  assert.equal(w.data.orderStatus, 'IN_STOCK');
  w = await call(db, 'PUT', `/spools/${spool.spoolId}/update-weight`, { weight_g: 350 });
  assert.equal(w.data.orderStatus, 'REORDER_NEEDED');
  w = await call(db, 'PUT', `/spools/${spool.spoolId}/update-weight`, { weight_g: 185 });
  assert.equal(w.data.status, 'SPENT');

  const hist = await call(db, 'GET', `/spools/${spool.spoolId}/history`);
  assert.deepEqual(hist.data.map((h: any) => [h.weight_g, h.source]), [[1190, 'manual'], [500, 'scale'], [350, 'scale'], [185, 'scale']]);

  // A spent spool leaves the default list, and comes back with includeSpent.
  assert.equal((await call(db, 'GET', '/spools')).data.total, 0);
  const all = await call(db, 'GET', '/spools', {}, { includeSpent: true, pageSize: 10 });
  assert.equal(all.data.total, 1);
  assert.equal(all.data.pageSize, 10);

  const refilled = await call(db, 'POST', `/spools/${spool.spoolId}/refill`);
  assert.equal(refilled.data.status, 'ACTIVE');
  assert.equal(refilled.data.currentWeight_g, 1190);

  const filters = await call(db, 'GET', '/spools/filters');
  assert.deepEqual(filters.data.materials, ['PLA']);
  assert.deepEqual(filters.data.locations, [{ storageLocationId: loc.storageLocationId, name: 'Dry box' }]);

  const trend = await call(db, 'GET', '/spools/usage-trend-by-type');
  assert.equal(trend.data.length, 1);
  assert.equal(trend.data[0].label, 'Prusament Galaxy Black');
});

test('a tag on one spool cannot be linked to another', async () => {
  const db = await memoryDb();
  const ft = await seedType(db);
  const a = (await call(db, 'POST', '/spools', { filamentTypeId: ft.filamentTypeId, initialWeight_g: 1000, nfcTagId: '04:00:00:01' })).data;
  const b = (await call(db, 'POST', '/spools', { filamentTypeId: ft.filamentTypeId, initialWeight_g: 1000 })).data;
  const r = await call(db, 'POST', `/spools/${b.spoolId}/link-nfc`, { nfcTagId: '04:00:00:01' });
  assert.equal(r.status, 409);
  const ok = await call(db, 'POST', `/spools/${a.spoolId}/link-nfc`, { nfcTagId: '04:00:00:01', nfcTagFormat: 'OPENPRINTTAG' });
  assert.equal(ok.data.nfcTagFormat, 'OPENPRINTTAG');
});

test('a catalogue type picked by name is found or created once', async () => {
  const db = await memoryDb();
  const data = { brand: 'Me', name: 'Custom', material: 'PETG', colorHex: '#ff0000', spoolWeight_g: 250 };
  const a = (await call(db, 'POST', '/spools', { filamentTypeData: data, initialWeight_g: 1000 })).data;
  const b = (await call(db, 'POST', '/spools', { filamentTypeData: data, initialWeight_g: 1000 })).data;
  assert.equal(a.filamentTypeId, b.filamentTypeId);
  assert.deepEqual((await call(db, 'GET', '/filament-types/brands')).data, ['Me']);
  assert.deepEqual((await call(db, 'GET', '/filament-types/material-types', {}, { brand: 'me' })).data, ['PETG']);
  const variants = await call(db, 'GET', '/filament-types', {}, { brand: 'Me', material: 'PETG', name: 'Custom' });
  assert.equal(variants.data.length, 1);
  assert.equal((await call(db, 'DELETE', `/filament-types/${a.filamentTypeId}`)).status, 409);
});

test('zones hold spools and give them back to the location when removed', async () => {
  const db = await memoryDb();
  const ft = await seedType(db);
  const loc = (await call(db, 'POST', '/storage-locations', { name: 'Shelf' })).data;
  const zone = (await call(db, 'POST', `/storage-locations/${loc.storageLocationId}/zones`, { name: 'Top' })).data;
  const sp = (await call(db, 'POST', '/spools', { filamentTypeId: ft.filamentTypeId, initialWeight_g: 1000 })).data;
  await call(db, 'POST', `/storage-locations/zones/${zone.zoneId}/assign-spool`, { spoolId: sp.spoolId });
  let detail = (await call(db, 'GET', `/storage-locations/${loc.storageLocationId}`)).data;
  assert.equal(detail.zones[0].spools[0].spool.spoolId, sp.spoolId);
  assert.equal(detail.spools[0].zone.name, 'Top');
  await call(db, 'DELETE', `/storage-locations/zones/${zone.zoneId}`);
  detail = (await call(db, 'GET', `/storage-locations/${loc.storageLocationId}`)).data;
  assert.equal(detail.zones.length, 0);
  assert.equal(detail.spools[0].zoneId, null);
});

test('a Bluetooth scale channel is a spool holder with its board as esp32Device', async () => {
  const db = await memoryDb();
  const h = (await call(db, 'POST', '/spool-holders', { name: 'Scale 1', bleDeviceId: 'abcdef0123456789', channel: 2, hasLoadCell: true })).data;
  assert.equal(h.esp32Device.uniqueDeviceId, 'abcdef0123456789');
  assert.equal(h.hasLoadCell, true);
  const c = (await call(db, 'POST', `/spool-holders/${h.spoolHolderId}/calibrate`, { offset: 1200, scale: 410.5 })).data;
  assert.equal(c.loadCellOffset, 1200);
  assert.equal(c.loadCellScale, 410.5);
});

test('server-only routes answer empty lists or a plain 404', async () => {
  const db = await memoryDb();
  assert.deepEqual((await call(db, 'GET', '/printers')).data, []);
  const me = await call(db, 'GET', '/users/me');
  assert.equal(me.status, 404);
});

test('preferences are kept on the phone with the server defaults', async () => {
  const db = await memoryDb();
  assert.equal((await call(db, 'GET', '/users/me/preferences')).data.spoolGroupBy, 'material');
  await call(db, 'PUT', '/users/me/preferences', { favoriteBrands: ['Prusament'], bogus: 1 });
  const p = (await call(db, 'GET', '/users/me/preferences')).data;
  assert.deepEqual(p.favoriteBrands, ['Prusament']);
  assert.equal(p.bogus, undefined);
});
