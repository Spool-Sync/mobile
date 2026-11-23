import { Platform } from 'react-native';
import NfcManager, { Ndef, NfcError, NfcTech, TagEvent } from 'react-native-nfc-manager';
import { Decoder } from 'cbor-x';

import {
  MAIN,
  OPEN_PRINT_TAG_MIME,
  buildOpenPrintTagPayloadDetailed,
  planLayout,
  toCborValue,
  type CborValue,
  type ExistingOpenPrintTag,
  type OpenPrintTagWriteData,
} from './openPrintTagWriter';
import { inspectOpenPrintTag } from './openPrintTagInspect';
import { optLog, optLogError, optLogHex, optLogReport } from './optLog';
import { NfcV, type NfcVInfo } from './nfcv';
import {
  buildType5Image,
  changedBlocks,
  parseCapabilityContainer,
  parseType5Memory,
  type5Capacity,
  type5DataSize,
  type Type5Parse,
} from './type5';

/**
 * ============================================================================
 *  SpoolSync NFC module — UID FORMAT IS A LOCKED CONTRACT.
 * ============================================================================
 *
 *  The SpoolSync backend looks spools up by `nfcTagId` via GET /spools/by-nfc/:id.
 *  The server LOWERCASES the id, and the web/firmware writes the UID as the raw
 *  tag identifier bytes formatted as LOWERCASE, COLON-SEPARATED hex:
 *
 *      bytes [0x04, 0xA3, 0x2F, 0x8B]  ->  "04:a3:2f:8b"
 *
 *  >>> WARNING <<<
 *  The BYTE ORDER must match what the SpoolSync web app / firmware produced when
 *  the tag was linked. If the order is reversed (some ISO15693 / NfcV stacks
 *  expose the UID least-significant-byte first), the lookup silently 404s — the
 *  spool simply "isn't found" with no error. If you observe consistent 404s on
 *  tags you KNOW are linked, the most likely cause is byte-order: try reversing
 *  the identifier bytes for ISO15693 tags. Confirm against a tag whose UID you
 *  read in the web app before changing this.
 * ============================================================================
 */

export interface NfcScanResult {
  /** Lowercase, colon-separated hex UID — matches the SpoolSync nfcTagId contract. */
  uid: string;
  /** Parsed OpenPrintTag payload, if the tag carried one (for ingest prefill). */
  openPrintTag?: OpenPrintTagData | null;
  /** Raw tag event for callers needing low-level access. */
  raw: TagEvent;
}

/**
 * Format raw identifier bytes as lowercase colon-separated hex.
 * e.g. [0x04, 0xA3, 0x2F, 0x8B] -> "04:a3:2f:8b"
 */
export function formatUid(bytes: number[] | Uint8Array): string {
  return Array.from(bytes)
    .map((b) => (b & 0xff).toString(16).padStart(2, '0'))
    .join(':')
    .toLowerCase();
}

/**
 * Reverse the byte order of a colon-separated hex UID, keeping the same
 * lowercase colon-hex formatting. e.g. "04:a3:2f:8b" -> "8b:2f:a3:04".
 *
 * Used as a defensive fallback for ISO15693 / NfcV tags, whose stacks may
 * report the identifier least-significant-byte first (see the byte-order
 * warning above): if the forward lookup 404s we retry once with this ordering.
 */
export function reverseUid(uid: string): string {
  return uid.split(':').reverse().join(':');
}

/** Whether the device supports NFC at all. */
export async function isNfcSupported(): Promise<boolean> {
  try {
    return await NfcManager.isSupported();
  } catch {
    return false;
  }
}

/** Whether NFC is currently enabled (Android); iOS reports true when supported. */
export async function isNfcEnabled(): Promise<boolean> {
  try {
    return await NfcManager.isEnabled();
  } catch {
    return false;
  }
}

let nfcStarted = false;

/** Lazily start the NFC manager once per app session. */
async function ensureStarted(): Promise<void> {
  if (nfcStarted) return;
  await NfcManager.start();
  nfcStarted = true;
}

/**
 * Start a tag session, read one tag, and return its UID + any OpenPrintTag data.
 * Always cancels the technology request, even on error.
 */
export async function scanTag(): Promise<NfcScanResult> {
  await ensureStarted();
  try {
    // Ndef tech covers the common NTAG/OpenPrintTag case and still exposes the UID.
    await NfcManager.requestTechnology(NfcTech.Ndef);

    const tag = await NfcManager.getTag();
    if (!tag) {
      throw new Error('No NFC tag detected');
    }

    const idBytes = tagIdBytes(tag);
    if (!idBytes) {
      throw new Error('NFC tag has no readable identifier');
    }
    const uid = formatUid(idBytes);

    const openPrintTag = extractOpenPrintTag(tag);
    optLog('scan', {
      uid,
      tech: techLabel(tag),
      records: (tag.ndefMessage ?? []).length,
      openPrintTag: openPrintTag ? 'parsed' : 'none',
    });
    if (openPrintTag) optLog('scan parsed', openPrintTag as unknown as Record<string, unknown>);

    return { uid, openPrintTag, raw: tag };
  } catch (err) {
    optLogError('scan', err, nfcErrorName(err));
    throw err;
  } finally {
    // Best-effort cleanup; ignore errors from an already-closed session.
    NfcManager.cancelTechnologyRequest().catch(() => undefined);
  }
}

/** Cancel an in-flight scan (e.g. user backs out of the scan screen). */
export async function cancelScan(): Promise<void> {
  try {
    await NfcManager.cancelTechnologyRequest();
  } catch {
    // no-op
  }
}

/**
 * Extract the raw identifier bytes from a TagEvent.
 * `tag.id` is typically a hex string (no separators). Some stacks provide a byte
 * array; we handle both. See the byte-order warning at the top of this file.
 */
function tagIdBytes(tag: TagEvent): number[] | null {
  const id = (tag as { id?: unknown }).id;

  if (typeof id === 'string' && id.length > 0) {
    return hexStringToBytes(id);
  }
  if (Array.isArray(id)) {
    return id.map((b) => Number(b) & 0xff);
  }
  return null;
}

/** Convert a contiguous hex string ("04A32F8B") to a byte array. */
function hexStringToBytes(hex: string): number[] {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i + 1 < clean.length; i += 2) {
    bytes.push(parseInt(clean.slice(i, i + 2), 16));
  }
  return bytes;
}

// ============================================================================
//  OpenPrintTag CBOR parser
//  Ported from frontend/src/utils/openPrintTag.js — keep field map in sync.
// ============================================================================

export { OPEN_PRINT_TAG_MIME };
export type { OpenPrintTagWriteData };

// Decode CBOR maps as Map with integer keys (not objects with string keys) so
// tags can be merged and re-encoded without losing key types.
const cbor = new Decoder({ mapsAsObjects: false, useRecords: false } as never);

// material_type enum key -> abbreviation (from OpenPrintTag spec, main key 9).
const MATERIAL_TYPES: Record<number, string> = {
  0: 'PLA', 1: 'PETG', 2: 'TPU', 3: 'ABS', 4: 'ASA', 5: 'PC',
  6: 'PCTG', 7: 'PP', 8: 'PA6', 9: 'PA11', 10: 'PA12', 11: 'PA66',
  12: 'CPE', 13: 'TPE', 14: 'HIPS', 15: 'PHA', 16: 'PET', 17: 'PEI',
  18: 'PBT', 19: 'PVB', 20: 'PVA', 21: 'PEKK', 22: 'PEEK', 23: 'BVOH',
  24: 'TPC', 25: 'PPS', 26: 'PPSU', 27: 'PVC', 28: 'PEBA', 29: 'PVDF',
  30: 'PPA', 31: 'PCL', 32: 'PES', 33: 'PMMA', 34: 'POM', 35: 'PPE',
  36: 'PS', 37: 'PSU', 38: 'TPI', 39: 'SBS', 40: 'OBC', 41: 'EVA',
};

/**
 * Normalized OpenPrintTag payload for ingest prefill.
 * Field names align with the prompt's required ingest shape.
 */
export interface OpenPrintTagData {
  materialType: string | null;
  materialName: string | null;
  brand: string | null;
  fullWeight_g: number | null;
  spoolWeight_g: number | null;
  colorHex: string | null;
  density: number | null;
  diameter: number;
  nozzleMin: number | null;
  nozzleMax: number | null;
  bedMin: number | null;
  bedMax: number | null;
  consumed_g: number;
}

type CborMap = Map<unknown, unknown> | Record<string | number, unknown>;

/** Get a field from a decoded CBOR map (plain object or Map). */
function get(map: CborMap | null | undefined, key: number): unknown {
  if (!map) return undefined;
  if (map instanceof Map) return map.get(key);
  return (map as Record<number, unknown>)[key];
}

/** Convert 3-4 RGBA bytes to '#rrggbb' hex string. */
function bytesToHex(bytes: ArrayLike<number> | null | undefined): string | null {
  if (!bytes || bytes.length < 3) return null;
  return (
    '#' +
    Array.from({ length: 3 }, (_, i) => (bytes[i] & 0xff).toString(16).padStart(2, '0')).join('')
  );
}

function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function asString(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function extractFields(main: CborMap, aux: CborMap | null): OpenPrintTagData {
  const brand = asString(get(main, 11)); // brand_name
  const materialName = asString(get(main, 10)); // material_name
  const matTypeKey = asNumber(get(main, 9)); // material_type enum
  const materialType =
    (matTypeKey != null ? (MATERIAL_TYPES[matTypeKey] ?? null) : null) ??
    asString(get(main, 52)); // material_abbreviation fallback

  const colorBytes = get(main, 19) as ArrayLike<number> | undefined; // primary_color RGB(A)
  const colorHex = bytesToHex(colorBytes);

  const nominalWeight = asNumber(get(main, 16)); // nominal_full_wt
  const actualWeight = asNumber(get(main, 17)); // actual_full_wt
  const spoolWeight_g = asNumber(get(main, 18)); // empty_container_wt

  const nozzleMin = asNumber(get(main, 34));
  const nozzleMax = asNumber(get(main, 35));
  const bedMin = asNumber(get(main, 37));
  const bedMax = asNumber(get(main, 38));
  const diameter = asNumber(get(main, 30)) ?? 1.75; // default 1.75mm
  const density = asNumber(get(main, 29));

  const fullWeight_g = actualWeight ?? nominalWeight;
  const consumed_g = asNumber(get(aux, 0)) ?? 0; // aux key 0 = consumed_weight

  return {
    materialType,
    materialName,
    brand,
    fullWeight_g,
    spoolWeight_g,
    colorHex,
    density,
    diameter,
    nozzleMin,
    nozzleMax,
    bedMin,
    bedMax,
    consumed_g,
  };
}

interface OpenPrintTagRegions {
  meta: Map<unknown, unknown>;
  main: Map<unknown, unknown>;
  aux: Map<unknown, unknown> | null;
}

/**
 * Split an OpenPrintTag payload into its meta / main / aux CBOR maps.
 * meta key 0 = main_region_offset, key 2 = aux_region_offset, both relative
 * to the payload start. Returns null if the payload isn't OpenPrintTag CBOR.
 */
function decodeRegions(data: Uint8Array | number[]): OpenPrintTagRegions | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);

  // The payload concatenates several CBOR items (meta + main + aux, plus zero
  // padding). decode() throws unless the buffer is one value, so decode just
  // the FIRST item at an offset and tolerate trailing bytes.
  const decodeFirst = (b: Uint8Array): Map<unknown, unknown> | null => {
    let first: unknown;
    try {
      cbor.decodeMultiple(b, (v: unknown) => {
        first = v;
        return false; // stop after the first item
      });
    } catch (err) {
      if (first === undefined) throw err; // trailing padding after the item is fine
    }
    return first instanceof Map ? first : null;
  };

  const meta = decodeFirst(bytes);
  if (!meta) return null;

  const mainOffset = meta.get(0);
  const auxOffset = meta.get(2);

  let main: Map<unknown, unknown> | null = null;
  if (typeof mainOffset === 'number') {
    main = decodeFirst(bytes.slice(mainOffset));
  } else {
    // No explicit offset: the main section follows the meta section directly.
    const items: unknown[] = [];
    try {
      cbor.decodeMultiple(bytes, (v: unknown) => {
        items.push(v);
        return items.length < 2;
      });
    } catch {
      /* padding */
    }
    main = items[1] instanceof Map ? (items[1] as Map<unknown, unknown>) : null;
  }
  const aux = typeof auxOffset === 'number' ? decodeFirst(bytes.slice(auxOffset)) : null;

  if (!main) return null;
  return { meta, main, aux };
}

/**
 * Decode an OpenPrintTag payload (raw NDEF record bytes) into normalized fields.
 * Returns null on any failure.
 */
export function parseOpenPrintTagPayload(data: Uint8Array | number[]): OpenPrintTagData | null {
  try {
    const regions = decodeRegions(data);
    return regions ? extractFields(regions.main, regions.aux) : null;
  } catch (err) {
    console.error('[OpenPrintTag] parse error:', err);
    return null;
  }
}

/** Look for an OpenPrintTag MIME record on a scanned tag and parse it. */
function extractOpenPrintTag(tag: TagEvent): OpenPrintTagData | null {
  const records = (tag as { ndefMessage?: { type?: number[]; payload?: number[] }[] }).ndefMessage;
  if (!records || records.length === 0) return null;

  for (const record of records) {
    if (!record.type || !record.payload) continue;
    const mimeType = bytesToString(record.type);
    if (mimeType === OPEN_PRINT_TAG_MIME) {
      // Strip NDEF MIME record framing if present; payload here is the raw record data.
      const parsed = parseOpenPrintTagPayload(record.payload);
      if (parsed) return parsed;
    }
  }
  return null;
}

/** Decode a UTF-8 byte array (NDEF record type) to a string. */
function bytesToString(bytes: number[]): string {
  try {
    // Ndef.util.bytesToString is provided by react-native-nfc-manager.
    return Ndef.util.bytesToString(bytes);
  } catch {
    return String.fromCharCode(...bytes);
  }
}

// ============================================================================
//  OpenPrintTag writer
// ============================================================================

export interface WriteOpenPrintTagOptions {
  /**
   * Called with the tag UID before anything is written. Throw to abort, e.g.
   * when the tag is linked to a different spool.
   */
  beforeWrite?: (uid: string) => Promise<void> | void;
}

export interface WriteOpenPrintTagResult {
  uid: string;
  /** Bytes written (whole NDEF message). */
  bytesWritten: number;
  /** True when an existing OpenPrintTag record was updated in place. */
  updatedExisting: boolean;
  /** Fields left out to fit a small tag (empty when everything fit). */
  omitted: string[];
}

type RawRecord = { tnf: number; type: number[] | string; id?: number[] | string; payload: number[] };

function isOpenPrintTagRecord(r: RawRecord): boolean {
  if (r.tnf !== Ndef.TNF_MIME_MEDIA) return false;
  const t = typeof r.type === 'string' ? r.type : bytesToString(r.type);
  return t === OPEN_PRINT_TAG_MIME;
}

function asMap(v: Map<unknown, unknown> | null): Map<number | string, CborValue> | null {
  return v ? (toCborValue(v) as Map<number | string, CborValue>) : null;
}

/** Session techs: raw ISO 15693 first (SLIX2 etc.), then plain NDEF (NTAG…). */
function sessionTechs(): NfcTech[] {
  return Platform.OS === 'ios'
    ? [NfcTech.Iso15693IOS, NfcTech.Ndef]
    : [NfcTech.NfcV, NfcTech.Ndef, NfcTech.NdefFormatable];
}

const isRawNfcV = (tech: unknown) => tech === NfcTech.Iso15693IOS || tech === NfcTech.NfcV;

interface NfcVMemory {
  nfcv: NfcV;
  info: NfcVInfo;
  /** Data-area size we format/use (CC size if valid, else derived from the chip). */
  size: number;
  /** Raw memory from block 0, `size` bytes (rounded up to whole blocks). */
  mem: Uint8Array;
  parsed: Type5Parse;
}

async function readNfcVMemory(idBytes: number[], label: string): Promise<NfcVMemory> {
  const nfcv = new NfcV(idBytes);
  const info = await nfcv.getInfo();
  const chipSize = type5DataSize(info.blockCount, info.blockSize);
  // Read the CC first to learn the formatted size, then the data area.
  const head = await nfcv.readBlocks(0, 1, info.blockSize);
  const cc = parseCapabilityContainer(head);
  const size =
    cc && cc.magic === 0xe1 && cc.sizeBytes > 0 && cc.sizeBytes <= info.blockCount * info.blockSize
      ? cc.sizeBytes
      : chipSize;
  const blocks = Math.ceil(size / info.blockSize);
  const mem = await nfcv.readBlocks(0, blocks, info.blockSize);
  const parsed = parseType5Memory(mem);
  optLog(`${label}: nfc-v`, {
    blockSize: info.blockSize,
    blockCount: info.blockCount,
    icReference: info.icReference,
    cc: Array.from(mem.slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join(' '),
    dataArea: size,
    ndefMessage: parsed.ndefMessage ? `${parsed.ndefMessage.length} B` : 'none',
    issues: parsed.issues,
  });
  optLogHex(`${label}: tag memory`, mem);
  return { nfcv, info, size, mem, parsed };
}

function decodeRecords(message: Uint8Array | null): RawRecord[] {
  if (!message || message.length === 0) return [];
  try {
    return (Ndef.decodeMessage(Array.from(message)) ?? []) as unknown as RawRecord[];
  } catch (err) {
    optLogError('decode NDEF message', err);
    return [];
  }
}

/**
 * Build the NDEF message to write: OpenPrintTag record merged over any
 * existing one, other records kept in place, payload sized to `capacity`.
 */
function planMessage(
  data: OpenPrintTagWriteData,
  records: RawRecord[],
  capacity: number | null | undefined,
  ccSize: number,
): { bytes: number[]; existing: ExistingOpenPrintTag | null; omitted: string[] } {
  const optIndex = records.findIndex(isOpenPrintTagRecord);
  optLog('write: existing records', {
    records: records.map((r) => `${typeof r.type === 'string' ? r.type : bytesToString(r.type)}:${r.payload?.length ?? 0}B`),
    openPrintTagIndex: optIndex,
  });

  let existing: ExistingOpenPrintTag | null = null;
  if (optIndex >= 0) {
    const old = Uint8Array.from(records[optIndex].payload);
    optLogReport('write: existing OpenPrintTag', inspectOpenPrintTag(old));
    optLogHex('write: existing payload', old);
    const regions = decodeRegions(records[optIndex].payload);
    if (regions) {
      const wp = regions.main.get(MAIN.writeProtection);
      if (typeof wp === 'number' && wp !== 0) {
        throw new Error('This tag is write-protected (OpenPrintTag write_protection is set)');
      }
      existing = { main: asMap(regions.main)!, aux: asMap(regions.aux) };
    }
  }

  // Fill the tag like the reference initializer so the printer can update
  // the aux region in place. Unknown capacity falls back to a compact payload.
  const recordSize = (r: RawRecord) => Ndef.encodeMessage([r] as never)?.length ?? 0;
  const before = optIndex >= 0 ? records.slice(0, optIndex) : records;
  const after = optIndex >= 0 ? records.slice(optIndex + 1) : [];
  const layout = capacity
    ? planLayout({
        capacity,
        otherRecordsBefore: before.reduce((n, r) => n + recordSize(r), 0),
        otherRecordsAfter: after.reduce((n, r) => n + recordSize(r), 0),
        ccSize,
      })
    : null;
  optLog('write: layout', { capacity, layout: layout ?? 'compact (capacity unknown)' });

  const { payload, omitted } = buildOpenPrintTagPayloadDetailed(data, existing, layout);
  if (omitted.length) optLog('write: small tag, compacted', { omitted });

  // Self-check: never put data on a tag that the printer would reject.
  const check = inspectOpenPrintTag(payload);
  optLogReport('write: new OpenPrintTag', check);
  optLogHex('write: new payload', payload);
  const fatal = check.issues.filter((i) => i.severity === 'error');
  if (fatal.length) {
    throw new Error(`Refusing to write: ${fatal.map((i) => i.message).join(' ')}`);
  }

  const record = Ndef.record(Ndef.TNF_MIME_MEDIA, OPEN_PRINT_TAG_MIME, [], Array.from(payload));
  const bytes = Ndef.encodeMessage([...before, record as unknown as RawRecord, ...after] as never);
  if (!bytes) throw new Error('Failed to encode NDEF message');
  if (capacity && bytes.length > capacity) {
    throw new Error(
      `Tag too small: needs ${bytes.length} B, tag holds ${capacity} B. Use an ICODE SLIX2 or NTAG215/216 tag.`,
    );
  }
  return { bytes, existing, omitted };
}

/**
 * Tap a tag and write the spool's data as an OpenPrintTag record.
 *
 * - ISO 15693 tags (ICODE SLIX2, what Prusa uses) are written block by block
 *   through raw ISO 15693 commands — CC, NDEF TLV, record, terminator — so it
 *   works even when the OS NDEF stack calls the tag unsupported, and blank
 *   tags get formatted (on iOS too). Written blocks are read back to verify.
 * - Other tags (NTAG…) go through the OS NDEF API.
 * - Keeps other NDEF records and OpenPrintTag fields this app doesn't manage.
 * - Refuses read-only tags and OpenPrintTag write-protected data.
 */
export async function writeOpenPrintTag(
  data: OpenPrintTagWriteData,
  opts: WriteOpenPrintTagOptions = {},
): Promise<WriteOpenPrintTagResult> {
  await ensureStarted();
  try {
    const tech = await NfcManager.requestTechnology(sessionTechs(), {
      alertMessage: 'Hold your phone near the spool tag',
    });

    const tag = await NfcManager.getTag();
    if (!tag) throw new Error('No NFC tag detected');
    const idBytes = tagIdBytes(tag);
    if (!idBytes) throw new Error('NFC tag has no readable identifier');
    const uid = formatUid(idBytes);
    optLog('write: tag detected', { uid, tech: techLabel(tag), session: String(tech), maxSize: tag.maxSize });
    optLog('write: data', data as unknown as Record<string, unknown>);

    await opts.beforeWrite?.(uid);

    // ---- Raw ISO 15693 path ------------------------------------------------
    if (isRawNfcV(tech)) {
      const { nfcv, info, size, mem, parsed } = await readNfcVMemory(idBytes, 'write');
      if (parsed.cc?.magic === 0xe1 && parsed.cc.writeAccess !== 0) {
        throw new Error('This tag is locked (read-only) and cannot be written.');
      }
      const formatted = parsed.cc?.magic === 0xe1;
      const { bytes, existing, omitted } = planMessage(data, decodeRecords(parsed.ndefMessage), type5Capacity(size), 4);

      const image = buildType5Image(bytes, size, formatted ? parsed.cc : null);
      const changed = changedBlocks(mem, image, info.blockSize);
      optLog('write: writing blocks', {
        via: 'iso15693',
        formatting: !formatted,
        ndefMessageBytes: bytes.length,
        dataArea: size,
        blocks: changed.length,
      });
      for (const b of changed) {
        await nfcv.writeBlock(b, Array.from(image.slice(b * info.blockSize, (b + 1) * info.blockSize)));
      }

      // Verify what the printer will read.
      const verify = await nfcv.readBlocks(0, Math.ceil(size / info.blockSize), info.blockSize);
      const bad = changedBlocks(verify, image, info.blockSize);
      if (bad.length) {
        optLogHex('write: verify memory', verify);
        throw new Error(`Write verification failed on ${bad.length} block(s) (${bad.slice(0, 5).join(', ')}…). Retry.`);
      }

      NfcManager.setAlertMessageIOS?.('Tag written')?.catch?.(() => undefined);
      optLog('write: done', { uid, blocksWritten: changed.length, verified: true, updatedExisting: existing != null });
      return { uid, bytesWritten: changed.length * info.blockSize, updatedExisting: existing != null, omitted };
    }

    // ---- OS NDEF path (NTAG etc.) -------------------------------------------
    let capacity = tag.maxSize;
    if (tech === NfcTech.Ndef) {
      const status = await NfcManager.ndefHandler.getNdefStatus().catch((e: unknown) => {
        optLogError('write: getNdefStatus', e, nfcErrorName(e));
        return null;
      });
      optLog('write: ndef status', {
        status: status ? (NDEF_STATUS[status.status] ?? status.status) : 'unavailable',
        capacity: status?.capacity,
      });
      if (status?.status === 3) throw new Error('This tag is locked (read-only) and cannot be written.');
      if (status?.status === 1) throw new Error('This tag does not support NDEF.');
      if (!capacity && status?.capacity) capacity = status.capacity;
    }

    const records = ((tag.ndefMessage ?? []) as unknown as RawRecord[]).slice();
    const { bytes, existing, omitted } = planMessage(data, records, capacity, 0);

    optLog('write: writing', {
      ndefMessageBytes: bytes.length,
      capacity,
      via: tech === NfcTech.NdefFormatable ? 'formatNdef' : 'writeNdefMessage',
    });
    if (tech === NfcTech.NdefFormatable) {
      await NfcManager.ndefFormatableHandlerAndroid.formatNdef(bytes);
    } else {
      await NfcManager.ndefHandler.writeNdefMessage(bytes);
    }
    NfcManager.setAlertMessageIOS?.('Tag written')?.catch?.(() => undefined);
    optLog('write: done', { uid, bytesWritten: bytes.length, updatedExisting: existing != null });

    return { uid, bytesWritten: bytes.length, updatedExisting: existing != null, omitted };
  } catch (err) {
    optLogError('write', err, nfcErrorName(err));
    throw err;
  } finally {
    NfcManager.cancelTechnologyRequest().catch(() => undefined);
  }
}

// ============================================================================
//  OpenPrintTag raw read (for the inspector screen)
// ============================================================================

export interface RawTagRead {
  uid: string;
  /** Platform tag type / tech list, for display. */
  tech: string;
  /** Largest NDEF message the tag accepts, when known. */
  capacity: number | null;
  /** Every NDEF record on the tag. */
  records: { tnf: number; type: string; payloadLength: number }[];
  /** Payload of the OpenPrintTag record, or null if the tag has none. */
  openPrintTagPayload: Uint8Array | null;
  /** ISO 15693 tags: raw memory view (capability container, TLV problems). */
  nfcv?: {
    blockSize: number;
    blockCount: number;
    cc: string;
    dataArea: number;
    issues: string[];
    memory: Uint8Array;
  };
}

/** Tap a tag and return its NDEF records + raw OpenPrintTag payload. */
export async function readTagRaw(): Promise<RawTagRead> {
  await ensureStarted();
  try {
    const tech = await NfcManager.requestTechnology(sessionTechs(), {
      alertMessage: 'Hold your phone near the tag to read it',
    });
    const tag = await NfcManager.getTag();
    if (!tag) throw new Error('No NFC tag detected');
    const idBytes = tagIdBytes(tag);
    if (!idBytes) throw new Error('NFC tag has no readable identifier');

    let raw: RawRecord[];
    let capacity: number | null = tag.maxSize ?? null;
    let nfcvView: RawTagRead['nfcv'];

    if (isRawNfcV(tech)) {
      const m = await readNfcVMemory(idBytes, 'read');
      raw = decodeRecords(m.parsed.ndefMessage);
      capacity = type5Capacity(m.size);
      nfcvView = {
        blockSize: m.info.blockSize,
        blockCount: m.info.blockCount,
        cc: Array.from(m.mem.slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join(' '),
        dataArea: m.size,
        issues: m.parsed.issues,
        memory: m.mem,
      };
    } else {
      raw = (tag.ndefMessage ?? []) as unknown as RawRecord[];
      if (!capacity && tech === NfcTech.Ndef) {
        capacity = await NfcManager.ndefHandler
          .getNdefStatus()
          .then((st) => st.capacity || null)
          .catch(() => null);
      }
    }

    const records = raw.map((r) => ({
      tnf: r.tnf,
      type: typeof r.type === 'string' ? r.type : bytesToString(r.type),
      payloadLength: r.payload?.length ?? 0,
    }));
    const opt = raw.find(isOpenPrintTagRecord);
    const result: RawTagRead = {
      uid: formatUid(idBytes),
      tech: techLabel(tag),
      capacity,
      records,
      openPrintTagPayload: opt ? Uint8Array.from(opt.payload) : null,
      nfcv: nfcvView,
    };

    optLog('read', {
      uid: result.uid,
      tech: result.tech,
      session: String(tech),
      capacity,
      records: records.map((r) => `${r.type || `TNF${r.tnf}`}:${r.payloadLength}B`),
    });
    if (result.openPrintTagPayload) {
      optLogReport('read: OpenPrintTag', inspectOpenPrintTag(result.openPrintTagPayload));
      optLogHex('read: payload', result.openPrintTagPayload);
    } else {
      optLog('read: no OpenPrintTag record');
    }

    NfcManager.setAlertMessageIOS?.('Tag read')?.catch?.(() => undefined);
    return result;
  } catch (err) {
    optLogError('read', err, nfcErrorName(err));
    throw err;
  } finally {
    NfcManager.cancelTechnologyRequest().catch(() => undefined);
  }
}

/** Human-readable tag technology (Android tech list or iOS tag type). */
function techLabel(tag: TagEvent): string {
  return (
    (tag.techTypes ?? []).map((t) => t.replace('android.nfc.tech.', '')).join(', ') ||
    tag.type ||
    'unknown'
  );
}

const NDEF_STATUS: Record<number, string> = { 1: 'NotSupported', 2: 'ReadWrite', 3: 'ReadOnly' };

/**
 * react-native-nfc-manager reports iOS failures as error *classes* with an
 * empty message (TagNotWritable, TagSizeTooSmall, …). Turn them into text.
 */
const NFC_ERROR_TEXT: [new (...a: never[]) => Error, string, string][] = [
  [NfcError.UserCancel, 'UserCancel', 'Cancelled.'],
  [NfcError.Timeout, 'Timeout', 'Timed out waiting for a tag. Try again.'],
  [NfcError.TagConnectionLost, 'TagConnectionLost', 'Lost the tag mid-write — hold the phone still over the tag and retry.'],
  [NfcError.TagNotConnected, 'TagNotConnected', 'Tag disconnected. Hold the phone still and retry.'],
  [NfcError.TagNotWritable, 'TagNotWritable', 'This tag is not writable (locked or read-only).'],
  [NfcError.TagSizeTooSmall, 'TagSizeTooSmall', 'The tag is too small for this data.'],
  [NfcError.TagUpdateFailure, 'TagUpdateFailure', 'The tag rejected the write. It may be locked, or not NDEF-formatted.'],
  [NfcError.ZeroLengthMessage, 'ZeroLengthMessage', 'Nothing to write (empty NDEF message).'],
  [NfcError.TagResponseError, 'TagResponseError', 'The tag returned an error. Retry, or try another tag.'],
  [NfcError.SessionInvalidated, 'SessionInvalidated', 'The NFC session ended. Try again.'],
  [NfcError.SystemBusy, 'SystemBusy', 'NFC is busy. Try again in a moment.'],
  [NfcError.UnsupportedFeature, 'UnsupportedFeature', 'This tag or device does not support that NFC operation.'],
];

/** The NfcError class name of `err` (minification-safe), or null. */
export function nfcErrorName(err: unknown): string | null {
  for (const [cls, name] of NFC_ERROR_TEXT) if (err instanceof cls) return name;
  return err instanceof NfcError.NfcErrorBase ? 'NfcError' : null;
}

export function describeNfcError(err: unknown): string {
  const e = err as { message?: string } | null;
  if (e?.message) return e.message;
  for (const [cls, , text] of NFC_ERROR_TEXT) if (err instanceof cls) return text;
  return err instanceof NfcError.NfcErrorBase ? 'NFC error (no details from the system).' : '';
}
