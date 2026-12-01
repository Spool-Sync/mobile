import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  Badge,
  Button,
  Card,
  Dialog,
  IconButton,
  Portal,
  Snackbar,
  Text,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isEsp32DeviceOnline, useDeleteEsp32Device, useEsp32Devices } from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { Esp32Device } from '@/types';
import { useAppTheme } from '@/theme';
import { EmptyState, ErrorState, SpoolListSkeleton } from '@/components/spools/StateViews';
import { usePullRefresh } from '@/lib/usePullRefresh';

/** Relative "time ago" formatting for lastSeen timestamps. */
function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '—';
  const diff = Date.now() - t;
  if (diff < 0) return 'just now';
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function Esp32DevicesListScreen() {
  const router = useRouter();
  const { colors } = useAppTheme();

  const { data, isLoading, error, refetch } = useEsp32Devices();
  const pull = usePullRefresh(refetch);
  const deleteDevice = useDeleteEsp32Device();

  const [pendingDelete, setPendingDelete] = useState<Esp32Device | null>(null);
  const [snack, setSnack] = useState<string | null>(null);

  const items = data ?? [];

  const confirmDelete = () => {
    if (!pendingDelete) return;
    const name = pendingDelete.name;
    deleteDevice.mutate(pendingDelete.deviceId, {
      onSuccess: () => {
        setPendingDelete(null);
        setSnack(`Deleted "${name}".`);
      },
      onError: (e: ApiError) => {
        setPendingDelete(null);
        setSnack(
          e.status === 403
            ? "You don't have permission to delete devices."
            : e.message || 'Failed to delete device.',
        );
      },
    });
  };

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <SpoolListSkeleton />
      ) : items.length === 0 ? (
        <EmptyState
          icon="chip"
          title="No devices found"
          description="ESP32 devices report themselves to the server once provisioned and powered on."
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(d) => d.deviceId}
          renderItem={({ item }) => (
            <DeviceCard
              device={item}
              onPress={() => router.push(`/esp32/${item.deviceId}`)}
              onDelete={() => setPendingDelete(item)}
            />
          )}
          contentContainerStyle={styles.listContent}
          onRefresh={pull.onRefresh}
          refreshing={pull.refreshing}
        />
      )}

      <Portal>
        <Dialog visible={!!pendingDelete} onDismiss={() => setPendingDelete(null)}>
          <Dialog.Title>Delete device?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              This removes {pendingDelete ? `"${pendingDelete.name}"` : 'the device'} from SpoolSync.
              This action cannot be undone.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setPendingDelete(null)}>Cancel</Button>
            <Button
              textColor={colors.error}
              loading={deleteDevice.isPending}
              onPress={confirmDelete}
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

function DeviceCard({
  device,
  onPress,
  onDelete,
}: {
  device: Esp32Device;
  onPress: () => void;
  onDelete: () => void;
}) {
  const { colors } = useAppTheme();
  const channelCount = device.spoolHolders?.length ?? 0;
  const online = isEsp32DeviceOnline(device);

  return (
    <Card mode="elevated" style={styles.card} onPress={onPress}>
      <Card.Content style={styles.cardRow}>
        <View style={styles.iconWrap}>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: online ? colors.success : colors.onSurfaceVariant },
            ]}
          />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="titleMedium" numberOfLines={1}>
            {device.name}
          </Text>
          <Text
            variant="bodySmall"
            numberOfLines={1}
            style={[styles.mono, { color: colors.onSurfaceVariant }]}
          >
            {device.uniqueDeviceId}
          </Text>
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            {(device.ipAddress || '—') + ' · ' + timeAgo(device.lastSeen)}
          </Text>
          <View style={styles.metaRow}>
            <Badge style={{ backgroundColor: colors.secondaryContainer, color: colors.onSecondaryContainer }}>
              {`Channels: ${channelCount}`}
            </Badge>
          </View>
        </View>
        <IconButton
          icon="trash-can-outline"
          iconColor={colors.error}
          accessibilityLabel={`Delete ${device.name}`}
          onPress={onDelete}
        />
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  listContent: { paddingVertical: 8, flexGrow: 1 },
  card: { marginHorizontal: 16, marginVertical: 6 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconWrap: { width: 18, alignItems: 'center', justifyContent: 'center' },
  statusDot: { width: 12, height: 12, borderRadius: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  mono: { fontFamily: 'monospace' },
});
