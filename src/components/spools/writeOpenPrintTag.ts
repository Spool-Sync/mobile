import { useCallback, useState } from 'react';

import { useLinkNfc } from '@/api/hooks';
import { apiClient, type ApiError } from '@/lib/apiClient';
import {
  describeNfcError,
  isNfcEnabled,
  isNfcSupported,
  scanTag,
  writeOpenPrintTag,
  type OpenPrintTagWriteData,
} from '@/lib/nfc';
import type { Spool } from '@/types';

/**
 * Map a SpoolSync spool onto OpenPrintTag fields.
 *
 * SpoolSync weights are gross (filament + empty spool). OpenPrintTag weights
 * are netto (filament only) with the container weight stored separately, and
 * usage lives in the aux region as consumed_weight.
 */
export function spoolToOpenPrintTag(spool: Spool): OpenPrintTagWriteData {
  const ft = spool.filamentType;
  const core = spool.coreWeight_g ?? ft?.spoolWeight_g ?? 0;
  const netto = Math.max(0, spool.initialWeight_g - core);
  const consumed = Math.max(0, spool.initialWeight_g - spool.currentWeight_g);
  return {
    materialType: ft?.material ?? null,
    materialName: ft?.name ?? null,
    brand: ft?.brand ?? null,
    nettoFullWeight_g: netto > 0 ? netto : null,
    emptyContainerWeight_g: core > 0 ? core : null,
    colorHex: ft?.colorHex ?? null,
    density: ft?.density_g_cm3 ?? null,
    diameter_mm: ft?.diameter_mm ?? null,
    nozzleMin: ft?.nozzleTempMin ?? null,
    nozzleMax: ft?.nozzleTempMax ?? null,
    bedMin: ft?.bedTempMin ?? null,
    bedMax: ft?.bedTempMax ?? null,
    consumed_g: Math.min(consumed, netto || consumed),
  };
}

class TagOwnedElsewhereError extends Error {}

/** Throw if `uid` is already linked to a spool other than `spoolId`. */
export async function assertTagFree(uid: string, spoolId: string): Promise<void> {
  try {
    const { data } = await apiClient.get<Spool>(`/spools/by-nfc/${uid}`);
    if (data?.spoolId && data.spoolId !== spoolId) {
      throw new TagOwnedElsewhereError('This tag is linked to another spool. Unlink it there first.');
    }
  } catch (e) {
    if (e instanceof TagOwnedElsewhereError) throw e;
    if ((e as ApiError)?.status !== 404) throw e;
  }
}

function errorMessage(err: unknown): string {
  return describeNfcError(err);
}

/**
 * Write a spool's data to a physical tag in OpenPrintTag format, then make
 * sure the tag's UID is linked to the spool in SpoolSync.
 *
 * Refuses to write a tag already linked to a *different* spool.
 */
export function useWriteOpenPrintTag() {
  const linkNfc = useLinkNfc();
  const [writing, setWriting] = useState(false);

  const write = useCallback(
    async (spool: Spool): Promise<{ ok: boolean; message: string }> => {
      if (!(await isNfcSupported())) {
        return { ok: false, message: 'This device does not support NFC.' };
      }
      if (!(await isNfcEnabled())) {
        return { ok: false, message: 'NFC is turned off. Enable it in settings and try again.' };
      }

      setWriting(true);
      try {
        const result = await writeOpenPrintTag(spoolToOpenPrintTag(spool), {
          beforeWrite: async (uid) => {
            if (uid !== spool.nfcTagId?.toLowerCase()) await assertTagFree(uid, spool.spoolId);
          },
        });

        const note = result.omitted.length
          ? ` Small tag — left out: ${result.omitted.map((o) => o.split(' (')[0]).join(', ')}.`
          : '';
        // Link (or re-link the same tag) so the spool records it as OpenPrintTag.
        const relinked = result.uid !== spool.nfcTagId?.toLowerCase();
        await linkNfc.mutateAsync({
          spoolId: spool.spoolId,
          body: { nfcTagId: result.uid, nfcTagFormat: 'OPENPRINTTAG' },
        });
        if (relinked) return { ok: true, message: `Tag written and linked (${result.uid}).${note}` };
        return { ok: true, message: `OpenPrintTag written.${note}` };
      } catch (err) {
        const raw = errorMessage(err);
        if (/cancel/i.test(raw)) return { ok: false, message: 'Write cancelled.' };
        return { ok: false, message: raw || 'Writing the tag failed. Hold the phone still and retry.' };
      } finally {
        setWriting(false);
      }
    },
    [linkNfc],
  );

  return { write, writing };
}

/**
 * Link a tag to a spool by tapping it (instead of typing the UID).
 * Returns `manual: true` when the device has no usable NFC, so the caller
 * can fall back to manual UID entry.
 */
export function useLinkTagByScan() {
  const linkNfc = useLinkNfc();
  const [scanning, setScanning] = useState(false);

  const link = useCallback(
    async (spool: Spool): Promise<{ ok: boolean; message: string; manual?: boolean }> => {
      if (!(await isNfcSupported())) {
        return { ok: false, manual: true, message: 'NFC not available — enter the UID manually.' };
      }
      if (!(await isNfcEnabled())) {
        return { ok: false, message: 'NFC is turned off. Enable it in settings and try again.' };
      }
      setScanning(true);
      try {
        const { uid, openPrintTag } = await scanTag();
        const nfcTagFormat = openPrintTag ? 'OPENPRINTTAG' : 'NFC';
        if (uid === spool.nfcTagId?.toLowerCase()) {
          // Same tag: just record what it carries if that is new to us.
          if (spool.nfcTagFormat !== nfcTagFormat) {
            await linkNfc.mutateAsync({ spoolId: spool.spoolId, body: { nfcTagId: uid, nfcTagFormat } });
          }
          return { ok: true, message: 'This tag is already linked to this spool.' };
        }
        await assertTagFree(uid, spool.spoolId);
        await linkNfc.mutateAsync({ spoolId: spool.spoolId, body: { nfcTagId: uid, nfcTagFormat } });
        return { ok: true, message: `NFC tag linked (${uid}).` };
      } catch (err) {
        const raw = errorMessage(err);
        if (/cancel/i.test(raw)) return { ok: false, message: 'Scan cancelled.' };
        return { ok: false, message: raw || 'Linking the tag failed. Try again.' };
      } finally {
        setScanning(false);
      }
    },
    [linkNfc],
  );

  return { link, scanning };
}
