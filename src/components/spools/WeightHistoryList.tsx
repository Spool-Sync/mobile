import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { List, Text, useTheme } from 'react-native-paper';

import type { WeightHistory } from '@/types';

import { formatDateTime, formatGrams } from './spoolHelpers';

interface WeightHistoryListProps {
  history: WeightHistory[] | undefined;
}

/**
 * A simple weight-history view: a lightweight inline bar "chart" plus a
 * chronological list of recorded datapoints (newest first).
 */
export function WeightHistoryList({ history }: WeightHistoryListProps) {
  const theme = useTheme();

  const sorted = useMemo(() => {
    if (!history) return [];
    return [...history].sort(
      (a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime(),
    );
  }, [history]);

  const maxWeight = useMemo(
    () => sorted.reduce((m, h) => Math.max(m, h.weight_g || 0), 0),
    [sorted],
  );

  if (sorted.length === 0) {
    return (
      <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        No weight history recorded yet.
      </Text>
    );
  }

  return (
    <View>
      {sorted.map((h, i) => {
        const frac = maxWeight > 0 ? (h.weight_g || 0) / maxWeight : 0;
        return (
          <View key={h.weightHistoryId ?? `${h.recordedAt}-${i}`} style={styles.row}>
            <View style={styles.rowHeader}>
              <Text variant="bodyMedium">{formatGrams(h.weight_g)}</Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {formatDateTime(h.recordedAt)}
              </Text>
            </View>
            <View style={[styles.barTrack, { backgroundColor: theme.colors.surfaceVariant }]}>
              <View
                style={[
                  styles.barFill,
                  { width: `${Math.round(frac * 100)}%`, backgroundColor: theme.colors.primary },
                ]}
              />
            </View>
            {h.source || h.note ? (
              <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {[h.source, h.note].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            {i < sorted.length - 1 ? <List.Item title="" style={styles.spacer} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    marginBottom: 12,
    gap: 4,
  },
  rowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  barTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  barFill: {
    height: 6,
    borderRadius: 3,
  },
  spacer: {
    height: 0,
    paddingVertical: 0,
  },
});
