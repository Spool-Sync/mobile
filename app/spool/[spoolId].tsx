import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  HelperText,
  List,
  Portal,
  ProgressBar,
  SegmentedButtons,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  useDeleteSpool,
  useLinkNfc,
  useMarkSpent,
  useRefill,
  useSpool,
  useSpoolHistory,
  useUpdateStatus,
  useUpdateWeight,
} from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { OrderStatus, WeightHistory } from '@/types';
import { ColorSwatch } from '@/components/spools/ColorSwatch';
import { OrderStatusChip } from '@/components/spools/OrderStatusChip';
import { SpoolAssignSheet, type AssignMode } from '@/components/spools/SpoolAssignSheet';
import { ErrorState } from '@/components/spools/StateViews';
import { WeightHistoryList } from '@/components/spools/WeightHistoryList';
import { useLinkTagByScan, useWriteOpenPrintTag } from '@/components/spools/writeOpenPrintTag';
import {
  ORDER_STATUS_OPTIONS,
  formatDate,
  formatDateTime,
  formatGrams,
  orderStatusLabel,
  spoolTitle,
} from '@/components/spools/spoolHelpers';
import { useAppTheme } from '@/theme';

type DialogKind = 'weight' | 'status' | 'nfc' | 'delete' | null;

const HISTORY_WINDOWS = [
  { value: '7', label: '7d' },
  { value: '30', label: '30d' },
  { value: '90', label: '90d' },
];

export default function SpoolDetailScreen() {
  const { spoolId } = useLocalSearchParams<{ spoolId: string }>();
  const router = useRouter();
  const theme = useAppTheme();

  const { data: spool, isLoading, isFetching, error, refetch } = useSpool(spoolId);
  const history = useSpoolHistory(spoolId);

  const updateWeight = useUpdateWeight();
  const updateStatus = useUpdateStatus();
  const markSpent = useMarkSpent();
  const refill = useRefill();
  const linkNfc = useLinkNfc();
  const deleteSpool = useDeleteSpool();
  const writeTag = useWriteOpenPrintTag();
  const linkByScan = useLinkTagByScan();

  const [dialog, setDialog] = useState<DialogKind>(null);
  const [weightInput, setWeightInput] = useState('');
  const [nfcInput, setNfcInput] = useState('');
  const [snack, setSnack] = useState<string | null>(null);
  const [assignMode, setAssignMode] = useState<AssignMode>(null);
  const [historyWindow, setHistoryWindow] = useState('30');

  const id = spoolId ?? '';

  // Client-side window over the history (the endpoint returns up to 90d).
  const windowedHistory = useMemo<WeightHistory[] | undefined>(() => {
    if (!history.data) return history.data;
    const days = Number(historyWindow);
    if (!Number.isFinite(days)) return history.data;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return history.data.filter((h) => {
      const t = new Date(h.recordedAt).getTime();
      return Number.isNaN(t) ? true : t >= cutoff;
    });
  }, [history.data, historyWindow]);

  const showError = (e: ApiError) => {
    if (e.status === 403) setSnack("You don't have permission to do that.");
    else if (e.status === 404) setSnack('Spool not found.');
    else setSnack(e.message || 'Action failed.');
  };

  if (error) {
    return (
      <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: 'Spool' }} />
        <ErrorState error={error} onRetry={() => refetch()} />
      </SafeAreaView>
    );
  }

  if (isLoading || !spool) {
    return (
      <SafeAreaView style={styles.loading} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: 'Spool' }} />
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  const ft = spool.filamentType;
  const isSpent = spool.status === 'SPENT';

  // Net filament weight = gross minus the empty spool / core weight.
  const core = spool.coreWeight_g ?? ft?.spoolWeight_g ?? 0;
  const netCurrent = Math.max(0, spool.currentWeight_g - core);
  const netInitial = Math.max(0, spool.initialWeight_g - core);
  const frac = netInitial > 0 ? Math.max(0, Math.min(1, netCurrent / netInitial)) : null;
  const pct = frac != null ? Math.round(frac * 100) : null;

  // Color-code the remaining bar: >50% success, >20% warning, else error.
  const barColor =
    frac == null
      ? theme.colors.primary
      : frac > 0.5
        ? theme.colors.success
        : frac > 0.2
          ? theme.colors.warning
          : theme.colors.error;

  const locationLabel =
    spool.storageLocations
      ?.map((l) => {
        const loc = l.storageLocation?.name;
        return loc && l.zone?.name ? `${loc} · ${l.zone.name}` : loc;
      })
      .filter(Boolean)
      .join(', ') || null;
  const printerHolder = spool.spoolHolder;

  const closeDialog = () => setDialog(null);

  const submitWeight = () => {
    const value = Number(weightInput);
    if (!Number.isFinite(value) || value < 0) {
      setSnack('Enter a valid weight in grams.');
      return;
    }
    updateWeight.mutate(
      { spoolId: id, body: { weight_g: value } },
      {
        onSuccess: () => {
          setSnack('Weight updated.');
          closeDialog();
        },
        onError: showError,
      },
    );
  };

  const submitStatus = (status: OrderStatus) => {
    updateStatus.mutate(
      { spoolId: id, body: { orderStatus: status } },
      {
        onSuccess: () => {
          setSnack('Status updated.');
          closeDialog();
        },
        onError: showError,
      },
    );
  };

  const submitNfc = () => {
    const value = nfcInput.trim();
    if (!value) {
      setSnack('Enter a tag UID.');
      return;
    }
    linkNfc.mutate(
      { spoolId: id, body: { nfcTagId: value } },
      {
        onSuccess: () => {
          setSnack('NFC tag linked.');
          closeDialog();
        },
        onError: showError,
      },
    );
  };

  const toggleSpent = () => {
    markSpent.mutate(
      { spoolId: id, body: { spent: !isSpent } },
      {
        onSuccess: () => setSnack(isSpent ? 'Marked active.' : 'Marked spent.'),
        onError: showError,
      },
    );
  };

  const doRefill = () => {
    refill.mutate(id, {
      onSuccess: () => setSnack('Spool refilled.'),
      onError: showError,
    });
  };

  const doDelete = () => {
    deleteSpool.mutate(id, {
      onSuccess: () => {
        closeDialog();
        router.back();
      },
      onError: (e) => {
        showError(e);
        closeDialog();
      },
    });
  };

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: spoolTitle(spool) }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={isFetching && !isLoading} onRefresh={() => refetch()} />
        }
      >
        {/* Header + weight summary */}
        <Card mode="elevated">
          <Card.Content style={styles.cardContent}>
            <View style={styles.headerRow}>
              <ColorSwatch colorHex={ft?.colorHex} size={52} style={styles.headerSwatch} />
              <View style={{ flex: 1 }}>
                <Text variant="titleLarge" style={styles.headerTitle}>
                  {spoolTitle(spool)}
                </Text>
                {ft ? (
                  <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                    {[ft.material, ft.color, ft.diameter_mm ? `${ft.diameter_mm} mm` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.chips}>
              <OrderStatusChip status={spool.orderStatus} compact />
              {ft?.material ? (
                <Chip compact icon="cube-outline">
                  {ft.material}
                </Chip>
              ) : null}
              {isSpent ? (
                <Chip
                  compact
                  icon="package-variant-closed-remove"
                  style={{ backgroundColor: theme.colors.errorContainer }}
                  textStyle={{ color: theme.colors.onErrorContainer }}
                >
                  Spent
                </Chip>
              ) : null}
              {spool.nfcTagId ? (
                <Chip compact icon="nfc" style={{ backgroundColor: theme.colors.primaryContainer }}>
                  Linked
                </Chip>
              ) : null}
            </View>

            <Divider style={styles.divider} />

            <View style={styles.weightHeader}>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                Filament remaining
              </Text>
              {pct != null ? (
                <Text variant="titleMedium" style={{ color: barColor, fontWeight: '700' }}>
                  {pct}%
                </Text>
              ) : null}
            </View>
            {frac != null ? (
              <ProgressBar progress={frac} color={barColor} style={styles.progress} />
            ) : null}
            <Text variant="titleMedium" style={styles.netWeight}>
              {formatGrams(netCurrent)} / {formatGrams(netInitial)}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              Gross {formatGrams(spool.currentWeight_g)}
              {core > 0 ? ` · core ${formatGrams(core)}` : ''}
            </Text>
          </Card.Content>
        </Card>

        {/* Assignment */}
        <Card mode="elevated">
          <Card.Title title="Assignment" />
          <Card.Content style={styles.listCard}>
            <List.Item
              title={printerHolder ? printerHolder.name || 'Printer tool' : 'Not on a printer'}
              description={printerHolder ? 'Tap to reassign' : 'Tap to mount on a printer tool'}
              left={(props) => <List.Icon {...props} icon="printer-3d-nozzle" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => setAssignMode('printer')}
            />
            <List.Item
              title={locationLabel || 'No storage location'}
              description={locationLabel ? 'Tap to reassign' : 'Tap to place in storage'}
              left={(props) => <List.Icon {...props} icon="archive-outline" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => setAssignMode('storage')}
            />
          </Card.Content>
        </Card>

        {/* Quick actions */}
        <Card mode="elevated">
          <Card.Title title="Actions" />
          <Card.Content style={styles.actions}>
            <Button
              mode="contained"
              icon="scale"
              onPress={() => {
                setWeightInput(String(Math.round(spool.currentWeight_g)));
                setDialog('weight');
              }}
            >
              Update weight
            </Button>
            <Button mode="outlined" icon="tag-outline" onPress={() => setDialog('status')}>
              Change order status
            </Button>
            <Button
              mode="outlined"
              icon="nfc"
              loading={linkByScan.scanning}
              disabled={linkByScan.scanning}
              onPress={async () => {
                setSnack('Hold your phone near the spool tag…');
                const r = await linkByScan.link(spool);
                if (r.manual) {
                  // No NFC on this device: fall back to typing the UID.
                  setNfcInput(spool.nfcTagId ?? '');
                  setDialog('nfc');
                }
                setSnack(r.message);
              }}
              onLongPress={() => {
                setNfcInput(spool.nfcTagId ?? '');
                setDialog('nfc');
              }}
            >
              {spool.nfcTagId ? 'Re-link NFC tag' : 'Link NFC tag'}
            </Button>
            <Button
              mode="outlined"
              icon="nfc-tap"
              loading={writeTag.writing}
              disabled={writeTag.writing}
              onPress={async () => {
                setSnack('Hold your phone near the spool tag…');
                const r = await writeTag.write(spool);
                setSnack(r.message);
              }}
            >
              Write OpenPrintTag
            </Button>
            <Button mode="outlined" icon="nfc-search-variant" onPress={() => router.push('/opt-inspect')}>
              Read OpenPrintTag
            </Button>
            {isSpent ? (
              <Button mode="outlined" icon="refresh" loading={refill.isPending} onPress={doRefill}>
                Refill
              </Button>
            ) : null}
            <Button
              mode="outlined"
              icon={isSpent ? 'package-up' : 'package-down'}
              loading={markSpent.isPending}
              onPress={toggleSpent}
            >
              {isSpent ? 'Mark active' : 'Mark spent'}
            </Button>
            <Button
              mode="outlined"
              icon="delete-outline"
              textColor={theme.colors.error}
              onPress={() => setDialog('delete')}
            >
              Delete spool
            </Button>
          </Card.Content>
        </Card>

        {/* Weight history */}
        <Card mode="elevated">
          <Card.Title title="Weight history" />
          <Card.Content style={styles.cardContent}>
            {history.isLoading ? (
              <ActivityIndicator />
            ) : history.error ? (
              <Text style={{ color: theme.colors.error }}>
                {history.error.status === 403
                  ? "You don't have permission to view history."
                  : 'Unable to load history.'}
              </Text>
            ) : (
              <>
                <SegmentedButtons
                  value={historyWindow}
                  onValueChange={setHistoryWindow}
                  buttons={HISTORY_WINDOWS}
                  style={styles.segmented}
                />
                <WeightHistoryList history={windowedHistory} />
              </>
            )}
          </Card.Content>
        </Card>

        {/* Spool details */}
        <Card mode="elevated">
          <Card.Title title="Details" />
          <Card.Content>
            <FieldRow label="Order status" value={orderStatusLabel(spool.orderStatus)} />
            <FieldRow label="Lifecycle" value={spool.status} />
            <FieldRow label="Date added" value={formatDate(spool.dateAdded)} />
            <FieldRow label="NFC tag" value={spool.nfcTagId || 'Not linked'} mono={!!spool.nfcTagId} />
            {spool.notes ? <FieldRow label="Notes" value={spool.notes} /> : null}
            <FieldRow label="Created" value={formatDateTime(spool.createdAt)} />
            <FieldRow label="Updated" value={formatDateTime(spool.updatedAt)} />
            <FieldRow label="Spool ID" value={spool.spoolId} mono />
          </Card.Content>
        </Card>

        {/* Filament type */}
        {ft ? (
          <Card mode="elevated">
            <Card.Title title="Filament type" />
            <Card.Content>
              <FieldRow label="Brand" value={ft.brand} />
              <FieldRow label="Name" value={ft.name} />
              <FieldRow label="Material" value={ft.material} />
              {ft.color ? <FieldRow label="Color" value={ft.color} /> : null}
              {ft.colorHex ? <FieldRow label="Color hex" value={ft.colorHex} mono /> : null}
              <FieldRow label="Diameter" value={`${ft.diameter_mm} mm`} />
              {ft.density_g_cm3 != null ? (
                <FieldRow label="Density" value={`${ft.density_g_cm3} g/cm³`} />
              ) : null}
              <FieldRow label="Spool weight" value={formatGrams(ft.spoolWeight_g)} />
              {ft.nozzleTempMin != null || ft.nozzleTempMax != null ? (
                <FieldRow
                  label="Nozzle temp"
                  value={`${ft.nozzleTempMin ?? '?'}–${ft.nozzleTempMax ?? '?'} °C`}
                />
              ) : null}
              {ft.bedTempMin != null || ft.bedTempMax != null ? (
                <FieldRow
                  label="Bed temp"
                  value={`${ft.bedTempMin ?? '?'}–${ft.bedTempMax ?? '?'} °C`}
                />
              ) : null}
              {ft.reorderThreshold_g != null ? (
                <FieldRow label="Reorder at" value={formatGrams(ft.reorderThreshold_g)} />
              ) : null}
              <FieldRow label="Custom type" value={ft.custom ? 'Yes' : 'No'} />
            </Card.Content>
          </Card>
        ) : null}
      </ScrollView>

      <SpoolAssignSheet
        spoolId={id}
        mode={assignMode}
        onDismiss={() => setAssignMode(null)}
        onResult={(m) => setSnack(m)}
      />

      <Portal>
        {/* Update weight */}
        <Dialog visible={dialog === 'weight'} onDismiss={closeDialog}>
          <Dialog.Title>Update weight</Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Weight (g)"
              mode="outlined"
              keyboardType="numeric"
              value={weightInput}
              onChangeText={setWeightInput}
              autoFocus
            />
            <HelperText type="info">Total current weight of the spool in grams.</HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>Cancel</Button>
            <Button loading={updateWeight.isPending} onPress={submitWeight}>
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Update status */}
        <Dialog visible={dialog === 'status'} onDismiss={closeDialog}>
          <Dialog.Title>Order status</Dialog.Title>
          <Dialog.Content>
            {ORDER_STATUS_OPTIONS.map((s) => (
              <List.Item
                key={s}
                title={orderStatusLabel(s)}
                left={(props) =>
                  s === spool.orderStatus ? (
                    <List.Icon {...props} icon="check" />
                  ) : (
                    <List.Icon {...props} icon="blank" />
                  )
                }
                onPress={() => submitStatus(s)}
                disabled={updateStatus.isPending}
              />
            ))}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>Cancel</Button>
          </Dialog.Actions>
        </Dialog>

        {/* Link NFC */}
        <Dialog visible={dialog === 'nfc'} onDismiss={closeDialog}>
          <Dialog.Title>Link NFC tag</Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Tag UID"
              mode="outlined"
              autoCapitalize="none"
              autoCorrect={false}
              value={nfcInput}
              onChangeText={setNfcInput}
              placeholder="04:a3:2f:8b"
            />
            <HelperText type="info">
              Tapping "Link NFC tag" reads the tag directly; use this only to type a UID by hand.
            </HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>Cancel</Button>
            <Button loading={linkNfc.isPending} onPress={submitNfc}>
              Link
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Delete */}
        <Dialog visible={dialog === 'delete'} onDismiss={closeDialog}>
          <Dialog.Title>Delete spool?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              This permanently removes the spool and its history. This cannot be undone.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>Cancel</Button>
            <Button
              textColor={theme.colors.error}
              loading={deleteSpool.isPending}
              onPress={doDelete}
            >
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Snackbar
          visible={snack !== null}
          onDismiss={() => setSnack(null)}
          duration={3000}
          action={{ label: 'OK', onPress: () => setSnack(null) }}
        >
          {snack ?? ''}
        </Snackbar>
      </Portal>
    </SafeAreaView>
  );
}

function FieldRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={styles.fieldRow}>
      <Text
        variant="bodyMedium"
        style={[styles.fieldLabel, { color: theme.colors.onSurfaceVariant }]}
      >
        {label}
      </Text>
      <Text variant="bodyMedium" selectable style={[styles.fieldValue, mono ? styles.mono : null]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 16,
    gap: 12,
  },
  cardContent: {
    gap: 4,
  },
  listCard: {
    paddingHorizontal: 0,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  headerSwatch: {
    borderRadius: 12,
  },
  headerTitle: {
    fontWeight: '700',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  divider: {
    marginVertical: 12,
  },
  weightHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progress: {
    height: 8,
    borderRadius: 4,
    marginTop: 6,
    marginBottom: 8,
  },
  netWeight: {
    fontWeight: '700',
  },
  segmented: {
    marginBottom: 16,
  },
  fieldRow: {
    flexDirection: 'row',
    paddingVertical: 4,
    gap: 12,
  },
  fieldLabel: {
    width: 110,
  },
  fieldValue: {
    flex: 1,
  },
  mono: {
    fontFamily: 'monospace',
  },
  actions: {
    gap: 10,
  },
});
