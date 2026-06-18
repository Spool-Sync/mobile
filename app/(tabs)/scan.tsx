// SpoolSync — NFC scan screen.
//
// Flow:  tap scan -> scanTag() (lib/nfc) -> useSpoolByNfc(uid) ->
//          200  => router.push('/spool/<id>')
//          404  => router.push('/ingest', { nfcTagId, prefill })
//
// >>> IMPORTANT: real NFC requires a CUSTOM DEV CLIENT, not Expo Go. <<<
// react-native-nfc-manager ships native code (iOS CoreNFC), so this screen
// only reads tags in an EAS/dev build with the NFC entitlement. In Expo Go (or
// a simulator) scanTag() throws — use the manual-UID fallback below to exercise
// the lookup/ingest flow. See mobile/ARCHITECTURE.md.

import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  Banner,
  Divider,
  HelperText,
  Snackbar,
  Text,
  useTheme,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSpoolByNfc } from '@/api/hooks';
import {
  cancelScan,
  isNfcEnabled,
  isNfcSupported,
  reverseUid,
  scanTag,
  type OpenPrintTagData,
} from '@/lib/nfc';
import { ScanButton } from '@/components/scan/ScanButton';
import { ManualUidEntry } from '@/components/scan/ManualUidEntry';
import { RecentScan, type RecentScanInfo } from '@/components/scan/RecentScan';
import { classifyScanError, type FriendlyScanError } from '@/components/scan/scanErrors';

export default function ScanScreen(): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();

  const [scanning, setScanning] = useState(false);
  // `uid` is the original (forward) UID as scanned; it drives the recent card and
  // the eventual ingest route. `lookupUid` is what we actually query — it may be
  // swapped to the reversed-byte UID once on a 404 (ISO15693/NfcV byte-order).
  const [uid, setUid] = useState<string | undefined>(undefined);
  const [lookupUid, setLookupUid] = useState<string | undefined>(undefined);
  const [lastTag, setLastTag] = useState<OpenPrintTagData | null>(null);
  const [scanError, setScanError] = useState<FriendlyScanError | null>(null);
  const [nfcAvailable, setNfcAvailable] = useState<boolean | null>(null);

  // Guard so we only navigate once per lookup result.
  const navigatedFor = useRef<string | undefined>(undefined);
  // Whether we've already tried the reversed-byte UID for the current scan.
  const triedReversed = useRef(false);

  const { data: spool, error: lookupError, isFetching } = useSpoolByNfc(lookupUid);

  // Probe NFC capability once on mount so we can show the right messaging.
  useEffect(() => {
    let alive = true;
    (async () => {
      const supported = await isNfcSupported();
      const enabled = supported ? await isNfcEnabled() : false;
      if (alive) setNfcAvailable(supported && enabled);
    })();
    return () => {
      alive = false;
      // Cancel any in-flight session if the user leaves the screen.
      void cancelScan();
    };
  }, []);

  // React to lookup outcome: found -> detail, 404 -> reversed retry then ingest.
  useEffect(() => {
    if (!uid || navigatedFor.current === uid) return;

    if (spool) {
      navigatedFor.current = uid;
      router.push(`/spool/${spool.spoolId}`);
      return;
    }
    if (lookupError?.status === 404) {
      // Defensive byte-order fallback: ISO15693/NfcV stacks may report the UID
      // LSB-first, so a correctly-linked tag 404s. Retry once with the reversed
      // UID before concluding "not found". Only route to ingest with the
      // ORIGINAL (forward) uid after BOTH orderings miss.
      const reversed = reverseUid(uid);
      if (!triedReversed.current && reversed !== uid) {
        triedReversed.current = true;
        setLookupUid(reversed);
        return;
      }
      navigatedFor.current = uid;
      router.push({
        pathname: '/ingest',
        params: {
          nfcTagId: uid,
          prefill: JSON.stringify(lastTag ?? null),
        },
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

  // H2: reset scan state whenever the screen regains focus, so a user who
  // backed out of ingest/detail gets a clean slate and can re-scan cleanly.
  useFocusEffect(
    useCallback(() => {
      return () => {
        navigatedFor.current = undefined;
        triedReversed.current = false;
        setUid(undefined);
        setLookupUid(undefined);
        setLastTag(null);
        setScanError(null);
      };
    }, []),
  );

  const handleScan = useCallback(async () => {
    setScanError(null);
    setScanning(true);
    try {
      const supported = await isNfcSupported();
      if (!supported) {
        setScanError(classifyScanError(null, { supported: false }));
        return;
      }
      const enabled = await isNfcEnabled();
      if (!enabled) {
        setScanError(classifyScanError(null, { enabled: false }));
        return;
      }
      const result = await scanTag();
      beginLookup(result.uid, result.openPrintTag ?? null);
    } catch (err) {
      setScanError(classifyScanError(err));
    } finally {
      setScanning(false);
    }
  }, [beginLookup]);

  // A non-404 lookup failure (network, 5xx) — surface it distinctly from a scan
  // failure. 404 is an expected "not linked" and is handled via navigation.
  const lookupFailed =
    lookupError && lookupError.status !== 404 ? lookupError : null;

  const recent: RecentScanInfo | null = uid
    ? {
        uid,
        openPrintTag: lastTag,
        outcome: spool
          ? 'found'
          : lookupError?.status === 404
            ? 'not-found'
            : 'looking-up',
      }
    : null;

  return (
    <SafeAreaView style={styles.safe}>
      {nfcAvailable === false ? (
        <Banner visible icon="nfc-variant-off" actions={[]}>
          NFC is unavailable on this device or disabled. You can still test the flow
          with manual UID entry below.
        </Banner>
      ) : null}

      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="headlineSmall" style={styles.title}>
          Scan a spool
        </Text>
        <Text variant="bodyMedium" style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}>
          Hold your iPhone near the spool's NFC tag.
        </Text>

        <View style={styles.scanArea}>
          <ScanButton
            onPress={handleScan}
            scanning={scanning || (isFetching && !!uid && !spool && lookupError?.status !== 404)}
          />
        </View>

        <HelperText type="info" visible style={styles.note}>
          Note: live NFC requires a custom dev/EAS build — not Expo Go. Use manual
          entry to test the lookup and ingest flow.
        </HelperText>

        {recent ? (
          <View style={styles.recent}>
            <RecentScan scan={recent} />
          </View>
        ) : null}

        {lookupFailed ? (
          <HelperText type="error" visible>
            Lookup failed: {lookupFailed.message}
          </HelperText>
        ) : null}

        <Divider style={styles.divider} />

        <ManualUidEntry onSubmit={(value) => beginLookup(value, null)} disabled={scanning} />
      </ScrollView>

      <Snackbar
        visible={!!scanError}
        onDismiss={() => setScanError(null)}
        duration={5000}
        action={{ label: 'Dismiss', onPress: () => setScanError(null) }}
      >
        {scanError ? `${scanError.title}: ${scanError.message}` : ''}
      </Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 20, gap: 8, alignItems: 'stretch' },
  title: { textAlign: 'center', marginTop: 8 },
  subtitle: { textAlign: 'center', marginBottom: 8 },
  scanArea: { alignItems: 'center', justifyContent: 'center', marginVertical: 24 },
  note: { textAlign: 'center' },
  recent: { marginVertical: 8 },
  divider: { marginVertical: 16 },
});
