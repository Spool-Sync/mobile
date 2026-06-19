import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Chip, Icon, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { usePrinters, useSpools } from '@/api/hooks';
import type { Printer } from '@/types';
import { useAppTheme, type AppTheme } from '@/theme';

// Printer status → chip tone, mirroring the web dashboard.
function statusTone(theme: AppTheme, status: string): { bg: string; fg: string; dot: string } {
  const s = status?.toUpperCase();
  if (s === 'PRINTING' || s === 'OPERATIONAL')
    return { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer, dot: theme.colors.success };
  if (s === 'ERROR' || s === 'OFFLINE')
    return { bg: theme.colors.errorContainer, fg: theme.colors.onErrorContainer, dot: theme.colors.error };
  return { bg: theme.colors.surfaceVariant, fg: theme.colors.onSurfaceVariant, dot: theme.colors.onSurfaceVariant };
}

export default function HomeScreen() {
  const router = useRouter();
  const theme = useAppTheme();

  // Counts come from list totals (pageSize 1 — we only need `total`).
  const active = useSpools({ includeSpent: false, page: 1, pageSize: 1 });
  const lowStock = useSpools({ orderStatus: 'REORDER_NEEDED', page: 1, pageSize: 1 });
  const printers = usePrinters();

  const printerList = printers.data ?? [];
  const printingNow = printerList.filter((p) => p.status?.toUpperCase() === 'PRINTING').length;

  const stats = [
    { label: 'Active Spools', value: active.data?.total, icon: 'circle-slice-8', loading: active.isLoading },
    { label: 'Printers', value: printerList.length, icon: 'printer-3d', loading: printers.isLoading },
    { label: 'Printing Now', value: printingNow, icon: 'printer-3d-nozzle', loading: printers.isLoading },
    { label: 'Low Stock', value: lowStock.data?.total, icon: 'alert-outline', loading: lowStock.isLoading },
  ];

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="headlineMedium" style={styles.heading}>
          Overview
        </Text>

        <View style={styles.grid}>
          {stats.map((s) => (
            <Card key={s.label} mode="elevated" style={styles.statCard}>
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
          printerList.slice(0, 5).map((p) => <PrinterRow key={p.printerId} printer={p} />)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function PrinterRow({ printer }: { printer: Printer }) {
  const theme = useAppTheme();
  const tone = statusTone(theme, printer.status);
  return (
    <Card mode="elevated" style={styles.printerCard}>
      <Card.Content style={styles.printerRow}>
        <Icon source="printer-3d" size={28} color={theme.colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="titleSmall" numberOfLines={1}>
            {printer.name}
          </Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} numberOfLines={1}>
            {printer.type || '—'}
          </Text>
        </View>
        <Chip
          compact
          style={{ backgroundColor: tone.bg }}
          textStyle={{ color: tone.fg }}
        >
          {printer.status || 'Unknown'}
        </Chip>
      </Card.Content>
    </Card>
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
