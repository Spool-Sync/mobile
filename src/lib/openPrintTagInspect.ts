/**
 * OpenPrintTag inspector — decodes an `application/vnd.openprinttag` payload
 * byte-by-byte and flags what Prusa firmware would reject.
 *
 * We walk the CBOR ourselves (instead of cbor-x) because the checks depend on
 * the *encoding*, not just the value: e.g. firmware decodes numbers with
 * nanocbor_get_float(), which only takes half/single floats — a float64 makes
 * the printer report the region as corrupt.
 *
 * Firmware references (Prusa-Firmware-Buddy master):
 *   src/module/nfc/openprinttag/openprinttag/opt_reader.cpp  (regions, fields)
 *   src/feature/openprinttag/data_utils.cpp                   (weights/lengths)
 *   lib/nanocbor/src/decoder.c                                (float decoding)
 *
 * Pure module (no React Native imports) so it can run under Node.
 */

export type InspectValue =
  | { kind: 'uint' | 'nint'; value: number }
  | { kind: 'float'; value: number; bits: 16 | 32 | 64 }
  | { kind: 'bytes'; value: Uint8Array }
  | { kind: 'text'; value: string }
  | { kind: 'array'; items: InspectValue[]; indefinite: boolean }
  | { kind: 'map'; entries: [InspectValue, InspectValue][]; indefinite: boolean }
  | { kind: 'simple'; value: boolean | null | undefined | number }
  | { kind: 'tag'; tag: number; item: InspectValue };

class CborError extends Error {}

function readHead(b: Uint8Array, pos: number): { major: number; info: number; arg: number; next: number } {
  if (pos >= b.length) throw new CborError(`unexpected end of data at byte ${pos}`);
  const ib = b[pos];
  const major = ib >> 5;
  const info = ib & 0x1f;
  let next = pos + 1;
  let arg = info;
  const need = (n: number) => {
    if (next + n > b.length) throw new CborError(`truncated item at byte ${pos}`);
  };
  if (info === 24) { need(1); arg = b[next]; next += 1; }
  else if (info === 25) { need(2); arg = (b[next] << 8) | b[next + 1]; next += 2; }
  else if (info === 26) { need(4); arg = ((b[next] << 24) >>> 0) + (b[next + 1] << 16) + (b[next + 2] << 8) + b[next + 3]; next += 4; }
  else if (info === 27) {
    need(8);
    let v = 0;
    for (let i = 0; i < 8; i++) v = v * 256 + b[next + i];
    arg = v;
    next += 8;
  } else if (info >= 28 && info <= 30) throw new CborError(`reserved additional info at byte ${pos}`);
  return { major, info, arg, next };
}

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

/** Decode one CBOR item at `pos`. Returns the value and the offset after it. */
export function decodeItem(b: Uint8Array, pos: number, depth = 0): { v: InspectValue; end: number } {
  if (depth > 16) throw new CborError('nesting too deep');
  const { major, info, arg, next } = readHead(b, pos);
  switch (major) {
    case 0: return { v: { kind: 'uint', value: arg }, end: next };
    case 1: return { v: { kind: 'nint', value: -1 - arg }, end: next };
    case 2:
    case 3: {
      if (info === 31) throw new CborError(`indefinite-length string at byte ${pos} (not supported by firmware)`);
      if (next + arg > b.length) throw new CborError(`string at byte ${pos} runs past the end`);
      const raw = b.slice(next, next + arg);
      return major === 2
        ? { v: { kind: 'bytes', value: raw }, end: next + arg }
        : { v: { kind: 'text', value: new TextDecoder().decode(raw) }, end: next + arg };
    }
    case 4:
    case 5: {
      const indefinite = info === 31;
      let p = indefinite ? pos + 1 : next;
      const count = indefinite ? Infinity : arg;
      const items: InspectValue[] = [];
      const entries: [InspectValue, InspectValue][] = [];
      for (let i = 0; i < count; i++) {
        if (indefinite) {
          if (p >= b.length) throw new CborError(`indefinite container at byte ${pos} has no end marker`);
          if (b[p] === 0xff) { p += 1; break; }
        }
        const k = decodeItem(b, p, depth + 1);
        p = k.end;
        if (major === 4) { items.push(k.v); continue; }
        const val = decodeItem(b, p, depth + 1);
        p = val.end;
        entries.push([k.v, val.v]);
      }
      return major === 4
        ? { v: { kind: 'array', items, indefinite }, end: p }
        : { v: { kind: 'map', entries, indefinite }, end: p };
    }
    case 6: {
      const inner = decodeItem(b, next, depth + 1);
      return { v: { kind: 'tag', tag: arg, item: inner.v }, end: inner.end };
    }
    default: {
      if (info === 25) return { v: { kind: 'float', value: halfToFloat(arg), bits: 16 }, end: next };
      if (info === 26) {
        const dv = new DataView(b.buffer, b.byteOffset + pos + 1, 4);
        return { v: { kind: 'float', value: dv.getFloat32(0), bits: 32 }, end: next };
      }
      if (info === 27) {
        const dv = new DataView(b.buffer, b.byteOffset + pos + 1, 8);
        return { v: { kind: 'float', value: dv.getFloat64(0), bits: 64 }, end: next };
      }
      if (info === 31) throw new CborError(`unexpected break byte at ${pos}`);
      const simple = info === 20 ? false : info === 21 ? true : info === 22 ? null : info === 23 ? undefined : arg;
      return { v: { kind: 'simple', value: simple }, end: next };
    }
  }
}

// ---------------------------------------------------------------------------
//  Field names (data/{meta,main,aux}_fields.yaml)
// ---------------------------------------------------------------------------

type FieldType = 'int' | 'number' | 'string' | 'enum' | 'enum_array' | 'uuid' | 'color' | 'timestamp' | 'color_lab';

interface FieldDef { name: string; type: FieldType; unit?: string }

export const META_FIELDS: Record<number, FieldDef> = {
  0: { name: 'main_region_offset', type: 'int' },
  1: { name: 'main_region_size', type: 'int' },
  2: { name: 'aux_region_offset', type: 'int' },
  3: { name: 'aux_region_size', type: 'int' },
};

export const MAIN_FIELDS: Record<number, FieldDef> = {
  0: { name: 'instance_uuid', type: 'uuid' },
  1: { name: 'package_uuid', type: 'uuid' },
  2: { name: 'material_uuid', type: 'uuid' },
  3: { name: 'brand_uuid', type: 'uuid' },
  4: { name: 'gtin', type: 'int' },
  5: { name: 'brand_specific_instance_id', type: 'string' },
  6: { name: 'brand_specific_package_id', type: 'string' },
  7: { name: 'brand_specific_material_id', type: 'string' },
  8: { name: 'material_class', type: 'enum' },
  9: { name: 'material_type', type: 'enum' },
  10: { name: 'material_name', type: 'string' },
  11: { name: 'brand_name', type: 'string' },
  13: { name: 'write_protection', type: 'enum' },
  14: { name: 'manufactured_date', type: 'timestamp' },
  15: { name: 'expiration_date', type: 'timestamp' },
  16: { name: 'nominal_netto_full_weight', type: 'number', unit: 'g' },
  17: { name: 'actual_netto_full_weight', type: 'number', unit: 'g' },
  18: { name: 'empty_container_weight', type: 'number', unit: 'g' },
  19: { name: 'primary_color', type: 'color' },
  20: { name: 'secondary_color_0', type: 'color' },
  21: { name: 'secondary_color_1', type: 'color' },
  22: { name: 'secondary_color_2', type: 'color' },
  23: { name: 'secondary_color_3', type: 'color' },
  24: { name: 'secondary_color_4', type: 'color' },
  27: { name: 'transmission_distance', type: 'number' },
  28: { name: 'tags', type: 'enum_array' },
  29: { name: 'density', type: 'number', unit: 'g/cm³' },
  30: { name: 'filament_diameter', type: 'number', unit: 'mm' },
  31: { name: 'hardness_shore_a', type: 'int' },
  32: { name: 'hardness_shore_d', type: 'int' },
  33: { name: 'min_nozzle_diameter', type: 'number', unit: 'mm' },
  34: { name: 'min_print_temperature', type: 'int', unit: '°C' },
  35: { name: 'max_print_temperature', type: 'int', unit: '°C' },
  36: { name: 'preheat_temperature', type: 'int', unit: '°C' },
  37: { name: 'min_bed_temperature', type: 'int', unit: '°C' },
  38: { name: 'max_bed_temperature', type: 'int', unit: '°C' },
  39: { name: 'min_chamber_temperature', type: 'int', unit: '°C' },
  40: { name: 'max_chamber_temperature', type: 'int', unit: '°C' },
  41: { name: 'chamber_temperature', type: 'int', unit: '°C' },
  42: { name: 'container_width', type: 'int', unit: 'mm' },
  43: { name: 'container_outer_diameter', type: 'int', unit: 'mm' },
  44: { name: 'container_inner_diameter', type: 'int', unit: 'mm' },
  45: { name: 'container_hole_diameter', type: 'int', unit: 'mm' },
  52: { name: 'material_abbreviation', type: 'string' },
  53: { name: 'nominal_full_length', type: 'number', unit: 'mm' },
  54: { name: 'actual_full_length', type: 'number', unit: 'mm' },
  55: { name: 'country_of_origin', type: 'string' },
  56: { name: 'certifications', type: 'enum_array' },
  57: { name: 'drying_temperature', type: 'int', unit: '°C' },
  58: { name: 'drying_time', type: 'int', unit: 'min' },
  59: { name: 'primary_color_lab', type: 'color_lab' },
  60: { name: 'primary_color_ral', type: 'string' },
};

export const AUX_FIELDS: Record<number, FieldDef> = {
  0: { name: 'consumed_weight', type: 'number', unit: 'g' },
  1: { name: 'workgroup', type: 'string' },
  2: { name: 'general_purpose_range_user', type: 'string' },
  3: { name: 'last_stir_time', type: 'timestamp' },
  4: { name: 'storage_location', type: 'string' },
  5: { name: 'purchase_time', type: 'timestamp' },
  6: { name: 'purchase_price', type: 'number' },
  7: { name: 'purchase_currency', type: 'string' },
};

const MATERIAL_TYPES = [
  'PLA', 'PETG', 'TPU', 'ABS', 'ASA', 'PC', 'PCTG', 'PP', 'PA6', 'PA11',
  'PA12', 'PA66', 'CPE', 'TPE', 'HIPS', 'PHA', 'PET', 'PEI', 'PBT', 'PVB',
  'PVA', 'PEKK', 'PEEK', 'BVOH', 'TPC', 'PPS', 'PPSU', 'PVC', 'PEBA', 'PVDF',
  'PPA', 'PCL', 'PES', 'PMMA', 'POM', 'PPE', 'PS', 'PSU', 'TPI', 'SBS',
  'OBC', 'EVA', 'PA612',
];

// ---------------------------------------------------------------------------
//  Report
// ---------------------------------------------------------------------------

export type Severity = 'error' | 'warning' | 'info';

export interface InspectIssue {
  severity: Severity;
  message: string;
}

export interface InspectField {
  key: number | string;
  name: string;
  display: string;
  /** Encoding note, e.g. "float32", "indefinite map". */
  encoding: string;
}

export interface InspectRegion {
  name: 'meta' | 'main' | 'aux';
  offset: number;
  /** Allocated span (bytes) as the firmware would compute it. */
  size: number;
  /** Bytes actually used by the CBOR map. */
  used: number | null;
  fields: InspectField[];
}

export interface InspectReport {
  payloadSize: number;
  regions: InspectRegion[];
  issues: InspectIssue[];
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function fmtNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

function encodingOf(v: InspectValue): string {
  switch (v.kind) {
    case 'float': return `float${v.bits}`;
    case 'uint': case 'nint': return 'int';
    case 'map': return v.indefinite ? 'indefinite map' : 'map';
    case 'array': return v.indefinite ? 'indefinite array' : 'array';
    default: return v.kind;
  }
}

function displayValue(v: InspectValue, def?: FieldDef, key?: number): string {
  switch (v.kind) {
    case 'uint':
    case 'nint': {
      if (def?.type === 'timestamp') return new Date(v.value * 1000).toISOString().slice(0, 10);
      if (key === 9 && def === MAIN_FIELDS[9]) return `${MATERIAL_TYPES[v.value] ?? '?'} (${v.value})`;
      if (key === 8 && def === MAIN_FIELDS[8]) return v.value === 0 ? 'FFF (0)' : v.value === 1 ? 'SLA (1)' : String(v.value);
      return `${v.value}${def?.unit ? ` ${def.unit}` : ''}`;
    }
    case 'float': return `${fmtNumber(v.value)}${def?.unit ? ` ${def.unit}` : ''}`;
    case 'text': return v.value;
    case 'bytes': {
      if (def?.type === 'color' && (v.value.length === 3 || v.value.length === 4)) return `#${hex(v.value)}`;
      if (def?.type === 'uuid' && v.value.length === 16) {
        const h = hex(v.value);
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
      }
      return `0x${hex(v.value)}`;
    }
    case 'array': return `[${v.items.map((i) => displayValue(i)).join(', ')}]`;
    case 'map': return `{${v.entries.length} entries}`;
    case 'simple': return String(v.value);
    case 'tag': return `tag ${v.tag}: ${displayValue(v.item)}`;
  }
}

/** Find every float64 anywhere inside a value (keys included). */
function hasFloat64(v: InspectValue): boolean {
  switch (v.kind) {
    case 'float': return v.bits === 64;
    case 'array': return v.items.some(hasFloat64);
    case 'map': return v.entries.some(([k, x]) => hasFloat64(k) || hasFloat64(x));
    case 'tag': return hasFloat64(v.item);
    default: return false;
  }
}

function typeMismatch(v: InspectValue, def: FieldDef): string | null {
  const isInt = v.kind === 'uint' || v.kind === 'nint';
  switch (def.type) {
    case 'number': return isInt || v.kind === 'float' ? null : 'a number';
    case 'int': case 'enum': case 'timestamp': return isInt ? null : 'an integer';
    case 'string': return v.kind === 'text' ? null : 'a text string';
    case 'uuid': return v.kind === 'bytes' && v.value.length === 16 ? null : 'a 16-byte byte string';
    case 'color': return v.kind === 'bytes' && (v.value.length === 3 || v.value.length === 4) ? null : 'a 3/4-byte byte string';
    case 'enum_array': case 'color_lab': return v.kind === 'array' ? null : 'an array';
  }
}

/**
 * Inspect a raw OpenPrintTag NDEF record payload.
 * Mirrors the firmware's region deduction (opt_reader.cpp read_metadata).
 */
export function inspectOpenPrintTag(payload: Uint8Array): InspectReport {
  const issues: InspectIssue[] = [];
  const regions: InspectRegion[] = [];
  const err = (message: string) => issues.push({ severity: 'error', message });
  const warn = (message: string) => issues.push({ severity: 'warning', message });
  const info = (message: string) => issues.push({ severity: 'info', message });

  const report: InspectReport = { payloadSize: payload.length, regions, issues };

  // Firmware refuses payloads shorter than its max meta size (8 B).
  if (payload.length < 8) {
    err(`Payload is only ${payload.length} B — firmware needs at least 8 B (tag invalid).`);
    return report;
  }

  // --- meta -----------------------------------------------------------------
  let meta: { v: InspectValue; end: number };
  try {
    meta = decodeItem(payload, 0);
  } catch (e) {
    err(`Meta section is not valid CBOR: ${(e as Error).message} (printer: tag invalid).`);
    return report;
  }
  if (meta.v.kind !== 'map') {
    err('Meta section is not a CBOR map (printer: tag invalid).');
    return report;
  }

  const metaVals: Record<number, number> = {};
  const metaFields: InspectField[] = [];
  for (const [k, v] of meta.v.entries) {
    const key = k.kind === 'uint' ? k.value : null;
    const def = key != null ? META_FIELDS[key] : undefined;
    metaFields.push({
      key: key ?? displayValue(k),
      name: def?.name ?? 'unknown',
      display: displayValue(v, def),
      encoding: encodingOf(v),
    });
    if (key != null && def) {
      if (v.kind !== 'uint' || v.value > 0xffff) err(`meta ${def.name} must be an unsigned 16-bit integer (printer: tag invalid).`);
      else metaVals[key] = v.value;
    }
  }

  // Region deduction exactly as firmware does it.
  const metaSize = meta.end;
  let mainOff = metaVals[0] ?? 0;
  let mainSize = metaVals[1] ?? 0;
  const auxOff = metaVals[2] ?? 0;
  let auxSize = metaVals[3] ?? 0;
  if (mainOff === 0) mainOff = metaSize;
  if (mainSize === 0) {
    mainSize = auxOff !== 0 && auxOff > mainOff ? auxOff - mainOff : payload.length - mainOff;
  }
  if (auxOff !== 0 && auxSize === 0) {
    auxSize = auxOff < mainOff ? mainOff - auxOff : payload.length - auxOff;
  }
  if (auxSize > 0 && auxOff === 0) err('aux_region_size is set but aux_region_offset is not (printer: tag invalid).');

  regions.push({ name: 'meta', offset: 0, size: mainOff === metaSize ? metaSize : mainOff, used: metaSize, fields: metaFields });

  const inPayload = (off: number, size: number) => off >= 0 && size >= 0 && off + size <= payload.length;

  // --- main / aux -------------------------------------------------------------
  const inspectRegion = (
    name: 'main' | 'aux',
    off: number,
    size: number,
    defs: Record<number, FieldDef>,
  ): Map<number, InspectValue> | null => {
    if (!inPayload(off, size)) {
      err(`${name} region (${off}+${size}) lies outside the ${payload.length} B payload (printer: tag invalid).`);
      return null;
    }
    const span = payload.slice(off, off + size);
    let item: { v: InspectValue; end: number };
    try {
      item = decodeItem(span, 0);
    } catch (e) {
      err(`${name} region is not valid CBOR: ${(e as Error).message} (printer: region corrupt).`);
      regions.push({ name, offset: off, size, used: null, fields: [] });
      return null;
    }
    if (item.v.kind !== 'map') {
      err(`${name} region does not start with a CBOR map (printer: region corrupt).`);
      regions.push({ name, offset: off, size, used: null, fields: [] });
      return null;
    }
    if (size > 512) warn(`${name} region is ${size} B; the spec caps sections at 512 B.`);

    const values = new Map<number, InspectValue>();
    const fields: InspectField[] = [];
    for (const [k, v] of item.v.entries) {
      const key = k.kind === 'uint' && k.value <= 0xffff ? k.value : null;
      const def = key != null ? defs[key] : undefined;
      fields.push({
        key: key ?? displayValue(k),
        name: def?.name ?? (key != null && key >= 65300 ? 'vendor' : 'unknown'),
        display: displayValue(v, def, key ?? undefined),
        encoding: encodingOf(v),
      });
      if (key == null) continue;
      values.set(key, v);
      if (def) {
        const want = typeMismatch(v, def);
        if (want) warn(`${name} ${def.name} should be ${want}, found ${encodingOf(v)} (printer: wrong field type).`);
      }
      if (hasFloat64(v)) {
        err(
          `${name} ${def?.name ?? `key ${key}`} is a float64 — Prusa firmware only reads float16/32, ` +
            'so the printer reports this region as corrupt.',
        );
      }
    }
    regions.push({ name, offset: off, size, used: item.end, fields });
    return values;
  };

  const main = inspectRegion('main', mainOff, mainSize, MAIN_FIELDS);
  const aux = auxOff !== 0 ? inspectRegion('aux', auxOff, auxSize, AUX_FIELDS) : null;

  if (auxOff === 0) {
    warn('No aux region — printers cannot record filament usage on this tag.');
  } else if (auxSize < 16) {
    warn(`aux region is ${auxSize} B; the spec requires at least 16 B (32 B recommended).`);
  }

  // --- semantic checks mirroring the firmware usage tracker ------------------
  if (main) {
    const num = (k: number) => {
      const v = main.get(k);
      if (!v) return undefined;
      return v.kind === 'uint' || v.kind === 'nint' || (v.kind === 'float' && v.bits !== 64) ? v.value : undefined;
    };
    if (!main.has(8)) warn('material_class (key 8) is missing — it is required by the spec.');
    const full = num(17) ?? num(16);
    if (full == null) {
      err('No actual/nominal_netto_full_weight (keys 17/16) — printer shows TAG PROBLEM and cannot track usage.');
    } else if (full <= 0) {
      err('Full weight is ≤ 0 — printer ignores it and cannot track usage.');
    } else if (!main.has(17)) {
      info('Only nominal_netto_full_weight (16) present; printer will log "field=17 err=0" but falls back to 16.');
    }
    if (!main.has(53) && !main.has(54)) {
      info('No full length (53/54); printer estimates it from weight, density and diameter.');
    }
    const wp = num(13);
    if (wp != null && wp !== 0) warn(`write_protection = ${wp}; printers will not update this tag.`);
    if (full != null && aux) {
      const consumed = aux.get(0);
      const c = consumed && (consumed.kind === 'uint' || consumed.kind === 'float') ? consumed.value : 0;
      info(`Remaining ≈ ${fmtNumber(Math.max(0, full - c))} g of ${fmtNumber(full)} g.`);
    }
  }

  if (!issues.some((i) => i.severity !== 'info')) {
    issues.unshift({ severity: 'info', message: 'No problems found — Prusa firmware should accept this tag.' });
  }
  return report;
}

export function toHex(bytes: Uint8Array | number[], perLine = 16): string {
  const b = Array.from(bytes);
  const lines: string[] = [];
  for (let i = 0; i < b.length; i += perLine) {
    lines.push(
      i.toString(16).padStart(4, '0') + '  ' + b.slice(i, i + perLine).map((x) => x.toString(16).padStart(2, '0')).join(' '),
    );
  }
  return lines.join('\n');
}
