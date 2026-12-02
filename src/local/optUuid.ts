// OpenPrintTag uuids, as the SpoolSync server works them out
// (backend/src/utils/openPrintTagUuid.js). Keep the two in step: a spool the
// phone tagged in standalone mode must carry the same instance_uuid the server
// would give it when the inventory moves there.
import { sha1 } from '@noble/hashes/legacy.js';
import { strToU8 } from 'fflate';

const INSTANCE_NAMESPACE = '31062f81-b5bd-4f86-a5f8-46367e841508';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX_RE = /^(?:[0-9a-f]{2})+$/;
const UID_LENGTHS = new Set([4, 7, 8, 10]);
const NFCV_FIRST_BYTE = 0xe0;

export type TagFormat = 'OPENPRINTTAG' | 'NFC';

/** A canonical lowercase UUID string, or null when `value` is not one. */
export function normalizeUuid(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return UUID_RE.test(v) ? v : null;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function uuidToBytes(uuid: string): Uint8Array {
  return hexToBytes(uuid.replace(/-/g, ''));
}

function bytesToUuid(b: Uint8Array): string {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** UTF-8 bytes of a string (fflate's: Hermes may lack TextEncoder). */
export function utf8(s: string): Uint8Array {
  return strToU8(s);
}

/** RFC 4122 UUIDv5 of `name` (bytes) in `namespace`. */
export function uuid5(namespace: string, name: Uint8Array): string {
  const ns = uuidToBytes(namespace);
  const input = new Uint8Array(ns.length + name.length);
  input.set(ns, 0);
  input.set(name, ns.length);
  const b = sha1(input).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  return bytesToUuid(b);
}

/** The chip UID bytes, MSB first, from an nfcTagId such as "e0:04:01:08:66:2f:6f:bc", or null. */
export function uidBytes(nfcTagId: unknown): Uint8Array | null {
  if (typeof nfcTagId !== 'string') return null;
  const hex = nfcTagId.trim().toLowerCase().replace(/[:\-\s]/g, '');
  if (!HEX_RE.test(hex)) return null;
  const b = hexToBytes(hex);
  if (!UID_LENGTHS.has(b.length)) return null;
  if (b.length === 8 && b[0] !== NFCV_FIRST_BYTE && b[7] === NFCV_FIRST_BYTE) b.reverse();
  return b;
}

/** The instance_uuid the spec derives from a chip UID, or null. */
export function deriveInstanceUuid(nfcTagId: unknown): string | null {
  const b = uidBytes(nfcTagId);
  return b ? uuid5(INSTANCE_NAMESPACE, b) : null;
}

/** The tag's explicit instance_uuid when valid, else the one derived from its UID. */
export function resolveInstanceUuid(explicit: unknown, nfcTagId: unknown): string | null {
  return normalizeUuid(explicit) ?? deriveInstanceUuid(nfcTagId);
}

/** The tag format to store with a spool's tag (see the server's resolveTagFormat). */
export function resolveTagFormat(
  explicit: unknown,
  nfcTagId: unknown,
  explicitInstanceUuid: unknown,
): TagFormat | null {
  if (!nfcTagId) return null;
  const format = typeof explicit === 'string' ? explicit.toUpperCase() : null;
  if (format === 'OPENPRINTTAG' || format === 'NFC') return format;
  if (normalizeUuid(explicitInstanceUuid)) return 'OPENPRINTTAG';
  return null;
}
