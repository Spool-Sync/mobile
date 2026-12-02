/**
 * App-wide live weight from SpoolSync scales over Bluetooth LE.
 *
 * One manager for the whole app: started at launch (see BleScalesBridge), it
 * scans briefly every SCAN_EVERY_MS — and right away when the app returns to
 * the foreground — connects to every scale that belongs to one of the user's
 * holders, and keeps those links open. Screens read the latest per-holder
 * weight from it, so a scale is already live by the time a screen opens.
 *
 * Calibration stays on the server: the manager converts raw readings with
 * each holder's loadCellOffset / loadCellScale (from the holder list).
 *
 * Protocol (keep in sync with firmware main.cpp / quad_scale and the web
 * src/utils/bleScale.js):
 *   advertised name  "SpoolSync-<first 8 chars of uniqueDeviceId>"
 *   READING  u8 version(1) u8 channel u8 flags(bit0 imbalance) u8 reserved
 *            u32 seq  i32 raw_adc   (little-endian; one notify per channel)
 *   INFO     JSON {"deviceId","fw","channels"}
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import type { BleManager, Device, Subscription } from 'react-native-ble-plx';

import type { SpoolHolder } from '@/types';

export const BLE_SCALE_SERVICE = '80e33eb7-a0e4-4579-8e39-7fc9a6a273dd';
export const BLE_SCALE_READING = '42468394-3e4b-46c6-96e3-e69c378fef7f';
export const BLE_SCALE_INFO = '7f2ee069-4d75-4bbe-8a4e-f8fc5da35db9';

const SCAN_WINDOW_MS = 8_000;
const SCAN_EVERY_MS = 30_000;
/** A board that turned out not to be ours is ignored for this long. */
const REJECT_MS = 5 * 60_000;
/** Weight jumps larger than this (g) skip smoothing — spool placed/removed. */
const JUMP_G = 20;

export type BleScaleStatus =
  | 'unavailable' // native module missing (old dev client) or no BLE hardware
  | 'off'
  | 'denied'
  | 'idle' // running, between scans
  | 'scanning';

export interface BleHolderWeight {
  weight_g: number;
  raw: number;
  imbalance: boolean;
  at: number;
}

// ── Decoding ────────────────────────────────────────────────────────────────

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buf = 0;
  let bits = 0;
  let o = 0;
  for (const ch of clean) {
    buf = (buf << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buf >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

export function decodeScaleReading(b64: string) {
  const b = base64ToBytes(b64);
  if (b.length < 12 || b[0] !== 1) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    channel: b[1],
    imbalance: (b[2] & 0x01) !== 0,
    seq: v.getUint32(4, true),
    raw: v.getInt32(8, true),
  };
}

function decodeText(b64: string): string {
  let s = '';
  for (const c of base64ToBytes(b64)) s += String.fromCharCode(c);
  return s;
}

// ── Store ───────────────────────────────────────────────────────────────────

interface Calibration {
  spoolHolderId: string;
  offset: number;
  scale: number;
}

interface Link {
  device: Device;
  subs: Subscription[];
}

let status: BleScaleStatus = 'idle';
let lastError: string | null = null;
/** uniqueDeviceId → channel → holder calibration. */
let known = new Map<string, Map<number, Calibration>>();
/** spoolHolderId → latest weight. */
let weights: Record<string, BleHolderWeight> = {};
const links = new Map<string, Link>(); // uniqueDeviceId → open link
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version++;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function fail(stage: string, e: unknown) {
  lastError = `${stage}: ${(e as { message?: string })?.message ?? String(e)}`;
  console.warn(`[bleScale] ${lastError}`);
  emit();
}

function setStatus(s: BleScaleStatus) {
  if (status !== s) {
    status = s;
    emit();
  }
}

/**
 * Tell the manager which boards and channels belong to the user's holders
 * (and their calibration). Called whenever the holder list changes; starts
 * the manager the first time there is a scale to look for.
 */
export function setBleHolders(holders: SpoolHolder[]) {
  const next = new Map<string, Map<number, Calibration>>();
  for (const h of holders) {
    const id = h.esp32Device?.uniqueDeviceId;
    if (!id || !h.hasLoadCell) continue;
    const chans = next.get(id) ?? new Map<number, Calibration>();
    chans.set(h.channel ?? 0, {
      spoolHolderId: h.spoolHolderId,
      offset: h.loadCellOffset ?? 0,
      scale: h.loadCellScale || 1,
    });
    next.set(id, chans);
  }
  const hadNew = [...next.keys()].some((id) => !known.has(id));
  known = next;
  // Drop links to boards that are no longer ours.
  for (const [id, link] of links)
    if (!known.has(id)) void link.device.cancelConnection().catch(() => {});
  if (known.size === 0) return;
  if (!started) start();
  else if (hadNew) scanNow();
}

// ── Manager ─────────────────────────────────────────────────────────────────

let manager: BleManager | null | undefined;
let started = false;
let poweredOn = false;
let scanning = false;
let scanTimer: ReturnType<typeof setTimeout> | undefined;
let nextScanTimer: ReturnType<typeof setTimeout> | undefined;
const pending = new Set<string>(); // BLE device ids being connected
const rejected = new Map<string, number>(); // BLE device id → ignore until
/** >0 while useNearbyScales is scanning: only one scan can run at a time. */
let nearbyScans = 0;

function getManager(): BleManager | null {
  if (manager !== undefined) return manager;
  try {
    // Lazy: an older dev client without the native module must keep working.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { BleManager: Manager } = require('react-native-ble-plx') as typeof import('react-native-ble-plx');
    manager = new Manager();
  } catch {
    manager = null;
  }
  return manager;
}

async function ensurePermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Platform.Version >= 31) {
    const res = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    ]);
    return Object.values(res).every((r) => r === PermissionsAndroid.RESULTS.GRANTED);
  }
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

function start() {
  const ble = getManager();
  if (!ble) {
    setStatus('unavailable');
    return;
  }
  started = true;
  ble.onStateChange(async (state) => {
    if (state === 'PoweredOn') {
      if (!(await ensurePermissions())) {
        poweredOn = false;
        setStatus('denied');
        return;
      }
      poweredOn = true;
      setStatus('idle');
      scanNow();
    } else {
      poweredOn = false;
      stopScan();
      if (state === 'PoweredOff') setStatus('off');
      else if (state === 'Unauthorized') setStatus('denied');
      else if (state === 'Unsupported') setStatus('unavailable');
    }
  }, true);
  // iOS suspends us in the background; look again as soon as we're back.
  AppState.addEventListener('change', (s) => {
    if (s === 'active') scanNow();
  });
}

function stopScan() {
  clearTimeout(scanTimer);
  if (scanning) getManager()?.stopDeviceScan();
  scanning = false;
}

function scheduleNextScan() {
  clearTimeout(nextScanTimer);
  nextScanTimer = setTimeout(scanNow, SCAN_EVERY_MS);
}

/** Scan for SCAN_WINDOW_MS, connecting to any of our scales not yet linked. */
function scanNow() {
  const ble = getManager();
  if (!ble || !poweredOn || known.size === 0 || nearbyScans > 0) return;
  clearTimeout(nextScanTimer);
  // Every known board already linked: nothing to look for until next time.
  if ([...known.keys()].every((id) => links.has(id))) {
    scheduleNextScan();
    return;
  }
  stopScan();
  scanning = true;
  setStatus('scanning');
  // allowDuplicates: iOS often reports the advert before the scan response
  // that carries the name, and without duplicates never reports it again.
  ble
    .startDeviceScan([BLE_SCALE_SERVICE], { allowDuplicates: true }, (err, d) => {
      if (err) {
        fail('scan', err);
        stopScan();
        setStatus('idle');
        scheduleNextScan();
        return;
      }
      if (!d || pending.has(d.id)) return;
      if ((rejected.get(d.id) ?? 0) > Date.now()) return;
      for (const l of links.values()) if (l.device.id === d.id) return;
      const name = d.localName ?? d.name;
      // Name known: connect only if it's one of ours. No name yet: it
      // advertises the scale service, so connect and check INFO.
      if (name && ![...known.keys()].some((id) => name === `SpoolSync-${id.slice(0, 8)}`)) return;
      void connect(d);
    })
    .catch((e) => fail('scan', e));
  scanTimer = setTimeout(() => {
    stopScan();
    setStatus('idle');
    scheduleNextScan();
  }, SCAN_WINDOW_MS);
}

function dropReadings(uniqueDeviceId: string) {
  const chans = known.get(uniqueDeviceId);
  if (!chans) return;
  weights = { ...weights };
  for (const c of chans.values()) delete weights[c.spoolHolderId];
}

async function connect(found: Device) {
  pending.add(found.id);
  let stage = 'connect';
  try {
    const d = await found.connect({ timeout: 10_000 });
    stage = 'discover services';
    await d.discoverAllServicesAndCharacteristics();
    stage = 'read info';
    const info = await d.readCharacteristicForService(BLE_SCALE_SERVICE, BLE_SCALE_INFO);
    const text = info.value ? decodeText(info.value) : '';
    let deviceId: string | undefined;
    try {
      deviceId = JSON.parse(text)?.deviceId;
    } catch {
      throw new Error(`info is not JSON (${text.length} bytes: ${JSON.stringify(text.slice(0, 40))})`);
    }
    if (!deviceId || !known.has(deviceId) || links.has(deviceId)) {
      // Someone else's scale (or a duplicate link): leave it alone for a while.
      rejected.set(found.id, Date.now() + REJECT_MS);
      await d.cancelConnection().catch(() => {});
      return;
    }
    const id = deviceId;
    const link: Link = { device: d, subs: [] };
    links.set(id, link);
    lastError = null;
    emit();
    link.subs.push(
      d.onDisconnected(() => {
        link.subs.forEach((s) => s.remove());
        links.delete(id);
        // Its readings are no longer live: screens fall back to the server.
        dropReadings(id);
        emit();
        scanNow();
      }),
    );
    link.subs.push(
      d.monitorCharacteristicForService(BLE_SCALE_SERVICE, BLE_SCALE_READING, (err, ch) => {
        if (err || !ch?.value) return;
        const r = decodeScaleReading(ch.value);
        const cal = r ? known.get(id)?.get(r.channel) : undefined;
        if (!r || !cal) return;
        const w = (r.raw - cal.offset) / cal.scale;
        const prev = weights[cal.spoolHolderId]?.weight_g;
        // Light smoothing of single reads; jump straight to big changes.
        const weight_g =
          prev === undefined || Math.abs(w - prev) > JUMP_G ? w : prev * 0.5 + w * 0.5;
        weights = {
          ...weights,
          [cal.spoolHolderId]: { weight_g, raw: r.raw, imbalance: r.imbalance, at: Date.now() },
        };
        emit();
      }),
    );
  } catch (e) {
    fail(stage, e);
    found.cancelConnection().catch(() => {});
  } finally {
    pending.delete(found.id);
  }
}

// ── Hooks ───────────────────────────────────────────────────────────────────

const getVersion = () => version;

/** Live BLE weight for one holder, or null when its scale isn't linked. */
export function useBleHolderWeight(spoolHolderId: string | undefined): BleHolderWeight | null {
  useSyncExternalStore(subscribe, getVersion);
  return spoolHolderId ? (weights[spoolHolderId] ?? null) : null;
}

/** Live BLE weights for every linked holder, keyed by spoolHolderId. */
export function useBleHolderWeights(): Record<string, BleHolderWeight> {
  useSyncExternalStore(subscribe, getVersion);
  return weights;
}

/** Manager state, plus whether a given board is linked right now. */
export function useBleScaleStatus(uniqueDeviceId?: string) {
  useSyncExternalStore(subscribe, getVersion);
  return {
    status,
    error: lastError,
    connected: !!uniqueDeviceId && links.has(uniqueDeviceId),
  };
}

// ── Discovery (adding a scale) ──────────────────────────────────────────────

export interface NearbyScale {
  /** The board's uniqueDeviceId (its INFO deviceId). */
  deviceId: string;
  fw: string | null;
  /** Load-cell channels the board reads. */
  channels: number;
}

const NEARBY_SCAN_MS = 12_000;

/**
 * Scales advertising nearby, while `active`. Each one is connected to once to
 * read its INFO (board id, channels), then let go. Scales the manager already
 * has linked are listed from that link instead of being probed (probing would
 * drop the live link). Pauses the manager's own scans meanwhile. Used to add
 * a scale with no server (standalone).
 */
export function useNearbyScales(active: boolean) {
  const [scales, setScales] = useState<NearbyScale[]>([]);
  const [nearbyStatus, setNearbyStatus] = useState<
    'idle' | 'scanning' | 'done' | 'unavailable' | 'off' | 'denied'
  >('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    const ble = getManager();
    if (!ble) {
      setNearbyStatus('unavailable');
      return;
    }
    let cancelled = false;
    const seen = new Set<string>();
    const queue: Device[] = [];
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setScales([]);
    setError(null);
    nearbyScans++;
    stopScan();

    const addScale = (found: NearbyScale) =>
      setScales((prev) => (prev.some((p) => p.deviceId === found.deviceId) ? prev : [...prev, found]));

    // Already-linked scales are nearby by definition.
    for (const [id, chans] of known) if (links.has(id)) addScale({ deviceId: id, fw: null, channels: Math.max(1, chans.size) });

    const probeNext = async () => {
      if (busy || cancelled) return;
      const d = queue.shift();
      if (!d) return;
      busy = true;
      try {
        const c = await d.connect({ timeout: 8_000 });
        await c.discoverAllServicesAndCharacteristics();
        const info = await c.readCharacteristicForService(BLE_SCALE_SERVICE, BLE_SCALE_INFO);
        const parsed = JSON.parse(info.value ? decodeText(info.value) : '{}') as {
          deviceId?: string;
          fw?: string;
          channels?: number | number[];
        };
        if (parsed.deviceId && !cancelled) {
          // Firmware sends the channel list; older drafts sent a count.
          const ch = parsed.channels;
          const count = Array.isArray(ch)
            ? Math.max(1, ch.length)
            : Number.isInteger(ch) && (ch as number) > 0
              ? (ch as number)
              : 1;
          addScale({ deviceId: parsed.deviceId, fw: parsed.fw ?? null, channels: count });
        }
      } catch (e) {
        if (!cancelled) setError(`${d.localName ?? d.name ?? d.id}: ${(e as Error)?.message ?? String(e)}`);
      } finally {
        await d.cancelConnection().catch(() => undefined);
        busy = false;
        void probeNext();
      }
    };

    const begin = async () => {
      if (!(await ensurePermissions())) {
        setNearbyStatus('denied');
        return;
      }
      setNearbyStatus('scanning');
      void ble
        .startDeviceScan([BLE_SCALE_SERVICE], { allowDuplicates: false }, (err, d) => {
          if (cancelled) return;
          if (err) {
            setError(err.message);
            return;
          }
          if (!d || seen.has(d.id)) return;
          seen.add(d.id);
          for (const l of links.values()) if (l.device.id === d.id) return; // already listed
          queue.push(d);
          void probeNext();
        })
        .catch((e) => setError(String(e)));
      timer = setTimeout(() => {
        ble.stopDeviceScan();
        if (!cancelled) setNearbyStatus('done');
      }, NEARBY_SCAN_MS);
    };

    const stateSub = ble.onStateChange((state) => {
      if (cancelled) return;
      if (state === 'PoweredOn') {
        stateSub.remove();
        void begin();
      } else if (state === 'PoweredOff') setNearbyStatus('off');
      else if (state === 'Unauthorized') setNearbyStatus('denied');
      else if (state === 'Unsupported') setNearbyStatus('unavailable');
    }, true);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stateSub.remove();
      ble.stopDeviceScan();
      nearbyScans--;
      scanNow(); // hand scanning back to the manager
    };
  }, [active]);

  return { scales, status: nearbyStatus, error };
}
