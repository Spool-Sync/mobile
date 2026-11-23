/**
 * ============================================================================
 *  OpenPrintTag writer — builds an `application/vnd.openprinttag` NDEF payload
 *  that Prusa printers / Prusa apps can read.
 * ============================================================================
 *
 *  Spec: https://github.com/OpenPrintTag/openprinttag-specification
 *        (docs_src/nfc_data_format.md + data/{meta,main,aux}_fields.yaml)
 *
 *  Payload = meta section (CBOR map, always first)
 *          + main region (CBOR map, at meta[0] main_region_offset)
 *          + aux region  (CBOR map, at meta[2] aux_region_offset, >=16 B
 *                         allocated, 32 B recommended, indefinite-length root)
 *  Offsets are relative to the start of the NDEF record payload. Every section
 *  is <= 512 B. Unused space is zero-filled.
 *
 *  This module is deliberately free of React Native imports so it can be
 *  exercised from plain Node. The NFC session lives in ./nfc.ts.
 * ============================================================================
 */

// ---------------------------------------------------------------------------
//  Minimal CBOR encoder (RFC 8949). We hand-roll this instead of using cbor-x's
//  encoder because cbor-x emits its own "record" extension (tag 105) for plain
//  objects and we need exact control: integer map keys, an indefinite-length
//  aux map, and compact floats.
// ---------------------------------------------------------------------------

export type CborValue =
  | number
  | string
  | boolean
  | null
  | Uint8Array
  | CborValue[]
  | Map<number | string, CborValue>;

class ByteWriter {
  private bytes: number[] = [];
  push(...b: number[]) {
    for (const x of b) this.bytes.push(x & 0xff);
  }
  pushAll(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.bytes.push(b[i] & 0xff);
  }
  head(major: number, n: number) {
    const m = major << 5;
    if (n < 24) this.push(m | n);
    else if (n < 0x100) this.push(m | 24, n);
    else if (n < 0x10000) this.push(m | 25, n >> 8, n);
    else if (n < 0x100000000) this.push(m | 26, n >>> 24, n >>> 16, n >>> 8, n);
    else {
      const hi = Math.floor(n / 0x100000000);
      const lo = n >>> 0;
      this.push(m | 27, hi >>> 24, hi >>> 16, hi >>> 8, hi, lo >>> 24, lo >>> 16, lo >>> 8, lo);
    }
  }
  result(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function encodeNumber(w: ByteWriter, n: number) {
  if (Number.isInteger(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER) {
    if (n >= 0) w.head(0, n);
    else w.head(1, -1 - n);
    return;
  }
  // ALWAYS single precision, never float64: Prusa firmware decodes numbers
  // with nanocbor_get_float(), which only accepts half/single floats — a
  // double (0xfb) fails with INVALID_TYPE and the printer reports the tag
  // region as corrupt. float32 is plenty for grams / g·cm⁻³ / mm.
  const f32 = new Float32Array([n]);
  const b = new Uint8Array(f32.buffer);
  const le = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  w.push(0xfa);
  w.pushAll(le ? Array.from(b).reverse() : b);
}

function encodeInto(w: ByteWriter, v: CborValue, indefinite = false) {
  if (v === null) return w.push(0xf6);
  if (v === true) return w.push(0xf5);
  if (v === false) return w.push(0xf4);
  if (typeof v === 'number') return encodeNumber(w, v);
  if (typeof v === 'string') {
    const b = utf8(v);
    w.head(3, b.length);
    return w.pushAll(b);
  }
  if (v instanceof Uint8Array) {
    w.head(2, v.length);
    return w.pushAll(v);
  }
  if (Array.isArray(v)) {
    w.head(4, v.length);
    for (const item of v) encodeInto(w, item);
    return;
  }
  if (v instanceof Map) {
    if (indefinite) w.push(0xbf);
    else w.head(5, v.size);
    // Sort keys like the reference tooling (rec_update.py --canonical):
    // integers ascending, then strings.
    const entries = [...v].sort(([a], [b]) =>
      typeof a === typeof b ? (a < b ? -1 : a > b ? 1 : 0) : typeof a === 'number' ? -1 : 1,
    );
    for (const [k, val] of entries) {
      encodeInto(w, k);
      encodeInto(w, val);
    }
    if (indefinite) w.push(0xff);
    return;
  }
  throw new Error(`OpenPrintTag: cannot CBOR-encode value of type ${typeof v}`);
}

export function cborEncode(v: CborValue, opts: { indefinite?: boolean } = {}): Uint8Array {
  const w = new ByteWriter();
  encodeInto(w, v, opts.indefinite);
  return w.result();
}

/**
 * Normalise a value decoded by cbor-x (with `mapsAsObjects: false`) into our
 * CborValue shape so unknown keys from an existing tag can be re-encoded.
 * Throws on anything we can't faithfully re-encode (e.g. CBOR tags), so we
 * never silently drop data the spec says must be preserved.
 */
export function toCborValue(v: unknown): CborValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (v instanceof Uint8Array) return new Uint8Array(v);
  if (Array.isArray(v)) return v.map(toCborValue);
  if (v instanceof Map) {
    const m = new Map<number | string, CborValue>();
    for (const [k, val] of v) {
      if (typeof k !== 'number' && typeof k !== 'string') {
        throw new Error('OpenPrintTag: unsupported map key on existing tag');
      }
      m.set(k, toCborValue(val));
    }
    return m;
  }
  throw new Error('OpenPrintTag: existing tag holds a value this app cannot preserve');
}

// ---------------------------------------------------------------------------
//  Field keys / enums (keep in sync with the parser in ./nfc.ts)
// ---------------------------------------------------------------------------

export const META = {
  mainRegionOffset: 0,
  mainRegionSize: 1,
  auxRegionOffset: 2,
  auxRegionSize: 3,
} as const;

export const MAIN = {
  instanceUuid: 0,
  materialClass: 8,
  materialType: 9,
  materialName: 10,
  brandName: 11,
  writeProtection: 13,
  nominalNettoFullWeight: 16,
  actualNettoFullWeight: 17,
  emptyContainerWeight: 18,
  primaryColor: 19,
  density: 29,
  filamentDiameter: 30,
  minPrintTemperature: 34,
  maxPrintTemperature: 35,
  minBedTemperature: 37,
  maxBedTemperature: 38,
  materialAbbreviation: 52,
} as const;

export const AUX = {
  consumedWeight: 0,
} as const;

export const MATERIAL_CLASS_FFF = 0;

/** material_type enum (data/material_type_enum.yaml). */
export const MATERIAL_TYPE_ABBR: readonly string[] = [
  'PLA', 'PETG', 'TPU', 'ABS', 'ASA', 'PC', 'PCTG', 'PP', 'PA6', 'PA11',
  'PA12', 'PA66', 'CPE', 'TPE', 'HIPS', 'PHA', 'PET', 'PEI', 'PBT', 'PVB',
  'PVA', 'PEKK', 'PEEK', 'BVOH', 'TPC', 'PPS', 'PPSU', 'PVC', 'PEBA', 'PVDF',
  'PPA', 'PCL', 'PES', 'PMMA', 'POM', 'PPE', 'PS', 'PSU', 'TPI', 'SBS',
  'OBC', 'EVA', 'PA612',
];

/** Map a free-form material string ("pla", "PETG-CF", "PA-12") to the enum. */
export function materialTypeKey(material: string | null | undefined): number | null {
  if (!material) return null;
  const norm = material.trim().toUpperCase().replace(/[\s\-_]/g, '');
  const exact = MATERIAL_TYPE_ABBR.findIndex((a) => a === norm);
  if (exact >= 0) return exact;
  // "PETG CF", "PLA+" etc: longest enum abbreviation that prefixes the name.
  let best = -1;
  MATERIAL_TYPE_ABBR.forEach((a, i) => {
    if (norm.startsWith(a) && (best < 0 || a.length > MATERIAL_TYPE_ABBR[best].length)) best = i;
  });
  return best >= 0 ? best : null;
}

/** Truncate to at most `maxBytes` of UTF-8 without splitting a code point. */
export function truncateUtf8(s: string, maxBytes: number): string {
  if (utf8(s).length <= maxBytes) return s;
  let out = '';
  for (const ch of s) {
    if (utf8(out + ch).length > maxBytes) break;
    out += ch;
  }
  return out;
}

/** '#rrggbb' / 'rrggbb' / '#rrggbbaa' -> RGB(A) byte string, or null. */
export function colorBytes(hex: string | null | undefined): Uint8Array | null {
  if (!hex) return null;
  const h = hex.trim().replace(/^#/, '');
  if (!/^(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(h)) return null;
  const out: number[] = [];
  for (let i = 0; i < h.length; i += 2) out.push(parseInt(h.slice(i, i + 2), 16));
  // 4th byte 0xFF is redundant (3 bytes = opaque) — keep the tag small.
  if (out.length === 4 && out[3] === 0xff) out.pop();
  return Uint8Array.from(out);
}

// ---------------------------------------------------------------------------
//  Payload builder
// ---------------------------------------------------------------------------

/** SpoolSync-side data to put on the tag. Units: grams, °C, mm, g/cm³. */
export interface OpenPrintTagWriteData {
  materialType?: string | null;
  materialName?: string | null;
  brand?: string | null;
  /** Filament-only (netto) weight of a full spool, grams. */
  nettoFullWeight_g?: number | null;
  /** Empty spool / container weight, grams. */
  emptyContainerWeight_g?: number | null;
  colorHex?: string | null;
  density?: number | null;
  diameter_mm?: number | null;
  nozzleMin?: number | null;
  nozzleMax?: number | null;
  bedMin?: number | null;
  bedMax?: number | null;
  /** Filament consumed so far, grams (aux region). */
  consumed_g?: number | null;
}

/** Existing tag contents, used to preserve keys we don't manage. */
export interface ExistingOpenPrintTag {
  main: Map<number | string, CborValue>;
  aux: Map<number | string, CborValue> | null;
}

export const MAX_SECTION_BYTES = 512;
/** Recommended aux allocation; gives the printer room to update consumed_weight. */
export const AUX_REGION_BYTES = 32;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Set `key` only when we have a value; otherwise keep whatever the tag had. */
function setIfPresent(m: Map<number | string, CborValue>, key: number, v: CborValue | undefined) {
  if (v === undefined || v === null) return;
  m.set(key, v);
}

/** Build the main-region map (merged over any existing main map). */
export function buildMainMap(
  data: OpenPrintTagWriteData,
  existing?: Map<number | string, CborValue> | null,
): Map<number | string, CborValue> {
  const m = new Map<number | string, CborValue>(existing ?? []);

  m.set(MAIN.materialClass, MATERIAL_CLASS_FFF);

  const typeKey = materialTypeKey(data.materialType);
  if (typeKey != null) {
    m.set(MAIN.materialType, typeKey);
  } else if (data.materialType) {
    // Not in the enum: readers fall back to material_abbreviation.
    m.delete(MAIN.materialType);
    m.set(MAIN.materialAbbreviation, truncateUtf8(data.materialType.trim().toUpperCase(), 7));
  }

  const name = data.materialName?.trim();
  if (name) m.set(MAIN.materialName, truncateUtf8(name, 63));
  const brand = data.brand?.trim();
  if (brand) m.set(MAIN.brandName, truncateUtf8(brand, 31));

  if (isNum(data.nettoFullWeight_g) && data.nettoFullWeight_g > 0) {
    const w = round1(data.nettoFullWeight_g);
    // Keep a manufacturer's nominal weight; our measured value is the actual one.
    if (!isNum(m.get(MAIN.nominalNettoFullWeight))) m.set(MAIN.nominalNettoFullWeight, w);
    m.set(MAIN.actualNettoFullWeight, w);
  }
  // Prusa firmware's usage tracker reads actual_netto_full_weight (17) to
  // compute remaining filament; without a full weight it refuses to track.
  // Always emit 17 (falling back to a nominal weight already on the tag).
  if (!isNum(m.get(MAIN.actualNettoFullWeight))) {
    const nominal = m.get(MAIN.nominalNettoFullWeight);
    if (isNum(nominal) && nominal > 0) m.set(MAIN.actualNettoFullWeight, nominal);
  }
  const full = m.get(MAIN.actualNettoFullWeight);
  if (!isNum(full) || full <= 0) {
    throw new Error(
      'Spool has no filament weight — set its full weight before writing the tag (printers need it to track usage).',
    );
  }
  if (!isNum(m.get(MAIN.nominalNettoFullWeight))) m.set(MAIN.nominalNettoFullWeight, full);

  if (isNum(data.emptyContainerWeight_g) && data.emptyContainerWeight_g >= 0) {
    m.set(MAIN.emptyContainerWeight, round1(data.emptyContainerWeight_g));
  }

  setIfPresent(m, MAIN.primaryColor, colorBytes(data.colorHex) ?? undefined);
  if (isNum(data.density) && data.density > 0) m.set(MAIN.density, data.density);
  if (isNum(data.diameter_mm) && data.diameter_mm > 0) m.set(MAIN.filamentDiameter, data.diameter_mm);

  const temp = (key: number, v: number | null | undefined) => {
    if (isNum(v)) m.set(key, Math.round(v));
  };
  temp(MAIN.minPrintTemperature, data.nozzleMin);
  temp(MAIN.maxPrintTemperature, data.nozzleMax);
  temp(MAIN.minBedTemperature, data.bedMin);
  temp(MAIN.maxBedTemperature, data.bedMax);

  return m;
}

export function buildAuxMap(
  data: OpenPrintTagWriteData,
  existing?: Map<number | string, CborValue> | null,
): Map<number | string, CborValue> {
  const m = new Map<number | string, CborValue>(existing ?? []);
  const consumed = isNum(data.consumed_g) ? Math.max(0, round1(data.consumed_g)) : 0;
  m.set(AUX.consumedWeight, consumed);
  return m;
}

/**
 * Where the payload will sit on the tag. Supplying this produces the same
 * layout as the reference `nfc_initialize.py`: the record fills the tag's
 * whole NDEF area and the aux region sits at the end, aligned to a memory
 * block, so a printer can update consumed_weight in place without rewriting
 * the NDEF message.
 */
export interface OpenPrintTagLayout {
  /** Total payload size to emit (bytes). Zero padding fills the gap. */
  payloadSize: number;
  /** Absolute offset of the payload in tag memory (for block alignment). */
  payloadStart: number;
  /** Memory block size (4 for ICODE SLIX2 / NTAG). 1 disables alignment. */
  blockSize?: number;
}

/**
 * Build the complete NDEF record payload for `application/vnd.openprinttag`.
 * instance_uuid (main key 0) is only kept if the tag already had one; when
 * absent, readers derive it from the chip UID (spec 3.2.1), which is what we
 * want for a tag bound to exactly one physical spool.
 *
 * Without `layout` the payload is compact: meta + main + a 32 B aux region.
 */
export function buildOpenPrintTagPayload(
  data: OpenPrintTagWriteData,
  existing?: ExistingOpenPrintTag | null,
  layout?: OpenPrintTagLayout | null,
): Uint8Array {
  return buildOpenPrintTagPayloadDetailed(data, existing, layout).payload;
}

class TagTooSmallError extends Error {
  readonly need: number;
  readonly have: number;
  constructor(need: number, have: number) {
    super(`Tag too small: OpenPrintTag data needs ~${need} B, tag has ${have} B`);
    this.need = need;
    this.have = have;
  }
}

/** Minimum aux allocation allowed by the spec (used when space is tight). */
const AUX_REGION_MIN_BYTES = 16;

/**
 * Fields dropped, in order, when the data does not fit a small tag (e.g. a
 * 112 B ICODE SLIX). Each step only removes something the printer can live
 * without; material_class, material_type, actual_netto_full_weight and the
 * aux region (consumed_weight) are always kept so usage tracking still works.
 */
function shortenName(m: Map<number | string, CborValue>, max: number): boolean {
  const n = m.get(MAIN.materialName);
  if (typeof n !== 'string' || new TextEncoder().encode(n).length <= max) return false;
  m.set(MAIN.materialName, truncateUtf8(n, max).trimEnd());
  return true;
}

const COMPACT_STEPS: { label: string; apply: (main: Map<number | string, CborValue>) => boolean }[] = [
  {
    label: 'nominal_netto_full_weight (same as actual)',
    apply: (m) => m.get(MAIN.nominalNettoFullWeight) === m.get(MAIN.actualNettoFullWeight) && m.delete(MAIN.nominalNettoFullWeight),
  },
  {
    label: 'filament_diameter (1.75 mm is the default)',
    apply: (m) => Math.abs(Number(m.get(MAIN.filamentDiameter)) - 1.75) < 1e-6 && m.delete(MAIN.filamentDiameter),
  },
  { label: 'aux region 32 → 16 B', apply: () => true },
  {
    label: 'bed temperatures',
    apply: (m) => [m.delete(MAIN.minBedTemperature), m.delete(MAIN.maxBedTemperature)].some(Boolean),
  },
  {
    label: 'print temperatures',
    apply: (m) => [m.delete(MAIN.minPrintTemperature), m.delete(MAIN.maxPrintTemperature)].some(Boolean),
  },
  { label: 'empty_container_weight', apply: (m) => m.delete(MAIN.emptyContainerWeight) },
  { label: 'density', apply: (m) => m.delete(MAIN.density) },
  { label: 'material_name shortened', apply: (m) => shortenName(m, 16) },
  { label: 'primary_color', apply: (m) => m.delete(MAIN.primaryColor) },
  { label: 'brand_name', apply: (m) => m.delete(MAIN.brandName) },
  { label: 'material_name shortened further', apply: (m) => shortenName(m, 8) },
];

/**
 * Like buildOpenPrintTagPayload, but also reports which fields had to be
 * omitted to fit a small tag (empty when everything fit).
 */
export function buildOpenPrintTagPayloadDetailed(
  data: OpenPrintTagWriteData,
  existing?: ExistingOpenPrintTag | null,
  layout?: OpenPrintTagLayout | null,
): { payload: Uint8Array; omitted: string[] } {
  const main = buildMainMap(data, existing?.main);
  const aux = buildAuxMap(data, existing?.aux);
  const omitted: string[] = [];
  let auxMin = AUX_REGION_BYTES;

  try {
    return { payload: assemblePayload(main, aux, layout, auxMin), omitted };
  } catch (e) {
    if (!(e instanceof TagTooSmallError) || !layout) throw e;
    let last: TagTooSmallError = e;
    for (const step of COMPACT_STEPS) {
      const changed = step.label.startsWith('aux region')
        ? auxMin !== AUX_REGION_MIN_BYTES && ((auxMin = AUX_REGION_MIN_BYTES), true)
        : step.apply(main);
      if (!changed) continue;
      omitted.push(step.label);
      try {
        return { payload: assemblePayload(main, aux, layout, auxMin), omitted };
      } catch (e2) {
        if (!(e2 instanceof TagTooSmallError)) throw e2;
        last = e2;
      }
    }
    throw new Error(
      `${last.message} even in compact form. Use a bigger tag (ICODE SLIX2 or NTAG215/216).`,
    );
  }
}

function assemblePayload(
  main: Map<number | string, CborValue>,
  aux: Map<number | string, CborValue>,
  layout: OpenPrintTagLayout | null | undefined,
  auxMinBytes: number,
): Uint8Array {
  // Main and aux use indefinite-length root maps, like the reference writer;
  // the meta section is definite (it is never updated in place).
  const mainBytes = cborEncode(main, { indefinite: true });
  const auxBytes = cborEncode(aux, { indefinite: true });

  if (mainBytes.length > MAX_SECTION_BYTES) {
    throw new Error(`OpenPrintTag main region too large (${mainBytes.length} B > 512 B)`);
  }
  if (auxBytes.length > MAX_SECTION_BYTES) {
    throw new Error(`OpenPrintTag aux region too large (${auxBytes.length} B > 512 B)`);
  }
  const auxAlloc = Math.max(auxMinBytes, auxBytes.length);

  // The main region follows the meta section directly, so meta only needs
  // aux_region_offset (main_region_offset is implied), as in the reference.
  const encodeMeta = (auxOffset: number) =>
    cborEncode(new Map<number, CborValue>([[META.auxRegionOffset, auxOffset]]));

  let auxOffset: number;
  let total: number;
  if (layout) {
    const block = Math.max(1, layout.blockSize ?? 4);
    total = layout.payloadSize;
    // Align down within the whole tag frame, not just the payload.
    const raw = total - auxAlloc;
    auxOffset = raw - ((layout.payloadStart + raw) % block);
  } else {
    // Compact: meta size depends on the offset it encodes; iterate to a fixpoint.
    auxOffset = 0;
    for (let i = 0; i < 4; i++) {
      const next = encodeMeta(auxOffset).length + mainBytes.length;
      if (next === auxOffset) break;
      auxOffset = next;
    }
    total = auxOffset + auxAlloc;
  }

  const metaBytes = encodeMeta(auxOffset);
  if (metaBytes.length + mainBytes.length > auxOffset || auxOffset < 0) {
    throw new TagTooSmallError(metaBytes.length + mainBytes.length + auxAlloc, total);
  }

  const out = new Uint8Array(total); // zero-filled: padding and spare aux space are zeros
  out.set(metaBytes, 0);
  out.set(mainBytes, metaBytes.length);
  out.set(auxBytes, auxOffset);
  return out;
}

// ---------------------------------------------------------------------------
//  NDEF framing helpers (record + TLV size estimate for capacity checks)
// ---------------------------------------------------------------------------

export const OPEN_PRINT_TAG_MIME = 'application/vnd.openprinttag';

/** NDEF record header size for our MIME record (MB/ME/SR flags, no ID). */
export function ndefRecordHeaderSize(payloadLength: number): number {
  return 1 + 1 + (payloadLength < 256 ? 1 : 4) + OPEN_PRINT_TAG_MIME.length;
}

/**
 * Plan a payload that fills an NDEF area of `capacity` bytes (the largest NDEF
 * message the tag accepts), given the bytes used by other records we keep.
 *
 * `memoryPrefix` is what precedes the NDEF message in tag memory: 4 B
 * capability container + TLV header for NFC-V (Type 5); for NTAG (Type 2) the
 * CC lives in page 3, so only the TLV header precedes the message in user
 * memory. Both are block-aligned to 4 B, which is all the alignment needs.
 */
export function planLayout(opts: {
  capacity: number;
  otherRecordsBefore: number;
  otherRecordsAfter: number;
  ccSize: number;
}): OpenPrintTagLayout {
  const others = opts.otherRecordsBefore + opts.otherRecordsAfter;
  let payloadSize = opts.capacity - others - ndefRecordHeaderSize(0);
  if (payloadSize > 255) {
    payloadSize = opts.capacity - others - ndefRecordHeaderSize(256);
    // Dropping under 256 with the long header: use the short header and
    // leave a few bytes unused rather than mis-sizing the record.
    if (payloadSize < 256) payloadSize = 255;
  }
  const messageSize = others + ndefRecordHeaderSize(payloadSize) + payloadSize;
  const tlvHeader = messageSize <= 0xfe ? 2 : 4;
  const payloadStart =
    opts.ccSize + tlvHeader + opts.otherRecordsBefore + ndefRecordHeaderSize(payloadSize);
  return { payloadSize, payloadStart, blockSize: 4 };
}
