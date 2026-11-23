/**
 * NFC Forum Type 5 (ISO 15693, e.g. ICODE SLIX2) memory layout helpers.
 *
 * Memory = Capability Container (4 B) + TLVs (NDEF TLV 0x03, terminator 0xFE).
 * We read/write this ourselves instead of going through the OS NDEF stack,
 * because iOS can report a perfectly fine SLIX2 tag as "NDEF not supported".
 * Layout matches the OpenPrintTag reference `utils/nfc_initialize.py` and what
 * Prusa firmware parses (opt_nfcv.cpp read_tag_info: CC4 magic 0xE1, then TLVs
 * up to memory_length_8 * 8).
 *
 * Pure module (no React Native imports) so it can be tested under Node.
 */

export const CC_MAGIC = 0xe1;
const TLV_NULL = 0x00;
const TLV_NDEF = 0x03;
const TLV_TERMINATOR = 0xfe;

export interface CapabilityContainer {
  magic: number;
  /** Major/minor version nibbles, e.g. 0x40 = 1.0. */
  version: number;
  /** Read access condition (0 = always). */
  readAccess: number;
  /** Write access condition (0 = always; anything else = not writable). */
  writeAccess: number;
  /** Data area size in bytes (MLEN * 8). */
  sizeBytes: number;
  /** Feature byte (bit 0 = Read Multiple Blocks supported). */
  features: number;
  raw: Uint8Array;
}

export interface Type5Parse {
  cc: CapabilityContainer | null;
  /** NDEF message bytes from the first NDEF TLV, or null. */
  ndefMessage: Uint8Array | null;
  issues: string[];
}

export function parseCapabilityContainer(mem: Uint8Array): CapabilityContainer | null {
  if (mem.length < 4) return null;
  const raw = mem.slice(0, 4);
  return {
    magic: raw[0],
    version: raw[1] & 0xf0,
    readAccess: (raw[1] >> 2) & 0x03,
    writeAccess: raw[1] & 0x03,
    sizeBytes: raw[2] * 8,
    features: raw[3],
    raw,
  };
}

/** Parse CC + TLVs out of raw tag memory (starting at block 0). */
export function parseType5Memory(mem: Uint8Array): Type5Parse {
  const issues: string[] = [];
  const cc = parseCapabilityContainer(mem);
  if (!cc) return { cc: null, ndefMessage: null, issues: ['Memory shorter than a capability container.'] };
  if (cc.magic !== CC_MAGIC) {
    issues.push(`Capability container magic is 0x${cc.magic.toString(16).padStart(2, '0')}, expected 0xe1 — tag is not NDEF-formatted.`);
    return { cc, ndefMessage: null, issues };
  }
  if (cc.sizeBytes === 0) issues.push('Capability container reports 0 B data area (8-byte CC not supported).');
  if (cc.writeAccess !== 0) issues.push('Capability container marks the tag read-only.');

  const end = Math.min(mem.length, 4 + cc.sizeBytes);
  for (let pos = 4; pos < end; ) {
    const t = mem[pos];
    if (t === TLV_NULL) { pos += 1; continue; }
    if (t === TLV_TERMINATOR) break;
    if (pos + 1 >= end) { issues.push(`TLV at byte ${pos} is truncated.`); break; }
    let len = mem[pos + 1];
    let hdr = 2;
    if (len === 0xff) {
      if (pos + 3 >= end) { issues.push(`TLV at byte ${pos} is truncated.`); break; }
      len = (mem[pos + 2] << 8) | mem[pos + 3];
      hdr = 4;
    }
    if (pos + hdr + len > end) {
      issues.push(`TLV 0x${t.toString(16)} at byte ${pos} (${len} B) runs past the data area.`);
      break;
    }
    if (t === TLV_NDEF) {
      return { cc, ndefMessage: mem.slice(pos + hdr, pos + hdr + len), issues };
    }
    pos += hdr + len;
  }
  issues.push('No NDEF TLV found.');
  return { cc, ndefMessage: null, issues };
}

/**
 * Data-area size to format a tag with. For ICODE SLIX2 (80 blocks × 4 B) we
 * use 304 B exactly like the reference initializer, keeping clear of the
 * chip's special last blocks (counter). Otherwise the whole memory, rounded
 * down to a multiple of 8 (the CC encodes size / 8).
 */
export function type5DataSize(blockCount: number, blockSize: number): number {
  if (blockCount === 80 && blockSize === 4) return 304;
  return Math.min(255 * 8, Math.floor((blockCount * blockSize) / 8) * 8);
}

/** Largest NDEF message that fits a data area of `sizeBytes` (CC + TLV + FE). */
export function type5Capacity(sizeBytes: number): number {
  const short = sizeBytes - 4 - 2 - 1;
  return short <= 0xfe ? short : sizeBytes - 4 - 4 - 1;
}

/**
 * Full tag image: CC + NDEF TLV + message + terminator, zero padded to
 * `sizeBytes`. Reuses `existingCc` (keeps its feature byte) when it is a valid
 * read/write CC of the same size; otherwise writes a fresh v1.0 CC with
 * MBREAD set (SLIX2 supports Read Multiple Blocks).
 */
export function buildType5Image(
  message: Uint8Array | number[],
  sizeBytes: number,
  existingCc?: CapabilityContainer | null,
): Uint8Array {
  const msg = Uint8Array.from(message);
  if (sizeBytes % 8 !== 0 || sizeBytes / 8 > 255) throw new Error(`Unencodable Type 5 size ${sizeBytes}`);
  const tlv = msg.length <= 0xfe ? [TLV_NDEF, msg.length] : [TLV_NDEF, 0xff, msg.length >> 8, msg.length & 0xff];
  const total = 4 + tlv.length + msg.length + 1;
  if (total > sizeBytes) throw new Error(`NDEF message (${msg.length} B) does not fit the tag (${sizeBytes} B)`);

  const cc =
    existingCc && existingCc.magic === CC_MAGIC && existingCc.writeAccess === 0 && existingCc.sizeBytes === sizeBytes
      ? existingCc.raw
      : Uint8Array.from([CC_MAGIC, 0x40, sizeBytes / 8, 0x01]);

  const img = new Uint8Array(sizeBytes);
  img.set(cc, 0);
  img.set(tlv, 4);
  img.set(msg, 4 + tlv.length);
  img[4 + tlv.length + msg.length] = TLV_TERMINATOR;
  return img;
}

/** Indices of `blockSize` blocks that differ between `before` and `after`. */
export function changedBlocks(before: Uint8Array, after: Uint8Array, blockSize: number): number[] {
  const out: number[] = [];
  for (let b = 0; b * blockSize < after.length; b++) {
    const s = b * blockSize;
    for (let i = s; i < s + blockSize && i < after.length; i++) {
      if (before[i] !== after[i]) {
        out.push(b);
        break;
      }
    }
  }
  return out;
}
