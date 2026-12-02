import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, FAB, HelperText, Icon, List, Modal, Portal, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isScaleOnline, useCreateSpoolHolder, useSpoolHolders } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { useBleHolderWeight, useNearbyScales, type NearbyScale } from '@/lib/bleScale';
import type { SpoolHolder } from '@/types';
import { useAppTheme } from '@/theme';
import { EmptyState, ErrorState, SpoolListSkeleton } from '@/components/spools/StateViews';
import { assignmentMeta } from '@/lib/holderAssignment';
import { usePullRefresh } from '@/lib/usePullRefresh';

/** All spool holders (web: /spool-holders). */
export default function SpoolHoldersListScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch } = useSpoolHolders();
  const pull = usePullRefresh(refetch);
  const items = data ?? [];
  // Standalone: scales are added from Bluetooth, one holder per load-cell channel.
  const standalone = useAuth().mode === 'standalone';
  const [adding, setAdding] = useState(false);

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <SpoolListSkeleton />
      ) : items.length === 0 ? (
        <EmptyState
          icon="tray"
          title="No spool holders"
          description={
            standalone
              ? 'Add a SpoolSync scale nearby over Bluetooth to weigh spools with it.'
              : 'Spool holders are printer slots, storage spots and ingest points.'
          }
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(h) => h.spoolHolderId}
          renderItem={({ item }) => (
            <HolderCard
              holder={item}
              onPress={() => router.push(`/spool-holders/${item.spoolHolderId}`)}
            />
          )}
          contentContainerStyle={styles.listContent}
          onRefresh={pull.onRefresh}
          refreshing={pull.refreshing}
        />
      )}
      {standalone ? (
        <>
          <FAB icon="bluetooth" label="Add scale" style={styles.fab} onPress={() => setAdding(true)} />
          <AddScaleSheet visible={adding} holders={items} onClose={() => setAdding(false)} />
        </>
      ) : null}
    </SafeAreaView>
  );
}

/** Find SpoolSync scales nearby and add their channels as spool holders. */
function AddScaleSheet({
  visible,
  holders,
  onClose,
}: {
  visible: boolean;
  holders: SpoolHolder[];
  onClose: () => void;
}) {
  const { colors } = useAppTheme();
  const nearby = useNearbyScales(visible);
  const create = useCreateSpoolHolder();
  const [error, setError] = useState<string | null>(null);

  const known = (s: NearbyScale, ch: number) =>
    holders.some((h) => h.esp32Device?.uniqueDeviceId === s.deviceId && (h.channel ?? 0) === ch);

  const add = async (s: NearbyScale) => {
    setError(null);
    try {
      for (let ch = 0; ch < s.channels; ch++) {
        if (known(s, ch)) continue;
        await create.mutateAsync({
          name: `Scale ${s.deviceId.slice(0, 8)}${s.channels > 1 ? ` · ${ch + 1}` : ''}`,
          bleDeviceId: s.deviceId,
          channel: ch,
          hasLoadCell: true,
          type: 'ACTIVE',
          assignmentType: 'INGEST_POINT',
        });
      }
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const statusText: Record<string, string> = {
    scanning: 'Looking for scales nearby…',
    done: 'Search finished.',
    off: 'Bluetooth is off.',
    denied: 'Bluetooth permission was refused.',
    unavailable: 'Bluetooth is not available in this build.',
  };

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onClose}
        contentContainerStyle={[styles.sheet, { backgroundColor: colors.surface }]}
      >
        <Text variant="titleLarge">Add a Bluetooth scale</Text>
        <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
          {statusText[nearby.status] ?? ''} Keep the scale powered and close to the phone.
        </Text>
        {nearby.scales.map((s) => {
          const all = Array.from({ length: s.channels }, (_, ch) => known(s, ch)).every(Boolean);
          return (
            <List.Item
              key={s.deviceId}
              title={`SpoolSync-${s.deviceId.slice(0, 8)}`}
              description={`${s.channels} channel${s.channels === 1 ? '' : 's'}${s.fw ? ` · fw ${s.fw}` : ''}${all ? ' · added' : ''}`}
              left={(p) => <List.Icon {...p} icon="scale" />}
              disabled={all || create.isPending}
              onPress={() => add(s)}
            />
          );
        })}
        {nearby.error ? (
          <HelperText type="info" visible>
            {nearby.error}
          </HelperText>
        ) : null}
        {error ? (
          <HelperText type="error" visible>
            {error}
          </HelperText>
        ) : null}
        <Button onPress={onClose}>Close</Button>
      </Modal>
    </Portal>
  );
}

function HolderCard({ holder, onPress }: { holder: SpoolHolder; onPress: () => void }) {
  // Live over Bluetooth when the app has this scale linked, else the server value.
  const ble = useBleHolderWeight(holder.hasLoadCell ? holder.spoolHolderId : undefined);
  const weight = ble?.weight_g ?? holder.currentWeight_g;
  const { colors } = useAppTheme();
  const meta = assignmentMeta(holder.assignmentType, colors);
  // Standalone scales are reached over Bluetooth only: no online state to show.
  const standalone = useAuth().mode === 'standalone';
  const online =
    holder.esp32Device && !standalone ? isScaleOnline({ ...holder, hasLoadCell: true }) : null;
  const where = holder.attachedPrinter?.name ?? holder.storageLocation?.name;
  const ft = holder.associatedSpool?.filamentType;
  return (
    <Card mode="elevated" style={styles.card} onPress={onPress}>
      <Card.Content style={styles.row}>
        <Icon source={meta.icon} size={28} color={colors.primary} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="titleMedium" numberOfLines={1}>
            {holder.name || 'Spool holder'}
          </Text>
          <Text variant="bodySmall" numberOfLines={1} style={{ color: colors.onSurfaceVariant }}>
            {[meta.label, where, ft ? [ft.brand, ft.name].filter(Boolean).join(' ') : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        {holder.hasLoadCell && typeof weight === 'number' && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            {ble && <Icon source="bluetooth-connect" size={14} color={colors.primary} />}
            <Text variant="titleSmall">{Math.round(weight)} g</Text>
          </View>
        )}
        {online !== null && (
          <Chip
            compact
            style={{ backgroundColor: online ? colors.successContainer : colors.surfaceVariant }}
            textStyle={{ color: online ? colors.onSuccessContainer : colors.onSurfaceVariant }}
          >
            {online ? 'Online' : 'Offline'}
          </Chip>
        )}
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  listContent: { padding: 16, gap: 12, paddingBottom: 96 },
  fab: { position: 'absolute', right: 16, bottom: 16 },
  sheet: { margin: 20, padding: 20, borderRadius: 16, gap: 8 },
  card: {},
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
