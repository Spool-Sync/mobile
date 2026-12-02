// The routes standalone mode answers on the phone: the server's paths
// (without /api/v1), so a hook's request is the same in both modes.
import type { Db } from '@/local/store';
import * as s from '@/local/services';
import { catalogueStatus, startCatalogueImport } from '@/local/catalogue';

type Row = Record<string, unknown>;
export interface LocalRequest {
  method: string;
  path: string;
  query: Row;
  body: Row;
}
export interface LocalResponse {
  status: number;
  data: unknown;
}

type Handler = (db: Db, p: Record<string, string>, req: LocalRequest) => Promise<unknown>;

const NO_SERVER = 'Not available without a SpoolSync server.';
const days = (v: unknown, d: number) => parseInt(String(v)) || d;
const empty: Handler = async () => [];

// Order matters where a literal segment shares a place with a parameter.
const ROUTES: [string, string, Handler, number?][] = [
  // Spools
  ['GET', '/spools', (db, _p, r) => s.listSpools(db, r.query)],
  ['POST', '/spools', (db, _p, r) => s.createSpool(db, r.body), 201],
  ['GET', '/spools/filters', (db, _p, r) => s.spoolFilters(db, r.query)],
  ['GET', '/spools/usage-trend', (db, _p, r) => s.usageTrend(db, days(r.query.days, 30))],
  ['GET', '/spools/usage-trend-by-type', (db, _p, r) => s.usageTrendByType(db, days(r.query.days, 30))],
  ['GET', '/spools/by-nfc/:nfcTagId', (db, p) => s.findByNfc(db, p.nfcTagId)],
  ['GET', '/spools/by-opt/:uuid', (db, p) => s.findByOpt(db, p.uuid)],
  ['GET', '/spools/:spoolId', (db, p) => s.getSpool(db, p.spoolId)],
  ['GET', '/spools/:spoolId/history', (db, p, r) => s.history(db, p.spoolId, days(r.query.days, 90))],
  ['PUT', '/spools/:spoolId', (db, p, r) => s.updateSpool(db, p.spoolId, r.body)],
  ['DELETE', '/spools/:spoolId', (db, p) => s.removeSpool(db, p.spoolId), 204],
  ['PUT', '/spools/:spoolId/associate-location', (db, p, r) => s.associateLocation(db, p.spoolId, r.body)],
  ['PUT', '/spools/:spoolId/update-weight', (db, p, r) => {
    const source = typeof r.body.source === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(r.body.source) ? r.body.source : 'scale';
    return s.updateWeight(db, p.spoolId, Number(r.body.weight_g), source);
  }],
  ['PUT', '/spools/:spoolId/update-status', (db, p, r) => s.updateSpool(db, p.spoolId, { orderStatus: r.body.orderStatus })],
  ['POST', '/spools/:spoolId/link-nfc', (db, p, r) => s.linkNfc(db, p.spoolId, r.body)],
  ['POST', '/spools/:spoolId/mark-spent', (db, p, r) => s.markSpent(db, p.spoolId, r.body.spent !== false)],
  ['POST', '/spools/:spoolId/refill', (db, p, r) => s.refill(db, p.spoolId, r.body)],

  // Filament types
  ['GET', '/filament-types/brands', (db) => s.listBrands(db)],
  ['GET', '/filament-types/material-types', (db, _p, r) => s.listMaterialTypes(db, String(r.query.brand ?? ''))],
  ['GET', '/filament-types/materials', (db, _p, r) =>
    s.listMaterials(db, String(r.query.brand ?? ''), String(r.query.materialType ?? ''))],
  ['GET', '/filament-types/search', (db, _p, r) => s.searchFilamentTypes(db, String(r.query.q ?? ''))],
  ['GET', '/filament-types/sync-openprinttag', async () => catalogueStatus()],
  ['POST', '/filament-types/sync-openprinttag', async (db) => startCatalogueImport(db), 202],
  ['GET', '/filament-types', (db, _p, r) => s.listFilamentTypes(db, r.query)],
  ['POST', '/filament-types', (db, _p, r) => s.createFilamentType(db, r.body), 201],
  ['GET', '/filament-types/:id', (db, p) => s.getFilamentType(db, p.id)],
  ['PUT', '/filament-types/:id', (db, p, r) => s.updateFilamentType(db, p.id, r.body)],
  ['DELETE', '/filament-types/:id', (db, p) => s.removeFilamentType(db, p.id), 204],

  // Storage
  ['GET', '/storage-locations', (db) => s.listLocations(db)],
  ['POST', '/storage-locations', (db, _p, r) => s.createLocation(db, r.body), 201],
  ['PUT', '/storage-locations/zones/:zoneId', (db, p, r) => s.updateZone(db, p.zoneId, r.body)],
  ['DELETE', '/storage-locations/zones/:zoneId', (db, p) => s.removeZone(db, p.zoneId), 204],
  ['POST', '/storage-locations/zones/:zoneId/assign-spool', async (db, p, r) => {
    await s.assignSpoolToZone(db, p.zoneId, String(r.body.spoolId));
    return { ok: true };
  }],
  ['DELETE', '/storage-locations/zones/:zoneId/remove-spool', async (db, p, r) => {
    await s.removeSpoolFromZone(db, p.zoneId, String(r.body.spoolId));
    return { ok: true };
  }],
  ['GET', '/storage-locations/:locationId', (db, p) => s.getLocation(db, p.locationId)],
  ['PUT', '/storage-locations/:locationId', (db, p, r) => s.updateLocation(db, p.locationId, r.body)],
  ['DELETE', '/storage-locations/:locationId', (db, p) => s.removeLocation(db, p.locationId), 204],
  ['POST', '/storage-locations/:locationId/link-spool', (db, p, r) => s.linkSpoolToLocation(db, p.locationId, String(r.body.spoolId))],
  ['DELETE', '/storage-locations/:locationId/unlink-spool', (db, p, r) =>
    s.unlinkSpoolFromLocation(db, p.locationId, String(r.body.spoolId))],
  ['GET', '/storage-locations/:locationId/zones', (db, p) => s.listZones(db, p.locationId)],
  ['POST', '/storage-locations/:locationId/zones', (db, p, r) => s.createZone(db, p.locationId, r.body), 201],

  // Spool holders: Bluetooth scale channels
  ['GET', '/spool-holders', (db, _p, r) => s.listHolders(db, r.query)],
  ['POST', '/spool-holders', (db, _p, r) => s.createHolder(db, r.body), 201],
  ['GET', '/spool-holders/:id', (db, p) => s.getHolder(db, p.id)],
  ['PUT', '/spool-holders/:id', (db, p, r) => s.updateHolder(db, p.id, r.body)],
  ['DELETE', '/spool-holders/:id', (db, p) => s.removeHolder(db, p.id), 204],
  ['POST', '/spool-holders/:id/calibrate', (db, p, r) => s.calibrateHolder(db, p.id, r.body)],

  // Preferences of this phone's "user".
  ['GET', '/users/me/preferences', (db) => s.getPreferences(db)],
  ['PUT', '/users/me/preferences', (db, _p, r) => s.updatePreferences(db, r.body)],

  // What only a server has, answered empty so a screen that asks shows nothing.
  ['GET', '/printers', empty],
  ['GET', '/esp32-devices', empty],
  ['GET', '/orders', empty],
  ['GET', '/files', empty],
];

const compiled = ROUTES.map(([method, pattern, handler, status]) => {
  const names: string[] = [];
  const re = new RegExp(
    `^${pattern.replace(/:([A-Za-z]+)/g, (_m, n: string) => {
      names.push(n);
      return '([^/]+)';
    })}/?$`,
  );
  return { method, re, names, handler, status: status ?? 200 };
});

/** Answers one request from the standalone database. */
export async function handleLocal(db: Db, req: LocalRequest): Promise<LocalResponse> {
  const method = req.method.toUpperCase();
  for (const r of compiled) {
    if (r.method !== method) continue;
    const m = r.re.exec(req.path);
    if (!m) continue;
    const params: Record<string, string> = {};
    r.names.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
    try {
      const data = await r.handler(db, params, req);
      return { status: r.status, data: r.status === 204 ? '' : data };
    } catch (e) {
      if (e instanceof s.HttpError) return { status: e.status, data: { message: e.message } };
      const msg = (e as Error)?.message ?? String(e);
      if (/UNIQUE constraint failed/i.test(msg)) {
        return { status: 409, data: { message: 'A record with that value already exists.' } };
      }
      if (/FOREIGN KEY constraint failed/i.test(msg)) {
        return { status: 400, data: { message: 'It names a record that does not exist.' } };
      }
      return { status: 500, data: { message: msg } };
    }
  }
  return { status: 404, data: { message: NO_SERVER } };
}
