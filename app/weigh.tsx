// SpoolSync — Weigh flow.
//
// Mirrors the web WeighView: a two-step flow on a single scrollable screen.
//   Step 1 (Identify Spool): scan an NFC tag or search/pick a spool. A scanned
//     tag that isn't linked surfaces a "link this tag to a spool" affordance.
//   Step 2 (Weight): pick a weight source (ESP32 device / Bluetooth scale /
//     Manual) and enter / override the gross weight, then "Update Weight".
//
// The Bluetooth source reads a SpoolSync scale live over BLE (as the web's Web
// Bluetooth source does), with the holder's calibration; it works with no
// server, so it is the scale source of standalone mode. The ESP32 (server)
// feed is web-only. The manual gross weight overrides either live source.

import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Banner,
  Button,
  Card,
  Chip,
  Divider,
  HelperText,
  Icon,
  IconButton,
  SegmentedButtons,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useEsp32Devices, useLinkNfc, useSpoolByNfc, useSpoolHolders, useUpdateWeight } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { useBleScale } from '@/lib/bleScale';
import type { ApiError } from '@/lib/apiClient';
import {
  cancelScan,
  isNfcEnabled,
  isNfcSupported,
  reverseUid,
  scanTag,
} from '@/lib/nfc';
import { useAppTheme } from '@/theme';
import type { Spool } from '@/types';
import { ExistingSpoolPicker } from '@/components/scan/ExistingSpoolPicker';
import { formatGrams, safeColorHex } from '@/components/spools/spoolHelpers';

type ScaleSource = 'esp32' | 'ble' | 'manual';

const DEFAULT_SPOOL_WEIGHT_G = 200;

/** Empty-spool (core) weight to subtract from a gross reading. */
function coreWeight(spool: Spool): number {
  return spool.coreWeight_g ?? spool.filamentType?.spoolWeight_g ?? DEFAULT_SPOOL_WEIGHT_G;
}

/** Net filament weight (grams) for a given gross reading; never negative. */
function netFilament(spool: Spool, gross: number): number {
  return Math.max(0, Math.round(gross - coreWeight(spool)));
}

/** Remaining-percentage status color for a gross reading. */
function weightStatus(
  spool: Spool,
  gross: number,
): 'success' | 'warning' | 'error' {
  const core = coreWeight(spool);
  const init = Math.max(0, spool.initialWeight_g - core);
  const pct = init > 0 ? ((gross - core) / init) * 100 : 100;
  return pct > 50 ? 'success' : pct > 20 ? 'warning' : 'error';
}

function linkErrorMessage(err: ApiError): string {
  if (err.status === 409) return 'This tag is already linked to another spool.';
  if (err.status === 403) return 'You do not have permission to modify this spool.';
  if (err.status === 404) return 'That spool no longer exists.';
  return err.message || 'Could not link the tag. Please try again.';
}

export default function WeighScreen(): React.ReactElement {
  const theme = useAppTheme();

  // ── Spool identification ───────────────────────────────────────────────
  const [spool, setSpool] = useState<Spool | null>(null);
  const [unknownTag, setUnknownTag] = useState<string | null>(null);
  const [linkTarget, setLinkTarget] = useState<Spool | null>(null);

  // ── NFC scan ───────────────────────────────────────────────────────────
  const [nfcSupported, setNfcSupported] = useState<boolean | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lookupUid, setLookupUid] = useState<string | undefined>(undefined);
  const scannedUid = useRef<string | undefined>(undefined);
  const triedReversed = useRef(false);
  const handledUid = useRef<string | undefined>(undefined);

  // ── Weight ─────────────────────────────────────────────────────────────
  const [scaleSource, setScaleSource] = useState<ScaleSource>('manual');
  const [selectedHolderId, setSelectedHolderId] = useState<string | undefined>(undefined);
  const [manualWeight, setManualWeight] = useState('');

  // ── Banners ────────────────────────────────────────────────────────────
  const [scanError, setScanError] = useState<string | null>(null);
  const [result, setResult] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const { data: nfcSpool, error: nfcError, isFetching: nfcLooking } = useSpoolByNfc(lookupUid);
  const esp32 = useEsp32Devices();
  const linkNfc = useLinkNfc();
  const updateWeight = useUpdateWeight();
  const standalone = useAuth().mode === 'standalone';

  // ── Bluetooth scale ───────────────────────────────────────────────────
  const holders = useSpoolHolders();
  const bleHolders = useMemo(
    () => (holders.data ?? []).filter((h) => h.hasLoadCell && h.esp32Device?.uniqueDeviceId),
    [holders.data],
  );
  const [bleHolderId, setBleHolderId] = useState<string | undefined>(undefined);
  const bleHolder = bleHolders.find((h) => h.spoolHolderId === bleHolderId) ?? bleHolders[0];
  const ble = useBleScale(
    scaleSource === 'ble' ? bleHolder?.esp32Device?.uniqueDeviceId : undefined,
    bleHolder?.channel ?? 0,
  );
  const bleCalibrated = !!bleHolder?.loadCellScale;
  const bleGross =
    ble.status === 'connected' && ble.reading && bleHolder && bleCalibrated
      ? (ble.reading.raw - (bleHolder.loadCellOffset ?? 0)) / bleHolder.loadCellScale!
      : null;
  // Standalone mode weighs over Bluetooth when a scale has been added.
  useEffect(() => {
    if (standalone && bleHolders.length > 0) {
      setScaleSource((cur) => (cur === 'manual' && manualWeight === '' ? 'ble' : cur));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standalone, bleHolders.length]);

  // Detect NFC capability once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ok = (await isNfcSupported()) && (await isNfcEnabled());
      if (!cancelled) setNfcSupported(ok);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // ESP32 channels flattened from devices.
  const esp32Channels = useMemo(() => {
    const items: { value: string; label: string }[] = [];
    for (const device of esp32.data ?? []) {
      for (const holder of device.spoolHolders ?? []) {
        items.push({
          value: holder.spoolHolderId,
          label: `${device.name} — ${holder.name}`,
        });
      }
    }
    return items;
  }, [esp32.data]);

  // Default the source to ESP32 once channels appear (only while still manual).
  useEffect(() => {
    if (esp32Channels.length > 0) {
      setSelectedHolderId((cur) => cur ?? esp32Channels[0].value);
      setScaleSource((cur) => (cur === 'manual' && manualWeight === '' ? 'esp32' : cur));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esp32Channels.length]);

  // React to an NFC lookup outcome: found -> select; 404 -> reversed retry then
  // mark the tag unknown so the user can link it.
  useEffect(() => {
    const uid = scannedUid.current;
    if (!uid || handledUid.current === uid) return;

    if (nfcSpool) {
      handledUid.current = uid;
      setSpool(nfcSpool);
      setUnknownTag(null);
      setManualWeight('');
      return;
    }
    if (nfcError?.status === 404) {
      const reversed = reverseUid(uid);
      if (!triedReversed.current && reversed !== uid) {
        triedReversed.current = true;
        setLookupUid(reversed);
        return;
      }
      handledUid.current = uid;
      setUnknownTag(uid);
      setSpool(null);
    }
  }, [nfcSpool, nfcError]);

  const startScan = useCallback(async () => {
    setScanError(null);
    setResult(null);
    setScanning(true);
    try {
      const supported = await isNfcSupported();
      const enabled = supported && (await isNfcEnabled());
      setNfcSupported(enabled);
      if (!enabled) {
        setScanError('NFC is not available or not enabled on this device.');
        return;
      }
      const { uid } = await scanTag();
      scannedUid.current = uid;
      handledUid.current = undefined;
      triedReversed.current = false;
      setUnknownTag(null);
      setLookupUid(uid);
    } catch (err) {
      const message = (err as Error)?.message ?? 'NFC read failed.';
      if (!/cancell?ed/i.test(message)) setScanError(`NFC read failed: ${message}`);
    } finally {
      setScanning(false);
    }
  }, []);

  const clearSpool = useCallback(() => {
    setSpool(null);
    setUnknownTag(null);
    setLinkTarget(null);
    setManualWeight('');
    scannedUid.current = undefined;
    handledUid.current = undefined;
    setLookupUid(undefined);
  }, []);

  const handleLink = useCallback(async () => {
    if (!unknownTag || !linkTarget) return;
    setResult(null);
    try {
      const linked = await linkNfc.mutateAsync({
        spoolId: linkTarget.spoolId,
        body: { nfcTagId: unknownTag },
      });
      setSpool(linked);
      setUnknownTag(null);
      setLinkTarget(null);
    } catch (err) {
      setResult({ type: 'error', message: linkErrorMessage(err as ApiError) });
    }
  }, [unknownTag, linkTarget, linkNfc]);

  // Effective gross weight: manual entry wins; otherwise the live source value
  // (live feeds are web-only, so on mobile this resolves to the manual entry).
  const effectiveWeight = useMemo<number | null>(() => {
    const manual = manualWeight.trim();
    if (manual !== '') {
      const n = Number(manual);
      return Number.isFinite(n) ? n : null;
    }
    if (scaleSource === 'ble' && bleGross != null) return Math.round(bleGross);
    return null;
  }, [manualWeight, scaleSource, bleGross]);

  const handleUpdate = useCallback(async () => {
    if (!spool || effectiveWeight == null) return;
    setResult(null);
    try {
      const updated = await updateWeight.mutateAsync({
        spoolId: spool.spoolId,
        body: { weight_g: effectiveWeight },
      });
      setSpool(updated);
      setManualWeight('');
      setResult({ type: 'success', message: `Weight updated to ${Math.round(effectiveWeight)}g.` });
    } catch {
      setResult({ type: 'error', message: 'Failed to update weight. Please try again.' });
    }
  }, [spool, effectiveWeight, updateWeight]);

  // Cleanup: cancel any in-flight NFC session when the screen loses focus.
  useFocusEffect(
    useCallback(() => {
      return () => {
        cancelScan().catch(() => undefined);
      };
    }, []),
  );

  const stepOneColor = spool
    ? theme.colors.success
    : unknownTag
      ? theme.colors.warning
      : theme.colors.primary;

  const manualLabel = scaleSource === 'manual' ? 'Gross weight (g)' : 'Override weight (g)';
  const manualHint =
    scaleSource === 'manual'
      ? 'Total weight including spool.'
      : scaleSource === 'ble'
        ? 'Leave empty to use the scale reading, or type a weight to override it.'
        : 'Live ESP32 readings need the web app — enter the gross weight here.';

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* ── Step 1: Identify spool ─────────────────────────────────────── */}
        <Card mode="elevated" style={styles.card}>
          <Card.Content>
            <View style={styles.cardHeader}>
              <Icon source="nfc" size={22} color={stepOneColor} />
              <Text variant="titleMedium" style={styles.cardTitle}>
                Identify Spool
              </Text>
              {spool ? (
                <Chip
                  compact
                  style={{ backgroundColor: theme.colors.successContainer }}
                  textStyle={{ color: theme.colors.onSuccessContainer }}
                >
                  Found
                </Chip>
              ) : unknownTag ? (
                <Chip
                  compact
                  style={{ backgroundColor: theme.colors.warningContainer }}
                  textStyle={{ color: theme.colors.onWarningContainer }}
                >
                  Unknown tag
                </Chip>
              ) : null}
            </View>

            <Divider style={styles.divider} />

            {nfcSupported === false ? (
              <Banner visible icon="information-outline" style={styles.banner} actions={[]}>
                NFC is not available on this device. Search for a spool below.
              </Banner>
            ) : null}

            {/* NFC scan button (hidden once a spool is selected). */}
            {!spool && nfcSupported !== false ? (
              <View style={styles.scanRow}>
                <Button
                  mode="contained-tonal"
                  icon={scanning ? 'progress-clock' : 'contactless-payment'}
                  loading={scanning || (nfcLooking && !!lookupUid)}
                  disabled={scanning}
                  onPress={startScan}
                >
                  {scanning ? 'Hold tag to phone…' : 'Scan NFC Tag'}
                </Button>
              </View>
            ) : null}

            {/* Selected spool summary. */}
            {spool ? (
              <View style={styles.spoolRow}>
                <View
                  style={[
                    styles.swatch,
                    {
                      backgroundColor: safeColorHex(spool.filamentType?.colorHex),
                      borderColor: theme.colors.outlineVariant,
                    },
                  ]}
                />
                <View style={styles.spoolBody}>
                  <Text variant="titleSmall" numberOfLines={1} style={styles.bold}>
                    {[spool.filamentType?.brand, spool.filamentType?.name]
                      .filter(Boolean)
                      .join(' ') || `Spool ${spool.spoolId.slice(0, 8)}`}
                  </Text>
                  <View style={styles.spoolMeta}>
                    {spool.filamentType?.material ? (
                      <Chip compact style={styles.metaChip}>
                        {spool.filamentType.material}
                      </Chip>
                    ) : null}
                    <Text
                      variant="bodySmall"
                      style={{ color: theme.colors.onSurfaceVariant }}
                    >
                      {spool.filamentType?.color
                        ? `${spool.filamentType.color} · `
                        : ''}
                      {formatGrams(netFilament(spool, spool.currentWeight_g))} net
                    </Text>
                  </View>
                </View>
                <IconButton icon="close" size={20} onPress={clearSpool} accessibilityLabel="Clear spool" />
              </View>
            ) : null}

            {/* Spool search (when none selected and tag not flagged unknown). */}
            {!spool && !unknownTag ? (
              <View style={styles.picker}>
                <ExistingSpoolPicker
                  selectedId={undefined}
                  onSelect={(s) => {
                    setSpool(s);
                    setManualWeight('');
                  }}
                />
              </View>
            ) : null}

            {/* Unknown tag — offer to link it to an existing spool. */}
            {unknownTag && !spool ? (
              <View style={styles.picker}>
                <Banner visible icon="alert" style={styles.banner} actions={[]}>
                  {`Tag ${unknownTag} is not linked to any spool. Pick a spool to link it.`}
                </Banner>
                <ExistingSpoolPicker
                  selectedId={linkTarget?.spoolId}
                  onSelect={setLinkTarget}
                />
                <Button
                  mode="contained"
                  icon="link-variant"
                  onPress={handleLink}
                  loading={linkNfc.isPending}
                  disabled={!linkTarget || linkNfc.isPending}
                  style={styles.linkBtn}
                >
                  Link tag
                </Button>
                <Button mode="text" onPress={clearSpool} disabled={linkNfc.isPending}>
                  Cancel
                </Button>
              </View>
            ) : null}
          </Card.Content>
        </Card>

        {/* ── Step 2: Weight ─────────────────────────────────────────────── */}
        <Card mode="elevated" style={[styles.card, !spool && styles.disabledCard]}>
          <Card.Content>
            <View style={styles.cardHeader}>
              <Icon
                source="scale"
                size={22}
                color={spool ? theme.colors.primary : theme.colors.onSurfaceDisabled}
              />
              <Text variant="titleMedium" style={styles.cardTitle}>
                Weight
              </Text>
            </View>

            <Divider style={styles.divider} />

            {!spool ? (
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                Identify a spool above to record a weight.
              </Text>
            ) : (
              <>
                <SegmentedButtons
                  value={scaleSource}
                  onValueChange={(v) => setScaleSource(v as ScaleSource)}
                  buttons={[
                    // No server, no ESP32 feed: standalone weighs over Bluetooth.
                    ...(standalone ? [] : [{ value: 'esp32', label: 'ESP32', icon: 'chip' }]),
                    { value: 'ble', label: 'Bluetooth', icon: 'bluetooth' },
                    { value: 'manual', label: 'Manual', icon: 'pencil' },
                  ]}
                  style={styles.segment}
                />

                {scaleSource === 'esp32' ? (
                  esp32.isLoading ? (
                    <ActivityIndicator style={styles.loader} />
                  ) : esp32Channels.length === 0 ? (
                    <Text
                      variant="bodySmall"
                      style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8 }}
                    >
                      No ESP32 devices with channels found. Enter the weight manually below.
                    </Text>
                  ) : (
                    <View style={styles.sourceBlock}>
                      <SegmentedButtons
                        value={selectedHolderId ?? ''}
                        onValueChange={setSelectedHolderId}
                        density="small"
                        buttons={esp32Channels.map((c) => ({
                          value: c.value,
                          label: c.label,
                        }))}
                      />
                      <Text
                        variant="bodySmall"
                        style={[styles.waiting, { color: theme.colors.onSurfaceVariant }]}
                      >
                        Live readings require the web app. Enter the gross weight below.
                      </Text>
                    </View>
                  )
                ) : null}

                {scaleSource === 'ble' ? (
                  bleHolders.length === 0 ? (
                    <Text
                      variant="bodySmall"
                      style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8 }}
                    >
                      {standalone
                        ? 'No scale added yet. Add one under More → Spool Holders, or enter the weight below.'
                        : 'No spool holder with a Bluetooth scale. Enter the gross weight below.'}
                    </Text>
                  ) : (
                    <View style={styles.sourceBlock}>
                      {bleHolders.length > 1 ? (
                        <SegmentedButtons
                          value={bleHolder?.spoolHolderId ?? ''}
                          onValueChange={setBleHolderId}
                          density="small"
                          buttons={bleHolders.map((h) => ({
                            value: h.spoolHolderId,
                            label: h.name || 'Scale',
                          }))}
                        />
                      ) : null}
                      <Text
                        variant="bodySmall"
                        style={[styles.waiting, { color: theme.colors.onSurfaceVariant }]}
                      >
                        {!bleCalibrated
                          ? `${bleHolder?.name ?? 'This scale'} is not calibrated: set it up in its spool holder page.`
                          : ble.status === 'connected'
                            ? bleGross != null
                              ? `${bleHolder?.name}: ${Math.round(bleGross)} g live`
                              : 'Connected, waiting for a reading…'
                            : ble.status === 'scanning' || ble.status === 'connecting'
                              ? 'Looking for the scale…'
                              : ble.status === 'off'
                                ? 'Bluetooth is off.'
                                : ble.status === 'denied'
                                  ? 'Bluetooth permission was refused.'
                                  : ble.status === 'unavailable'
                                    ? 'Bluetooth is not available in this build.'
                                    : 'Scale not found nearby; still looking.'}
                      </Text>
                    </View>
                  )
                ) : null}

                <TextInput
                  mode="outlined"
                  label={manualLabel}
                  value={manualWeight}
                  onChangeText={(t) => setManualWeight(t.replace(/[^0-9.]/g, ''))}
                  keyboardType="numeric"
                  right={<TextInput.Affix text="g" />}
                  style={styles.weightInput}
                />
                <HelperText type="info" visible>
                  {manualHint}
                </HelperText>

                {effectiveWeight != null ? (
                  <View style={styles.preview}>
                    <Text
                      variant="headlineMedium"
                      style={[
                        styles.bigWeight,
                        { color: theme.colors[weightStatus(spool, effectiveWeight)] },
                      ]}
                    >
                      {Math.round(effectiveWeight)}g
                    </Text>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      Net filament: {formatGrams(netFilament(spool, effectiveWeight))} (subtracting{' '}
                      {Math.round(coreWeight(spool))}g spool)
                    </Text>
                  </View>
                ) : null}
              </>
            )}
          </Card.Content>
        </Card>

        <Button
          mode="contained"
          icon="content-save"
          onPress={handleUpdate}
          loading={updateWeight.isPending}
          disabled={!spool || effectiveWeight == null || updateWeight.isPending}
          style={styles.saveBtn}
          contentStyle={styles.saveBtnContent}
        >
          Update Weight
        </Button>

        {result ? (
          <Banner
            visible
            icon={result.type === 'success' ? 'check-circle-outline' : 'alert-circle-outline'}
            style={[
              styles.resultBanner,
              {
                backgroundColor:
                  result.type === 'success'
                    ? theme.colors.successContainer
                    : theme.colors.errorContainer,
              },
            ]}
            actions={[{ label: 'Dismiss', onPress: () => setResult(null) }]}
          >
            {result.message}
          </Banner>
        ) : null}
      </ScrollView>

      <Snackbar
        visible={!!scanError}
        onDismiss={() => setScanError(null)}
        duration={5000}
        action={{ label: 'Dismiss', onPress: () => setScanError(null) }}
      >
        {scanError ?? ''}
      </Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  card: {},
  disabledCard: { opacity: 0.6 },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: { flex: 1, fontWeight: '700' },
  divider: { marginVertical: 12 },
  banner: { marginBottom: 8 },
  scanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  spoolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
  },
  spoolBody: { flex: 1 },
  bold: { fontWeight: '700' },
  spoolMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  metaChip: { height: 26 },
  picker: { marginTop: 8, gap: 8 },
  linkBtn: { marginTop: 4 },
  segment: { marginBottom: 12 },
  sourceBlock: { gap: 8, marginBottom: 8 },
  loader: { marginVertical: 16 },
  waiting: { textAlign: 'center' },
  weightInput: {},
  preview: {
    alignItems: 'center',
    paddingVertical: 8,
    gap: 2,
  },
  bigWeight: { fontWeight: '800' },
  saveBtn: { borderRadius: 28 },
  saveBtnContent: { paddingVertical: 6 },
  resultBanner: { borderRadius: 12 },
});
