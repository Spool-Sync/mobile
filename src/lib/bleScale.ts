/**
 * Live weight straight from a SpoolSync scale over Bluetooth LE.
 *
 * The quad-scale firmware advertises as "SpoolSync-<first 8 chars of its
 * uniqueDeviceId>" and notifies a 12-byte reading on every load-cell read
 * (~0.8 s), which is faster than the server path and works without WiFi.
 * Calibration stays on the server: callers apply the holder's
 * loadCellOffset / loadCellScale to `raw`.
 *
 * Protocol (keep in sync with firmware/quad_scale/src/main.cpp and the web
 * src/utils/bleScale.js):
 *   READING  u8 version(1) u8 channel u8 flags(bit0 imbalance) u8 reserved
 *            u32 seq  i32 raw_adc   (little-endian)
 *   INFO     JSON {"deviceId","fw","channels"}
 */
import { useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import type { BleManager, Device, Subscription } from 'react-native-ble-plx';

export const BLE_SCALE_SERVICE = '80e33eb7-a0e4-4579-8e39-7fc9a6a273dd';
export const BLE_SCALE_READING = '42468394-3e4b-46c6-96e3-e69c378fef7f';
export const BLE_SCALE_INFO = '7f2ee069-4d75-4bbe-8a4e-f8fc5da35db9';

export type BleScaleStatus =
  | 'unavailable' // native module missing (dev client built before BLE was added) or no adapter
  | 'off' // Bluetooth turned off
  | 'denied' // permission refused
  | 'scanning'
  | 'connecting'
  | 'connected'
  | 'not-found';

export interface BleScaleReading {
  raw: number;
  channel: number;
  imbalance: boolean;
  seq: number;
  at: number;
}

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

export function decodeScaleReading(b64: string): BleScaleReading | null {
  const b = base64ToBytes(b64);
  if (b.length < 12 || b[0] !== 1) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    channel: b[1],
    imbalance: (b[2] & 0x01) !== 0,
    seq: v.getUint32(4, true),
    raw: v.getInt32(8, true),
    at: Date.now(),
  };
}

function decodeText(b64: string): string {
  const bytes = base64ToBytes(b64);
  let s = '';
  for (const c of bytes) s += String.fromCharCode(c);
  return s;
}

/** The scale's advertised name for a device id. */
export function scaleBleName(uniqueDeviceId: string): string {
  return `SpoolSync-${uniqueDeviceId.slice(0, 8)}`;
}

let manager: BleManager | null | undefined;

/**
 * Lazily create the BleManager. Returns null when the native module isn't in
 * this build (an older dev client), so the app keeps working without BLE.
 */
function getManager(): BleManager | null {
  if (manager !== undefined) return manager;
  try {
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

const SCAN_TIMEOUT_MS = 15_000;
const RETRY_MS = 10_000;

/**
 * Find the scale with this uniqueDeviceId nearby, connect and stream its
 * readings for `channel`. Disconnects on unmount; reconnects if the link drops.
 */
export function useBleScale(uniqueDeviceId: string | undefined, channel = 0) {
  const [status, setStatus] = useState<BleScaleStatus>('scanning');
  const [reading, setReading] = useState<BleScaleReading | null>(null);
  // Last failure, shown on screen so BLE problems are diagnosable on device.
  const [error, setError] = useState<string | null>(null);
  const channelRef = useRef(channel);
  channelRef.current = channel;

  useEffect(() => {
    if (!uniqueDeviceId) return;
    const ble = getManager();
    if (!ble) {
      setStatus('unavailable');
      return;
    }

    let cancelled = false;
    let device: Device | null = null;
    let subs: Subscription[] = [];
    let scanTimer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const wanted = scaleBleName(uniqueDeviceId);
    // Devices already tried and found to be a different scale this round.
    const rejected = new Set<string>();
    let connecting = false;
    const fail = (stage: string, e: unknown) => {
      const msg = `${stage}: ${(e as { message?: string })?.message ?? String(e)}`;
      console.warn(`[bleScale] ${msg}`);
      setError(msg);
    };

    const cleanupLink = () => {
      subs.forEach((s) => s.remove());
      subs = [];
    };

    const retryLater = () => {
      if (cancelled) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(scan, RETRY_MS);
    };

    const connect = async (found: Device) => {
      connecting = true;
      setStatus('connecting');
      let stage = 'connect';
      try {
        const d = await found.connect({ timeout: 10_000 });
        stage = 'discover services';
        if (cancelled) {
          await d.cancelConnection().catch(() => {});
          return;
        }
        await d.discoverAllServicesAndCharacteristics();
        // The name only carries a prefix (or was missing) — confirm the full id.
        stage = 'read info';
        const info = await d.readCharacteristicForService(BLE_SCALE_SERVICE, BLE_SCALE_INFO);
        const text = info.value ? decodeText(info.value) : '';
        let parsed: { deviceId?: string } | null;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error(`info is not JSON (${text.length} bytes: ${JSON.stringify(text.slice(0, 40))})`);
        }
        if (parsed?.deviceId !== uniqueDeviceId) {
          rejected.add(found.id);
          connecting = false;
          await d.cancelConnection().catch(() => {});
          scan(); // keep looking for the right scale
          return;
        }
        device = d;
        connecting = false;
        setError(null);
        setStatus('connected');
        subs.push(
          d.onDisconnected(() => {
            cleanupLink();
            device = null;
            if (!cancelled) {
              setStatus('scanning');
              scan();
            }
          }),
        );
        subs.push(
          d.monitorCharacteristicForService(BLE_SCALE_SERVICE, BLE_SCALE_READING, (err, ch) => {
            if (err || !ch?.value) return;
            const r = decodeScaleReading(ch.value);
            if (r && r.channel === channelRef.current) setReading(r);
          }),
        );
      } catch (e) {
        connecting = false;
        if (!cancelled) {
          fail(stage, e);
          found.cancelConnection().catch(() => {});
          setStatus('not-found');
          retryLater();
        }
      }
    };

    const scan = () => {
      if (cancelled) return;
      setStatus('scanning');
      clearTimeout(scanTimer);
      // allowDuplicates: iOS often reports the advert before the scan response
      // that carries the name, and without duplicates never reports it again.
      void ble.startDeviceScan([BLE_SCALE_SERVICE], { allowDuplicates: true }, (err, d) => {
        if (cancelled || connecting || !d) {
          if (err && !cancelled) {
            ble.stopDeviceScan();
            fail('scan', err);
            setStatus('not-found');
            retryLater();
          }
          return;
        }
        if (rejected.has(d.id)) return;
        const name = d.localName ?? d.name;
        // Our name, or no name yet: it advertises our service, so connect and
        // check the info characteristic.
        if (name === wanted || !name) {
          clearTimeout(scanTimer);
          ble.stopDeviceScan();
          void connect(d);
        }
      }).catch((e) => fail('scan', e));
      scanTimer = setTimeout(() => {
        ble.stopDeviceScan();
        if (!cancelled && !device && !connecting) {
          setStatus('not-found');
          retryLater();
        }
      }, SCAN_TIMEOUT_MS);
    };

    const stateSub = ble.onStateChange(async (state) => {
      if (cancelled) return;
      if (state === 'PoweredOn') {
        if (!(await ensurePermissions())) {
          setStatus('denied');
          return;
        }
        if (!device) scan();
      } else if (state === 'PoweredOff') {
        ble.stopDeviceScan();
        setStatus('off');
      } else if (state === 'Unsupported' || state === 'Unauthorized') {
        setStatus(state === 'Unauthorized' ? 'denied' : 'unavailable');
      }
    }, true);

    return () => {
      cancelled = true;
      clearTimeout(scanTimer);
      clearTimeout(retryTimer);
      stateSub.remove();
      ble.stopDeviceScan();
      cleanupLink();
      device?.cancelConnection().catch(() => {});
    };
  }, [uniqueDeviceId]);

  return { status, reading, error };
}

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
 * read its INFO (board id, channel count), then let go, so it is free for the
 * reading link afterwards. Used to add a scale with no server (standalone).
 */
export function useNearbyScales(active: boolean) {
  const [scales, setScales] = useState<NearbyScale[]>([]);
  const [status, setStatus] = useState<'idle' | 'scanning' | 'done' | 'unavailable' | 'off' | 'denied'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    const ble = getManager();
    if (!ble) {
      setStatus('unavailable');
      return;
    }
    let cancelled = false;
    const seen = new Set<string>();
    const queue: Device[] = [];
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setScales([]);
    setError(null);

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
          channels?: number;
        };
        if (parsed.deviceId && !cancelled) {
          const found: NearbyScale = {
            deviceId: parsed.deviceId,
            fw: parsed.fw ?? null,
            channels: Number.isInteger(parsed.channels) && parsed.channels! > 0 ? parsed.channels! : 1,
          };
          setScales((prev) => (prev.some((p) => p.deviceId === found.deviceId) ? prev : [...prev, found]));
        }
      } catch (e) {
        if (!cancelled) setError(`${d.localName ?? d.name ?? d.id}: ${(e as Error)?.message ?? String(e)}`);
      } finally {
        await d.cancelConnection().catch(() => undefined);
        busy = false;
        void probeNext();
      }
    };

    const start = async () => {
      if (!(await ensurePermissions())) {
        setStatus('denied');
        return;
      }
      setStatus('scanning');
      void ble
        .startDeviceScan([BLE_SCALE_SERVICE], { allowDuplicates: false }, (err, d) => {
          if (cancelled) return;
          if (err) {
            setError(err.message);
            return;
          }
          if (!d || seen.has(d.id)) return;
          seen.add(d.id);
          queue.push(d);
          void probeNext();
        })
        .catch((e) => setError(String(e)));
      timer = setTimeout(() => {
        ble.stopDeviceScan();
        if (!cancelled) setStatus('done');
      }, NEARBY_SCAN_MS);
    };

    const stateSub = ble.onStateChange((state) => {
      if (cancelled) return;
      if (state === 'PoweredOn') {
        stateSub.remove();
        void start();
      } else if (state === 'PoweredOff') setStatus('off');
      else if (state === 'Unauthorized') setStatus('denied');
      else if (state === 'Unsupported') setStatus('unavailable');
    }, true);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stateSub.remove();
      ble.stopDeviceScan();
    };
  }, [active]);

  return { scales, status, error };
}
