import React, { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Card,
  Icon,
  SegmentedButtons,
  Text,
  useTheme,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useFilamentTypes, usePrinters, useStorageLocations } from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { FilamentType, Printer, StorageLocation } from '@/types';
import { ColorSwatch } from '@/components/spools/ColorSwatch';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';

type Section = 'filaments' | 'printers' | 'locations';

export default function InventoryScreen() {
  const [section, setSection] = useState<Section>('filaments');

  const filamentTypes = useFilamentTypes();
  const printers = usePrinters();
  const locations = useStorageLocations();

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
      <View style={styles.segmentWrap}>
        <SegmentedButtons
          value={section}
          onValueChange={(v) => setSection(v as Section)}
          buttons={[
            { value: 'filaments', label: 'Filaments', icon: 'cube-outline' },
            { value: 'printers', label: 'Printers', icon: 'printer-3d' },
            { value: 'locations', label: 'Storage', icon: 'archive-outline' },
          ]}
        />
      </View>

      {section === 'filaments' ? (
        <BrowseList
          query={filamentTypes}
          keyExtractor={(f: FilamentType) => f.filamentTypeId}
          emptyTitle="No filament types"
          emptyIcon="cube-outline"
          renderItem={(f: FilamentType) => <FilamentTypeCard item={f} />}
        />
      ) : null}

      {section === 'printers' ? (
        <BrowseList
          query={printers}
          keyExtractor={(p: Printer) => p.printerId}
          emptyTitle="No printers"
          emptyIcon="printer-3d"
          renderItem={(p: Printer) => <PrinterCard item={p} />}
        />
      ) : null}

      {section === 'locations' ? (
        <BrowseList
          query={locations}
          keyExtractor={(l: StorageLocation) => l.storageLocationId}
          emptyTitle="No storage locations"
          emptyIcon="archive-outline"
          renderItem={(l: StorageLocation) => <StorageLocationCard item={l} />}
        />
      ) : null}
    </SafeAreaView>
  );
}

interface QueryLike<T> {
  data?: T[];
  isLoading: boolean;
  isFetching: boolean;
  error: ApiError | null;
  refetch: () => unknown;
}

interface BrowseListProps<T> {
  query: QueryLike<T>;
  keyExtractor: (item: T) => string;
  renderItem: (item: T) => React.ReactElement;
  emptyTitle: string;
  emptyIcon: string;
}

function BrowseList<T>({ query, keyExtractor, renderItem, emptyTitle, emptyIcon }: BrowseListProps<T>) {
  const items = query.data ?? [];

  if (query.error) {
    return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  }
  if (query.isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
      </View>
    );
  }
  if (items.length === 0) {
    return <EmptyState icon={emptyIcon} title={emptyTitle} />;
  }

  return (
    <FlatList
      data={items}
      keyExtractor={keyExtractor}
      renderItem={({ item }) => renderItem(item)}
      contentContainerStyle={styles.listContent}
      onRefresh={() => query.refetch()}
      refreshing={query.isFetching && !query.isLoading}
    />
  );
}

function FilamentTypeCard({ item }: { item: FilamentType }) {
  const theme = useTheme();
  const subtitle = [item.material, item.color, item.diameter_mm ? `${item.diameter_mm} mm` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.cardRow}>
        <ColorSwatch colorHex={item.colorHex} size={36} />
        <View style={{ flex: 1 }}>
          <Text variant="titleMedium" numberOfLines={1}>
            {[item.brand, item.name].filter(Boolean).join(' ') || item.material}
          </Text>
          {subtitle ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {item.custom ? <Icon source="pencil-outline" size={18} color={theme.colors.onSurfaceVariant} /> : null}
      </Card.Content>
    </Card>
  );
}

function PrinterCard({ item }: { item: Printer }) {
  const theme = useTheme();
  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.cardRow}>
        <Icon source="printer-3d" size={30} color={theme.colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="titleMedium" numberOfLines={1}>
            {item.name}
          </Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {[item.type, item.status].filter(Boolean).join(' · ') || '—'}
          </Text>
        </View>
      </Card.Content>
    </Card>
  );
}

function StorageLocationCard({ item }: { item: StorageLocation }) {
  const theme = useTheme();
  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.cardRow}>
        <Icon source="archive-outline" size={30} color={theme.colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="titleMedium" numberOfLines={1}>
            {item.name || item.storageLocationId}
          </Text>
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  segmentWrap: {
    padding: 12,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingVertical: 8,
    flexGrow: 1,
  },
  card: {
    marginHorizontal: 16,
    marginVertical: 6,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
