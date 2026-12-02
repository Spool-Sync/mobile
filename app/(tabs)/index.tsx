import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Icon, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { usePrinters, useSpools } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { PrinterCard } from '@/components/printers/PrinterCard';
import { useAppTheme } from '@/theme';

export default function HomeScreen() {
  const router = useRouter();
  const theme = useAppTheme();

  // Counts come from list totals (pageSize 1 — we only need `total`).
  const active = useSpools({ includeSpent: false, page: 1, pageSize: 1 });
  const lowStock = useSpools({ orderStatus: 'REORDER_NEEDED', page: 1, pageSize: 1 });
  const printers = usePrinters();
  // Standalone mode has no printers: the overview shows the inventory only.
  const standalone = useAuth().mode === 'standalone';

  const printerList = printers.data ?? [];
  const printingNow = printerList.filter((p) => p.status?.toUpperCase() === 'PRINTING').length;

  const allStats = [
    {
      label: 'Active Spools',
      value: active.data?.total,
      icon: 'circle-slice-8',
      loading: active.isLoading,
      onPress: () => router.navigate('/(tabs)/spools'),
    },
    {
      label: 'Printers',
      value: printerList.length,
      icon: 'printer-3d',
      loading: printers.isLoading,
      onPress: () => router.navigate('/(tabs)/printers'),
    },
    {
      label: 'Printing Now',
      value: printingNow,
      icon: 'printer-3d-nozzle',
      loading: printers.isLoading,
      onPress: () => router.navigate('/(tabs)/printers'),
    },
    {
      label: 'Low Stock',
      value: lowStock.data?.total,
      icon: 'alert-outline',
      loading: lowStock.isLoading,
      // Land on Spools pre-filtered to the low-stock (reorder-needed) status.
      onPress: () => router.navigate('/(tabs)/spools?status=REORDER_NEEDED'),
    },
  ];

  const stats = standalone ? allStats.filter((s) => !s.icon.startsWith('printer')) : allStats;

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="headlineMedium" style={styles.heading}>
          Overview
        </Text>

        <View style={styles.grid}>
          {stats.map((s) => (
            <Card key={s.label} mode="elevated" style={styles.statCard} onPress={s.onPress}>
              <Card.Content style={styles.statContent}>
                <View style={[styles.statIcon, { backgroundColor: theme.colors.primaryContainer }]}>
                  <Icon source={s.icon} size={22} color={theme.colors.primary} />
                </View>
                {s.loading ? (
                  <ActivityIndicator style={styles.statValue} />
                ) : (
                  <Text variant="headlineSmall" style={styles.statValue}>
                    {s.value ?? '—'}
                  </Text>
                )}
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {s.label}
                </Text>
              </Card.Content>
            </Card>
          ))}
        </View>

        {standalone ? (
          <Card mode="outlined" style={{ marginTop: 12 }} onPress={() => router.push('/settings')}>
            <Card.Title
              title="Standalone mode"
              subtitle="Your inventory is kept on this phone"
              left={(props) => <Icon {...props} source="cellphone" />}
            />
          </Card>
        ) : null}

        {standalone ? null : (
        <>
        <View style={styles.sectionHeader}>
          <Text variant="titleMedium">Printers</Text>
          <Button compact onPress={() => router.navigate('/(tabs)/printers')}>
            See all
          </Button>
        </View>

        {printers.isLoading ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : printerList.length === 0 ? (
          <Text style={{ color: theme.colors.onSurfaceVariant, paddingHorizontal: 16 }}>
            No printers yet.
          </Text>
        ) : (
          printerList
            .slice(0, 5)
            .map((p) => (
              <PrinterCard
                key={p.printerId}
                printer={p}
                onPress={() => router.push(`/printer/${p.printerId}`)}
              />
            ))
        )}
        </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  heading: { fontWeight: '700', marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  statCard: { width: '48%', marginBottom: 12 },
  statContent: { alignItems: 'flex-start', gap: 6, paddingVertical: 14 },
  statIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  statValue: { fontWeight: '700', alignSelf: 'flex-start' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
    marginBottom: 4,
  },
  printerCard: { marginVertical: 6 },
  printerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
});
