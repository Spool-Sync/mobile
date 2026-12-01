import { useRouter } from 'expo-router';
import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useFirmwareUpdates, usePrinters } from '@/api/hooks';
import { PrinterCard } from '@/components/printers/PrinterCard';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';
import { usePullRefresh } from '@/lib/usePullRefresh';

export default function PrintersScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch } = usePrinters();
  const pull = usePullRefresh(refetch);
  // Firmware badges, keyed by printerId. Non-blocking: a failure just hides badges.
  const { data: firmwareUpdates } = useFirmwareUpdates();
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
          renderItem={({ item }) => (
            <PrinterCard
              printer={item}
              updateAvailable={firmwareUpdates?.[item.printerId]?.updateAvailable ?? false}
              onPress={() => router.push(`/printer/${item.printerId}`)}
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

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingVertical: 8, flexGrow: 1 },
});
