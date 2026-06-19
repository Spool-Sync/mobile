import { useRouter } from 'expo-router';
import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Card, Icon, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { usePrinters } from '@/api/hooks';
import type { Printer } from '@/types';
import { useAppTheme } from '@/theme';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';

export default function PrintersScreen() {
  const { data, isLoading, isFetching, error, refetch } = usePrinters();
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
        <EmptyState icon="printer-3d" title="No printers" />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(p) => p.printerId}
          renderItem={({ item }) => <PrinterCard item={item} />}
          contentContainerStyle={styles.listContent}
          onRefresh={() => refetch()}
          refreshing={isFetching && !isLoading}
        />
      )}
    </SafeAreaView>
  );
}

function PrinterCard({ item }: { item: Printer }) {
  const { colors } = useAppTheme();
  const router = useRouter();
  return (
    <Card
      mode="elevated"
      style={styles.card}
      onPress={() => router.push(`/printer/${item.printerId}`)}
    >
      <Card.Content style={styles.cardRow}>
        <Icon source="printer-3d" size={30} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="titleMedium" numberOfLines={1}>
            {item.name}
          </Text>
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            {[item.type, item.status].filter(Boolean).join(' · ') || '—'}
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
