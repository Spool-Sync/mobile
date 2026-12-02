import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  Icon,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isScaleOnline, useCalibrateSpoolHolder, useSpoolHolder } from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import { subscribeHolderReadings } from '@/lib/socket';
import { useAppTheme } from '@/theme';
import { ErrorState } from '@/components/spools/StateViews';
import { assignmentMeta } from '@/lib/holderAssignment';
import { useBleScale, type BleScaleStatus } from '@/lib/bleScale';
import { useAuth } from '@/auth/AuthContext';
import { useDeleteSpoolHolder } from '@/api/hooks';

/** Empty-spool weight when neither the spool nor its filament type sets one (web default). */
const DEFAULT_SPOOL_CORE_G = 200;

/** Mirrors the web SpoolHolderDetailView (/spool-holders/:id). */
export default function SpoolHolderDetailScreen() {
  const { spoolHolderId } = useLocalSearchParams<{ spoolHolderId: string }>();
  const router = useRouter();
  const { colors } = useAppTheme();
  const { data: holder, isLoading, error, refetch } = useSpoolHolder(spoolHolderId);
  const calibrate = useCalibrateSpoolHolder();
  const removeHolder = useDeleteSpoolHolder();
  // Standalone: the scale is only ever reached over Bluetooth, no server sees it.
  const standalone = useAuth().mode === 'standalone';

  // Live sensor values: seeded from the fetch, then pushed by every scale report.
  const [liveWeight, setLiveWeight] = useState<number | null>(null);
  const [liveRawAdc, setLiveRawAdc] = useState<number | null>(null);
  const [liveNfcTagId, setLiveNfcTagId] = useState<string | null>(null);
  const [knownWeight, setKnownWeight] = useState('');
  const [snack, setSnack] = useState<string | null>(null);

  useEffect(() => {
    if (!holder) return;
    setLiveWeight(holder.currentWeight_g ?? null);
    setLiveRawAdc(holder.lastRawAdc ?? null);
    setLiveNfcTagId(holder.nfcTagId ?? null);
  }, [holder]);

  // Faster path: the scale's own BLE readings (~0.8 s, no server round trip).
  const ble = useBleScale(
    holder?.hasLoadCell ? holder.esp32Device?.uniqueDeviceId : undefined,
    holder?.channel ?? 0,
  );
  const [bleWeight, setBleWeight] = useState<number | null>(null);
  useEffect(() => {
    const r = ble.reading;
    if (!r || !holder) return;
    const scale = holder.loadCellScale ?? 1;
    const w = (r.raw - (holder.loadCellOffset ?? 0)) / (scale || 1);
    // The raw reading is what calibration needs; Bluetooth brings it with no server.
    setLiveRawAdc(r.raw);
    // Light smoothing of single reads; jump straight to big changes (spool on/off).
    setBleWeight((prev) => (prev === null || Math.abs(w - prev) > 20 ? w : prev * 0.5 + w * 0.5));
  }, [ble.reading, holder]);
  const bleLive = ble.status === 'connected' && ble.reading !== null && bleWeight !== null;
  const shownWeight = bleLive ? bleWeight : liveWeight;

  useEffect(
    () =>
      subscribeHolderReadings(spoolHolderId ?? '', (u) => {
        if (typeof u.currentWeight_g === 'number') setLiveWeight(u.currentWeight_g);
        if (typeof u.lastRawAdc === 'number') setLiveRawAdc(u.lastRawAdc);
        if ('nfcTagId' in u) setLiveNfcTagId(u.nfcTagId ?? null);
      }),
    [spoolHolderId],
  );

  if (error) {
    return (
      <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: 'Spool Holder' }} />
        <ErrorState error={error} onRetry={() => refetch()} />
      </SafeAreaView>
    );
  }
  if (isLoading || !holder) {
    return (
      <SafeAreaView style={styles.loading} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: 'Spool Holder' }} />
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  const spool = holder.associatedSpool ?? null;
  const ft = spool?.filamentType;
  const coreWeight = spool?.coreWeight_g ?? ft?.spoolWeight_g ?? DEFAULT_SPOOL_CORE_G;
  const assignment = assignmentMeta(holder.assignmentType, colors);
  const online = standalone
    ? ble.status === 'connected'
    : holder.esp32Device
      ? isScaleOnline({ ...holder, hasLoadCell: true })
      : null;
  const offset = holder.loadCellOffset ?? null;

  const onCalibrateError = (e: ApiError) =>
    setSnack(
      e.status === 403
        ? "You don't have permission to calibrate this holder."
        : e.message || 'Calibration failed.',
    );

  const doZero = () => {
    if (liveRawAdc === null) return;
    calibrate.mutate(
      { spoolHolderId: holder.spoolHolderId, offset: liveRawAdc },
      { onSuccess: () => setSnack('Zero set.'), onError: onCalibrateError },
    );
  };

  const known = Number(knownWeight.replace(',', '.'));
  const canScale = known > 0 && liveRawAdc !== null && offset !== null;
  const doSetScale = () => {
    if (!canScale) return;
    calibrate.mutate(
      { spoolHolderId: holder.spoolHolderId, scale: (liveRawAdc - offset) / known },
      { onSuccess: () => setSnack('Scale applied.'), onError: onCalibrateError },
    );
  };

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: holder.name || 'Spool Holder' }} />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Holder info */}
        <Card mode="elevated">
          <Card.Title title="Holder Info" />
          <Card.Content style={{ gap: 6 }}>
            <View style={styles.chipRow}>
              <Chip
                compact
                style={{
                  backgroundColor:
                    holder.type === 'ACTIVE' ? colors.successContainer : colors.surfaceVariant,
                }}
                textStyle={{
                  color:
                    holder.type === 'ACTIVE' ? colors.onSuccessContainer : colors.onSurfaceVariant,
                }}
              >
                {holder.type ?? '—'}
              </Chip>
              <Chip
                compact
                icon={assignment.icon}
                style={{ backgroundColor: assignment.bg }}
                textStyle={{ color: assignment.fg }}
              >
                {assignment.label}
              </Chip>
            </View>
            {holder.attachedPrinter && (
              <FieldRow label="Printer" value={holder.attachedPrinter.name} />
            )}
            {holder.storageLocation && (
              <FieldRow label="Storage" value={holder.storageLocation.name} />
            )}
          </Card.Content>
        </Card>

        {/* Current weight: the actual scale reading, nothing subtracted. */}
        <Card mode="elevated">
          <Card.Title
            title="Current Weight"
            left={(p) => <Icon {...p} source="scale" color={colors.primary} />}
          />
          <Card.Content style={styles.center}>
            {holder.hasLoadCell ? (
              <>
                <Text variant="displaySmall" style={styles.bold}>
                  {shownWeight !== null ? Math.round(shownWeight) : '—'}
                  <Text variant="titleMedium" style={{ color: colors.onSurfaceVariant }}>
                    {' '}g
                  </Text>
                </Text>
                <BleBadge status={ble.status} live={bleLive} error={ble.error} />
                {shownWeight !== null && spool && (
                  <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                    ≈ {Math.round(Math.max(0, shownWeight - coreWeight))}g filament · {coreWeight}g
                    spool core
                  </Text>
                )}
                {spool && (
                  <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                    Initial: {Math.round(Math.max(0, spool.initialWeight_g - coreWeight))}g filament
                  </Text>
                )}
              </>
            ) : (
              <Text style={{ color: colors.onSurfaceVariant }}>No load cell on this holder</Text>
            )}
          </Card.Content>
        </Card>

        {/* NFC reader */}
        {holder.hasNfc && (
          <Card mode="elevated">
            <Card.Title
              title="NFC Reader"
              left={(p) => <Icon {...p} source="nfc" color={colors.primary} />}
            />
            <Card.Content style={styles.center}>
              <Icon
                source={liveNfcTagId ? 'nfc-tap' : 'nfc-off'}
                size={36}
                color={liveNfcTagId ? colors.success : colors.onSurfaceVariant}
              />
              {liveNfcTagId ? (
                <>
                  <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                    Tag detected
                  </Text>
                  <Text selectable style={styles.mono}>
                    {liveNfcTagId}
                  </Text>
                </>
              ) : (
                <Text style={{ color: colors.onSurfaceVariant }}>No tag present</Text>
              )}
              {holder.nfcReaderChannel != null && (
                <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                  Channel {holder.nfcReaderChannel}
                </Text>
              )}
            </Card.Content>
          </Card>
        )}

        {/* Associated spool (not for ingest points) */}
        {holder.assignmentType !== 'INGEST_POINT' && (
          <Card mode="elevated">
            <Card.Title title="Associated Spool" />
            <Card.Content style={{ gap: 8 }}>
              {spool ? (
                <>
                  <View style={styles.chipRow}>
                    <View
                      style={[styles.swatch, { backgroundColor: ft?.colorHex || '#aaa' }]}
                    />
                    <Text variant="titleSmall" style={{ flex: 1 }}>
                      {[ft?.brand, ft?.name].filter(Boolean).join(' ')}
                    </Text>
                  </View>
                  {ft?.material && (
                    <View style={styles.chipRow}>
                      <Chip compact>{ft.material}</Chip>
                    </View>
                  )}
                </>
              ) : (
                <Text style={{ color: colors.onSurfaceVariant }}>No spool associated</Text>
              )}
            </Card.Content>
            {spool && (
              <Card.Actions>
                <Button icon="open-in-app" onPress={() => router.push(`/spool/${spool.spoolId}`)}>
                  View Spool
                </Button>
              </Card.Actions>
            )}
          </Card>
        )}

        {/* Load cell calibration */}
        {holder.hasLoadCell && (
          <Card mode="elevated">
            <Card.Title
              title="Load Cell Calibration"
              left={(p) => <Icon {...p} source="tune" color={colors.primary} />}
            />
            <Card.Content style={{ gap: 10 }}>
              <View style={[styles.adcBox, { backgroundColor: colors.surfaceVariant }]}>
                <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                  Live Raw ADC
                </Text>
                <Text variant="titleLarge" style={[styles.mono, styles.bold]}>
                  {liveRawAdc !== null ? liveRawAdc.toLocaleString() : '—'}
                </Text>
                <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                  Updates with each sensor report
                </Text>
              </View>

              <Text variant="titleSmall">Step 1 — Zero</Text>
              <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                Remove the spool. With only the empty holder on the scale, tap Zero.
              </Text>
              <Button
                mode="contained-tonal"
                icon="target"
                loading={calibrate.isPending && calibrate.variables?.offset !== undefined}
                disabled={liveRawAdc === null || calibrate.isPending}
                onPress={doZero}
              >
                {liveRawAdc !== null ? `Zero (offset = ${liveRawAdc.toLocaleString()})` : 'Zero'}
              </Button>

              <Divider />

              <Text variant="titleSmall">Step 2 — Set Scale</Text>
              <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                Place a spool of known weight, enter that weight, then tap Calculate.
              </Text>
              <TextInput
                mode="outlined"
                dense
                label="Known weight"
                keyboardType="decimal-pad"
                value={knownWeight}
                onChangeText={setKnownWeight}
                right={<TextInput.Affix text="g" />}
              />
              <Button
                mode="contained-tonal"
                icon="calculator"
                loading={calibrate.isPending && calibrate.variables?.scale !== undefined}
                disabled={!canScale || calibrate.isPending}
                onPress={doSetScale}
              >
                Calculate & Apply
              </Button>
              {offset === null && (
                <Text variant="bodySmall" style={{ color: colors.warning }}>
                  Complete Step 1 first.
                </Text>
              )}

              <Divider />

              <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                Offset: <Text style={styles.bold}>{offset?.toLocaleString() ?? 'not set'}</Text>
                {'  ·  '}Scale:{' '}
                <Text style={styles.bold}>{holder.loadCellScale ?? 'not set'}</Text> raw/g
              </Text>
            </Card.Content>
          </Card>
        )}

        {/* ESP32 board */}
        {holder.esp32Device && (
          <Card
            mode="elevated"
            onPress={standalone ? undefined : () => router.push(`/esp32/${holder.esp32Device!.deviceId}`)}
          >
            <Card.Title
              title="ESP32 Device"
              left={(p) => <Icon {...p} source="chip" color={colors.primary} />}
            />
            <Card.Content>
              <FieldRow label="Name" value={holder.esp32Device.name} />
              <FieldRow label="Device ID" value={holder.esp32Device.uniqueDeviceId ?? '—'} mono />
              {holder.esp32Device.ipAddress && (
                <FieldRow label="IP address" value={holder.esp32Device.ipAddress} mono />
              )}
              <FieldRow
                label="Status"
                value={standalone ? (online ? 'Connected over Bluetooth' : 'Not connected') : online ? 'Online' : 'Offline'}
              />
              {holder.esp32Device.lastSeen && (
                <FieldRow
                  label="Last seen"
                  value={new Date(holder.esp32Device.lastSeen).toLocaleString()}
                />
              )}
              <FieldRow label="Channel" value={holder.channel != null ? String(holder.channel) : '—'} />
            </Card.Content>
          </Card>
        )}

        {standalone ? (
          <Button
            mode="outlined"
            icon="delete-outline"
            loading={removeHolder.isPending}
            onPress={() =>
              removeHolder.mutate(holder.spoolHolderId, { onSuccess: () => router.back() })
            }
          >
            Remove this scale channel
          </Button>
        ) : null}
      </ScrollView>

      <Snackbar
        visible={snack !== null}
        onDismiss={() => setSnack(null)}
        duration={3000}
        action={{ label: 'OK', onPress: () => setSnack(null) }}
      >
        {snack ?? ''}
      </Snackbar>
    </SafeAreaView>
  );
}

function FieldRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.fieldRow}>
      <Text variant="bodyMedium" style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>
        {label}
      </Text>
      <Text variant="bodyMedium" selectable style={[styles.fieldValue, mono ? styles.mono : null]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 12 },
  center: { alignItems: 'center', gap: 4 },
  bold: { fontWeight: 'bold' },
  mono: { fontFamily: 'monospace' },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  swatch: { width: 24, height: 24, borderRadius: 12 },
  adcBox: { padding: 12, borderRadius: 10, gap: 2 },
  fieldRow: { flexDirection: 'row', paddingVertical: 4, gap: 12 },
  fieldLabel: { width: 100 },
  fieldValue: { flex: 1 },
});

/** Where the weight comes from: the scale over Bluetooth, or the server. */
function BleBadge({
  status,
  live,
  error,
}: {
  status: BleScaleStatus;
  live: boolean;
  error: string | null;
}) {
  const { colors } = useAppTheme();
  if (status === 'unavailable')
    return (
      <Text variant="labelSmall" style={{ color: colors.onSurfaceVariant, marginBottom: 4 }}>
        Bluetooth not available in this build · via server
      </Text>
    );
  const label = live
    ? 'Live via Bluetooth'
    : status === 'scanning' || status === 'connecting'
      ? 'Looking for the scale over Bluetooth…'
      : status === 'off'
        ? 'Bluetooth is off · via server'
        : status === 'denied'
          ? 'Bluetooth permission denied · via server'
          : error
            ? `Bluetooth failed (${error}) · via server`
            : 'Scale not found over Bluetooth · via server';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 }}>
      <Icon
        source={live ? 'bluetooth-connect' : 'bluetooth-off'}
        size={14}
        color={live ? colors.primary : colors.onSurfaceVariant}
      />
      <Text variant="labelSmall" style={{ color: live ? colors.primary : colors.onSurfaceVariant }}>
        {label}
      </Text>
    </View>
  );
}
