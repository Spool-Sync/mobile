import { useRouter } from 'expo-router';
import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Card, Icon, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useStorageLocations } from '@/api/hooks';
import type { StorageLocation } from '@/types';
import { useAppTheme } from '@/theme';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';

export default function StorageScreen() {
  const { data, isLoading, isFetching, error, refetch } = useStorageLocations();
  const items = data ?? [];

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right']}>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator />
        </View>
      ) : items.length === 0 ? (
        <EmptyState icon="archive-outline" title="No storage locations" />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(l) => l.storageLocationId}
          renderItem={({ item }) => <StorageLocationCard item={item} />}
          contentContainerStyle={styles.listContent}
          onRefresh={() => refetch()}
          refreshing={isFetching && !isLoading}
        />
      )}
    </SafeAreaView>
  );
}

function StorageLocationCard({ item }: { item: StorageLocation }) {
  const { colors } = useAppTheme();
  const router = useRouter();
  return (
    <Card
      mode="elevated"
      style={styles.card}
      onPress={() => router.push(`/storage/${item.storageLocationId}`)}
    >
      <Card.Content style={styles.cardRow}>
        <Icon source="archive-outline" size={30} color={colors.primary} />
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
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingVertical: 8, flexGrow: 1 },
  card: { marginHorizontal: 16, marginVertical: 6 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
