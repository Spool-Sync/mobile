// Reusable NFC-scan flow: tap -> scanTag() -> lookup by UID ->
//   200 => navigate to /spool/<id>
//   404 => byte-order retry once, then /ingest with prefill
//
// Extracted so any screen (e.g. the Spools search bar) can trigger a scan
// without a dedicated screen. Live NFC requires a dev/EAS build (not Expo Go).
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useSpoolByNfc } from '@/api/hooks';
import {
  isNfcEnabled,
  isNfcSupported,
  reverseUid,
  scanTag,
  type OpenPrintTagData,
} from '@/lib/nfc';
import { classifyScanError, type FriendlyScanError } from '@/components/scan/scanErrors';

export interface SpoolScan {
  /** Begin an NFC scan; resolves once the tag is read (navigation follows). */
  scan: () => Promise<void>;
  /** True while scanning or while the resulting lookup is in flight. */
  busy: boolean;
  /** A user-friendly scan/capability error, if the last scan failed. */
  error: FriendlyScanError | null;
  clearError: () => void;
}

export function useSpoolScan(): SpoolScan {
  const router = useRouter();

  const [scanning, setScanning] = useState(false);
  const [uid, setUid] = useState<string | undefined>(undefined);
  const [lookupUid, setLookupUid] = useState<string | undefined>(undefined);
  const [lastTag, setLastTag] = useState<OpenPrintTagData | null>(null);
  const [error, setError] = useState<FriendlyScanError | null>(null);

  const navigatedFor = useRef<string | undefined>(undefined);
  const triedReversed = useRef(false);

  const { data: spool, error: lookupError, isFetching } = useSpoolByNfc(lookupUid);

  // React to lookup outcome: found -> detail, 404 -> reversed retry then ingest.
  useEffect(() => {
    if (!uid || navigatedFor.current === uid) return;

    if (spool) {
      navigatedFor.current = uid;
      router.push(`/spool/${spool.spoolId}`);
      return;
    }
    if (lookupError?.status === 404) {
      // ISO15693/NfcV stacks may report the UID LSB-first, so a correctly-linked
      // tag 404s. Retry once with the reversed UID before routing to ingest.
      const reversed = reverseUid(uid);
      if (!triedReversed.current && reversed !== uid) {
        triedReversed.current = true;
        setLookupUid(reversed);
        return;
      }
      navigatedFor.current = uid;
      router.push({
        pathname: '/ingest',
        params: { nfcTagId: uid, prefill: JSON.stringify(lastTag ?? null) },
      });
    }
  }, [uid, spool, lookupError, lastTag, router]);

  const beginLookup = useCallback((nextUid: string, tag: OpenPrintTagData | null) => {
    navigatedFor.current = undefined;
    triedReversed.current = false;
    setLastTag(tag);
    setUid(nextUid);
    setLookupUid(nextUid);
  }, []);

  const scan = useCallback(async () => {
    setError(null);
    setScanning(true);
    try {
      const supported = await isNfcSupported();
      if (!supported) {
        setError(classifyScanError(null, { supported: false }));
        return;
      }
      const enabled = await isNfcEnabled();
      if (!enabled) {
        setError(classifyScanError(null, { enabled: false }));
        return;
      }
      const result = await scanTag();
      beginLookup(result.uid, result.openPrintTag ?? null);
    } catch (err) {
      setError(classifyScanError(err));
    } finally {
      setScanning(false);
    }
  }, [beginLookup]);

  const clearError = useCallback(() => setError(null), []);

  const busy =
    scanning || (isFetching && !!uid && !spool && lookupError?.status !== 404);

  return { scan, busy, error, clearError };
}
