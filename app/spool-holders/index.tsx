import { useRouter } from 'expo-router';
import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Card, Chip, Icon, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isScaleOnline, useSpoolHolders } from '@/api/hooks';
import type { SpoolHolder } from '@/types';
import { useAppTheme } from '@/theme';
import { EmptyState, ErrorState, SpoolListSkeleton } from '@/components/spools/StateViews';
import { assignmentMeta } from '@/components/spoolHolders/assignmentType';
import { usePullRefresh } from '@/lib/usePullRefresh';

/** All spool holders (web: /spool-holders). */
export default function SpoolHoldersListScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch } = useSpoolHolders();
  const pull = usePullRefresh(refetch);
  const items = data ?? [];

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
          description="Spool holders are printer slots, storage spots and ingest points."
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
    </SafeAreaView>
  );
}

function HolderCard({ holder, onPress }: { holder: SpoolHolder; onPress: () => void }) {
  const { colors } = useAppTheme();
  const meta = assignmentMeta(holder.assignmentType, colors);
  const online = holder.esp32Device ? isScaleOnline({ ...holder, hasLoadCell: true }) : null;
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
        {holder.hasLoadCell && typeof holder.currentWeight_g === 'number' && (
          <Text variant="titleSmall">{Math.round(holder.currentWeight_g)} g</Text>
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
  listContent: { padding: 16, gap: 12 },
  card: {},
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
