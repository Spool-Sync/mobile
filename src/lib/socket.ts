import { io, type Socket } from 'socket.io-client';

import { queryKeys } from '@/api/queryKeys';
import { queryClient } from '@/lib/queryClient';

// Real-time updates: connect to the SpoolSync socket.io server and invalidate the
// matching react-query caches when the backend broadcasts a change. The server
// refuses sockets without a credential, so we send the session JWT in the
// Socket.IO `auth` payload (the same token the REST client sends). The server
// only delivers events the user's permissions allow, so a missing event is not
// an error.

let socket: Socket | null = null;
let currentHost = '';
let currentToken = '';

// Each event maps to the query keys that should refetch when it fires.
const SPOOL_EVENTS = [
  'spool:created',
  'spool:updated',
  'spool:deleted',
  'spool:spent',
  'inventory:low_stock_alert',
];
const PRINTER_EVENTS = [
  'printer:created',
  'printer:updated',
  'printer:deleted',
  'printer:status_update',
  'printer:job_update',
  'printer:spool_loaded',
  'printer:spool_unloaded',
  'printer:info_updated',
  'printer:files_updated',
  'holder:created',
  'holder:updated',
  'holder:deleted',
];
const STORAGE_EVENTS = [
  'storageLocation:created',
  'storageLocation:updated',
  'storageLocation:deleted',
];
const FILAMENT_EVENTS = ['filamentType:created', 'filamentType:updated', 'filamentType:deleted'];
// esp32Device:presence is a board's WebSocket connecting or dropping.
const ESP32_EVENTS = ['esp32Device:created', 'esp32Device:updated', 'esp32Device:deleted', 'esp32Device:presence'];

function invalidate(keys: readonly (readonly unknown[])[]) {
  for (const key of keys) {
    queryClient.invalidateQueries({ queryKey: key });
  }
}

// `spool:update` also fires on every ESP32 scale report (each weight change and
// a 60 s heartbeat per holder). Readings from a holder with no spool on it carry
// no spoolId and change nothing we cache, so skip them; the rest are coalesced
// so a scale settling under a spool can't trigger a refetch storm.
const SPOOL_UPDATE_COALESCE_MS = 3000;
let spoolUpdateTimer: ReturnType<typeof setTimeout> | null = null;

function onSpoolUpdate(payload: { spoolId?: string | null } | undefined) {
  if (!payload?.spoolId) return;
  if (spoolUpdateTimer) return;
  spoolUpdateTimer = setTimeout(() => {
    spoolUpdateTimer = null;
    invalidate([queryKeys.spools.all()]);
  }, SPOOL_UPDATE_COALESCE_MS);
}

/**
 * Connect (or reconnect) to the given host's socket with the session token and
 * wire event handlers. A new host or a new token (re-login) starts a fresh socket.
 */
export function connectSocket(host: string, token: string): void {
  if (!host || !token) return;
  if (socket && currentHost === host && currentToken === token) return; // already connected
  disconnectSocket();

  currentHost = host;
  currentToken = token;
  socket = io(host, {
    transports: ['websocket'],
    forceNew: true,
    // Read on every (re)connect attempt, so reconnects use the current token.
    auth: (cb) => cb({ token: currentToken }),
  });
  socket.on('connect_error', (err) => {
    // A refused handshake is final for this socket; the next sign-in reconnects.
    if (err?.message === 'Unauthorized') console.warn('[socket] not authorised — sign in again');
  });

  const spoolKeys = [queryKeys.spools.all()];
  SPOOL_EVENTS.forEach((e) => socket!.on(e, () => invalidate(spoolKeys)));
  socket.on('spool:update', onSpoolUpdate);
  // Printer/holder changes also move spools between tools, so refresh spools too.
  PRINTER_EVENTS.forEach((e) =>
    socket!.on(e, () => invalidate([queryKeys.printers(), queryKeys.spools.all()])),
  );
  // Holder config/assignment changes (live readings arrive via subscribeHolderReadings).
  ['holder:created', 'holder:updated', 'holder:deleted'].forEach((e) =>
    socket!.on(e, () => invalidate([queryKeys.spoolHolders.all()])),
  );
  STORAGE_EVENTS.forEach((e) =>
    socket!.on(e, () => invalidate([queryKeys.storageLocations(), queryKeys.spools.all()])),
  );
  FILAMENT_EVENTS.forEach((e) =>
    socket!.on(e, () => invalidate([queryKeys.filamentTypes(), queryKeys.spools.all()])),
  );
  ESP32_EVENTS.forEach((e) => socket!.on(e, () => invalidate([queryKeys.esp32Devices.all()])));
  // A board connecting or dropping changes which scales are online.
  // (covers the scale picker and the holder list/detail screens' Online state).
  socket.on('esp32Device:presence', () => invalidate([queryKeys.spoolHolders.all()]));
}

/**
 * Subscribe to a printer's live camera frames. Returns base64 JPEG data URIs via
 * `onFrame`. Call the returned function to stop. No-op if not connected yet.
 */
export function subscribePrinterCamera(
  printerId: string,
  onFrame: (dataUri: string) => void,
): () => void {
  if (!socket || !printerId) return () => {};
  const s = socket;
  const handler = (f: { printerId?: string; data?: string }) => {
    if (f?.printerId === printerId && f.data) onFrame(`data:image/jpeg;base64,${f.data}`);
  };
  s.on('camera:frame', handler);
  s.emit('camera:subscribe', { printerId });
  return () => {
    s.off('camera:frame', handler);
    s.emit('camera:unsubscribe', { printerId });
  };
}

export type FirmwareProgressState = 'pushing' | 'flashing' | 'error';

export interface FirmwareProgress {
  printerId: string;
  version?: string;
  model?: string;
  state: FirmwareProgressState;
  progress?: number;
  sent?: number;
  total?: number;
  message?: string;
}

/**
 * Subscribe to a printer's live firmware-update progress. The backend broadcasts
 * printer:firmware_{progress,flashing,error} with { printerId, version, ... };
 * we filter to this printer client-side (mirrors the web store handlers). Call
 * the returned function to stop.
 */
export function subscribePrinterFirmware(
  printerId: string,
  onProgress: (p: FirmwareProgress) => void,
): () => void {
  if (!socket || !printerId) return () => {};
  const s = socket;
  const forward =
    (state: FirmwareProgressState) =>
    (d: Omit<FirmwareProgress, 'state'> & { printerId?: string }) => {
      if (d?.printerId === printerId) onProgress({ ...d, printerId, state });
    };
  const onPush = forward('pushing');
  const onFlash = forward('flashing');
  const onError = forward('error');
  s.on('printer:firmware_progress', onPush);
  s.on('printer:firmware_flashing', onFlash);
  s.on('printer:firmware_error', onError);
  return () => {
    s.off('printer:firmware_progress', onPush);
    s.off('printer:firmware_flashing', onFlash);
    s.off('printer:firmware_error', onError);
  };
}

export interface IngestUpdate {
  spoolHolderId: string;
  nfcTagId: string | null;
  currentWeight_g: number | null;
  knownSpool?: unknown;
}

/** Subscribe to live ingest-station readings (scale weight / NFC). Broadcast. */
export function subscribeIngestUpdates(onUpdate: (u: IngestUpdate) => void): () => void {
  if (!socket) return () => {};
  const s = socket;
  const handler = (u: IngestUpdate) => onUpdate(u);
  s.on('ingest:update', handler);
  return () => s.off('ingest:update', handler);
}

export interface HolderWeightUpdate {
  spoolHolderId: string;
  currentWeight_g: number;
}

/**
 * Subscribe to live load-cell readings. The backend emits `spool:update`
 * (with spoolHolderId + currentWeight_g) on every ESP32 report for any holder,
 * so this covers ingest points and printer-slot scales alike.
 */
export function subscribeHolderWeights(
  onUpdate: (u: HolderWeightUpdate) => void,
): () => void {
  if (!socket) return () => {};
  const s = socket;
  const handler = (u: { spoolHolderId?: string; currentWeight_g?: number | null }) => {
    if (u?.spoolHolderId && typeof u.currentWeight_g === 'number') {
      onUpdate({ spoolHolderId: u.spoolHolderId, currentWeight_g: u.currentWeight_g });
    }
  };
  s.on('spool:update', handler);
  return () => s.off('spool:update', handler);
}

export interface HolderReading {
  spoolHolderId: string;
  currentWeight_g?: number;
  lastRawAdc?: number;
  nfcTagId?: string | null;
}

/**
 * Subscribe to every live sensor field of one holder: weight, raw ADC (for
 * calibration) and NFC tag. Each `spool:update` carries only what changed.
 */
export function subscribeHolderReadings(
  spoolHolderId: string,
  onUpdate: (u: HolderReading) => void,
): () => void {
  if (!socket || !spoolHolderId) return () => {};
  const s = socket;
  const handler = (u: HolderReading | undefined) => {
    if (u?.spoolHolderId === spoolHolderId) onUpdate(u);
  };
  s.on('spool:update', handler);
  return () => s.off('spool:update', handler);
}

/** Tear down the socket connection (on logout / host change). */
export function disconnectSocket(): void {
  if (spoolUpdateTimer) {
    clearTimeout(spoolUpdateTimer);
    spoolUpdateTimer = null;
  }
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  currentHost = '';
  currentToken = '';
}
