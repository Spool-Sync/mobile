import { io, type Socket } from 'socket.io-client';

import { queryKeys } from '@/api/queryKeys';
import { queryClient } from '@/lib/queryClient';

// Real-time updates: connect to the SpoolSync socket.io server and invalidate the
// matching react-query caches when the backend broadcasts a change. The main
// namespace has no auth middleware (it broadcasts to all clients), so we just
// connect to the host origin — the same events the web app listens for.

let socket: Socket | null = null;
let currentHost = '';

// Each event maps to the query keys that should refetch when it fires.
const SPOOL_EVENTS = [
  'spool:created',
  'spool:updated',
  'spool:update',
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

function invalidate(keys: readonly (readonly unknown[])[]) {
  for (const key of keys) {
    queryClient.invalidateQueries({ queryKey: key });
  }
}

/** Connect (or reconnect) to the given host's socket and wire event handlers. */
export function connectSocket(host: string): void {
  if (!host) return;
  if (socket && currentHost === host) return; // already connected to this host
  disconnectSocket();

  currentHost = host;
  socket = io(host, { transports: ['websocket'], forceNew: true });

  const spoolKeys = [queryKeys.spools.all()];
  SPOOL_EVENTS.forEach((e) => socket!.on(e, () => invalidate(spoolKeys)));
  // Printer/holder changes also move spools between tools, so refresh spools too.
  PRINTER_EVENTS.forEach((e) =>
    socket!.on(e, () => invalidate([queryKeys.printers(), queryKeys.spools.all()])),
  );
  STORAGE_EVENTS.forEach((e) =>
    socket!.on(e, () => invalidate([queryKeys.storageLocations(), queryKeys.spools.all()])),
  );
  FILAMENT_EVENTS.forEach((e) =>
    socket!.on(e, () => invalidate([queryKeys.filamentTypes(), queryKeys.spools.all()])),
  );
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

/** Tear down the socket connection (on logout / host change). */
export function disconnectSocket(): void {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  currentHost = '';
}
