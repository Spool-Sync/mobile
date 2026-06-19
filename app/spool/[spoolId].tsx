import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Dialog,
  Divider,
  HelperText,
  List,
  Portal,
  Snackbar,
  Text,
  TextInput,
  useTheme,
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
import type { OrderStatus } from '@/types';
import { ColorSwatch } from '@/components/spools/ColorSwatch';
import { OrderStatusChip } from '@/components/spools/OrderStatusChip';
import { ErrorState } from '@/components/spools/StateViews';
import { WeightHistoryList } from '@/components/spools/WeightHistoryList';
import {
  ORDER_STATUS_OPTIONS,
  formatDate,
  formatGrams,
  orderStatusLabel,
  spoolTitle,
} from '@/components/spools/spoolHelpers';

type DialogKind = 'weight' | 'status' | 'nfc' | 'delete' | null;

export default function SpoolDetailScreen() {
  const { spoolId } = useLocalSearchParams<{ spoolId: string }>();
  const router = useRouter();
  const theme = useTheme();

  const { data: spool, isLoading, error, refetch } = useSpool(spoolId);
  const history = useSpoolHistory(spoolId);

  const updateWeight = useUpdateWeight();
  const updateStatus = useUpdateStatus();
  const markSpent = useMarkSpent();
  const refill = useRefill();
  const linkNfc = useLinkNfc();
  const deleteSpool = useDeleteSpool();

  const [dialog, setDialog] = useState<DialogKind>(null);
  const [weightInput, setWeightInput] = useState('');
  const [nfcInput, setNfcInput] = useState('');
  const [snack, setSnack] = useState<string | null>(null);

  const id = spoolId ?? '';

  const showError = (e: ApiError) => {
    if (e.status === 403) setSnack("You don't have permission to do that.");
    else if (e.status === 404) setSnack('Spool not found.');
    else setSnack(e.message || 'Action failed.');
  };

  if (error) {
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <ErrorState error={error} onRetry={() => refetch()} />
      </SafeAreaView>
    );
  }

  if (isLoading || !spool) {
    return (
      <SafeAreaView style={styles.loading}>
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  const ft = spool.filamentType;
  const isSpent = spool.status === 'SPENT';
  const anyMutating =
    updateWeight.isPending ||
    updateStatus.isPending ||
    markSpent.isPending ||
    refill.isPending ||
    linkNfc.isPending ||
    deleteSpool.isPending;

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
      <ScrollView contentContainerStyle={styles.content}>
        {/* Header */}
        <Card mode="elevated">
          <Card.Content>
            <View style={styles.headerRow}>
              <ColorSwatch colorHex={ft?.colorHex} size={48} />
              <View style={{ flex: 1 }}>
                <Text variant="titleLarge">{spoolTitle(spool)}</Text>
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
              {isSpent ? (
                <Text variant="labelMedium" style={{ color: theme.colors.error }}>
                  SPENT
                </Text>
              ) : null}
            </View>
          </Card.Content>
        </Card>

        {/* Weight */}
        <Card mode="elevated">
          <Card.Title title="Weight" />
          <Card.Content>
            <FieldRow label="Current" value={formatGrams(spool.currentWeight_g)} />
            <FieldRow label="Initial" value={formatGrams(spool.initialWeight_g)} />
            {spool.coreWeight_g != null ? (
              <FieldRow label="Core / empty" value={formatGrams(spool.coreWeight_g)} />
            ) : null}
            {spool.printStartWeight_g != null ? (
              <FieldRow label="Print start" value={formatGrams(spool.printStartWeight_g)} />
            ) : null}
          </Card.Content>
        </Card>

        {/* Spool fields */}
        <Card mode="elevated">
          <Card.Title title="Spool" />
          <Card.Content>
            <FieldRow label="Order status" value={orderStatusLabel(spool.orderStatus)} />
            <FieldRow label="Lifecycle" value={spool.status} />
            <FieldRow label="Date added" value={formatDate(spool.dateAdded)} />
            <FieldRow label="NFC tag" value={spool.nfcTagId || 'Not linked'} />
            <FieldRow
              label="Location"
              value={
                spool.storageLocations?.map((l) => l.name).filter(Boolean).join(', ') ||
                spool.currentLocationId ||
                '—'
              }
            />
            {spool.notes ? <FieldRow label="Notes" value={spool.notes} /> : null}
            <FieldRow label="Spool ID" value={spool.spoolId} mono />
          </Card.Content>
        </Card>

        {/* Filament type fields */}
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

        {/* Weight history */}
        <Card mode="elevated">
          <Card.Title title="Weight history" />
          <Card.Content>
            {history.isLoading ? (
              <ActivityIndicator />
            ) : history.error ? (
              <Text style={{ color: theme.colors.error }}>
                {history.error.status === 403
                  ? "You don't have permission to view history."
                  : 'Unable to load history.'}
              </Text>
            ) : (
              <WeightHistoryList history={history.data} />
            )}
          </Card.Content>
        </Card>

        {/* Actions */}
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
              onPress={() => {
                setNfcInput(spool.nfcTagId ?? '');
                setDialog('nfc');
              }}
            >
              {spool.nfcTagId ? 'Re-link NFC tag' : 'Link NFC tag'}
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
      </ScrollView>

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
                  s === spool.orderStatus ? <List.Icon {...props} icon="check" /> : <List.Icon {...props} icon="blank" />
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
              Enter the UID manually, or use the Scan tab to capture it from a tag.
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

      {anyMutating ? <Divider /> : null}
    </SafeAreaView>
  );
}

function FieldRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.fieldRow}>
      <Text variant="bodyMedium" style={[styles.fieldLabel, { color: theme.colors.onSurfaceVariant }]}>
        {label}
      </Text>
      <Text
        variant="bodyMedium"
        selectable
        style={[styles.fieldValue, mono ? styles.mono : null]}
      >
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  chips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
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
