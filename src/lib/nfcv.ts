/**
 * Raw ISO 15693 (NFC-V) block access for an already-connected tag session.
 *
 * iOS:     NfcTech.Iso15693IOS  -> iso15693HandlerIOS (CoreNFC NFCISO15693Tag)
 * Android: NfcTech.NfcV         -> nfcVHandler.transceive (raw ISO 15693 frames)
 *
 * Used to read and format/write Type 5 tags ourselves (see ./type5.ts)
 * instead of trusting the OS NDEF stack.
 */
import { Platform } from 'react-native';
import NfcManager from 'react-native-nfc-manager';

// ISO 15693 request flags: high data rate + addressed (UID in the frame).
const FLAGS_ADDRESSED = 0x22;
const CMD_READ_SINGLE = 0x20;
const CMD_WRITE_SINGLE = 0x21;
const CMD_READ_MULTIPLE = 0x23;
const CMD_GET_SYSTEM_INFO = 0x2b;

export interface NfcVInfo {
  blockSize: number;
  blockCount: number;
  icReference: number | null;
}

export class NfcV {
  /**
   * @param uidLsbFirst Android only: the tag id bytes exactly as Android
   *   reports them (NfcV ids are least-significant byte first, which is the
   *   order addressed frames need).
   */
  constructor(private readonly uidLsbFirst: number[]) {}

  private async transceive(cmd: number, params: number[] = []): Promise<number[]> {
    const resp = await NfcManager.nfcVHandler.transceive([FLAGS_ADDRESSED, cmd, ...this.uidLsbFirst, ...params]);
    if (!resp || resp.length === 0) throw new Error(`NFC-V command 0x${cmd.toString(16)}: empty response`);
    if (resp[0] & 0x01) {
      throw new Error(`NFC-V command 0x${cmd.toString(16)} failed: error 0x${(resp[1] ?? 0).toString(16)}`);
    }
    return resp.slice(1);
  }

  async getInfo(): Promise<NfcVInfo> {
    if (Platform.OS === 'ios') {
      const i = await NfcManager.iso15693HandlerIOS.getSystemInfo(FLAGS_ADDRESSED);
      return { blockSize: i.blockSize, blockCount: i.blockCount, icReference: i.icReference ?? null };
    }
    const r = await this.transceive(CMD_GET_SYSTEM_INFO);
    // r: info_flags, uid[8], [dsfid], [afi], [nblocks-1, bsize-1], [ic]
    const infoFlags = r[0];
    let i = 9;
    if (infoFlags & 0x01) i++; // DSFID
    if (infoFlags & 0x02) i++; // AFI
    let blockCount = 0;
    let blockSize = 4;
    if (infoFlags & 0x04) {
      blockCount = r[i] + 1;
      blockSize = (r[i + 1] & 0x1f) + 1;
      i += 2;
    }
    const icReference = infoFlags & 0x08 ? r[i] : null;
    if (!blockCount) throw new Error('Tag did not report its memory size');
    return { blockSize, blockCount, icReference };
  }

  async readBlock(block: number): Promise<number[]> {
    if (Platform.OS === 'ios') {
      return NfcManager.iso15693HandlerIOS.readSingleBlock({ flags: FLAGS_ADDRESSED, blockNumber: block });
    }
    return this.transceive(CMD_READ_SINGLE, [block]);
  }

  /** Read `count` blocks from `first`, using multi-block reads when possible. */
  async readBlocks(first: number, count: number, blockSize: number): Promise<Uint8Array> {
    const out = new Uint8Array(count * blockSize);
    const CHUNK = 16;
    for (let b = 0; b < count; b += CHUNK) {
      const n = Math.min(CHUNK, count - b);
      let chunk: number[] | null = null;
      try {
        if (Platform.OS === 'ios') {
          const blocks = await NfcManager.iso15693HandlerIOS.readMultipleBlocks({
            flags: FLAGS_ADDRESSED,
            blockNumber: first + b,
            blockCount: n,
          });
          chunk = blocks.flat();
        } else {
          chunk = await this.transceive(CMD_READ_MULTIPLE, [first + b, n - 1]);
        }
        if (chunk.length < n * blockSize) chunk = null;
      } catch {
        chunk = null;
      }
      if (!chunk) {
        // Fallback: one block at a time.
        chunk = [];
        for (let k = 0; k < n; k++) chunk.push(...(await this.readBlock(first + b + k)));
      }
      out.set(chunk.slice(0, n * blockSize), b * blockSize);
    }
    return out;
  }

  async writeBlock(block: number, data: number[]): Promise<void> {
    if (Platform.OS === 'ios') {
      await NfcManager.iso15693HandlerIOS.writeSingleBlock({
        flags: FLAGS_ADDRESSED,
        blockNumber: block,
        dataBlock: data,
      });
      return;
    }
    await this.transceive(CMD_WRITE_SINGLE, [block, ...data]);
  }
}
