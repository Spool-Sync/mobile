import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Icon, ProgressBar, Text, useTheme } from 'react-native-paper';

import type { Spool } from '@/types';

import { ColorSwatch } from './ColorSwatch';
import { OrderStatusChip } from './OrderStatusChip';
import { formatGrams, remainingFraction, spoolTitle } from './spoolHelpers';

interface SpoolCardProps {
  spool: Spool;
  onPress?: () => void;
}

/**
 * A list row card for a spool: brand/name/material, color swatch, weight with
 * progress bar, order-status chip, and an NFC-linked indicator.
 */
function SpoolCardComponent({ spool, onPress }: SpoolCardProps) {
  const theme = useTheme();
  const ft = spool.filamentType;
  const title = spoolTitle(spool);
  const frac = remainingFraction(spool);
  const isSpent = spool.status === 'SPENT';
  const isLinked = !!spool.nfcTagId;

  const subtitleParts = [ft?.material, ft?.color].filter(Boolean) as string[];
  const subtitle = subtitleParts.join(' · ');

  return (
    <Card mode="elevated" style={styles.card} onPress={onPress}>
      <Card.Content>
        <View style={styles.headerRow}>
          <ColorSwatch colorHex={ft?.colorHex} size={36} />
          <View style={styles.titleBlock}>
            <Text variant="titleMedium" numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {isLinked ? (
            <Icon source="nfc" size={20} color={theme.colors.primary} />
          ) : null}
        </View>

        <View style={styles.weightRow}>
          <Text variant="bodyMedium">
            {formatGrams(spool.currentWeight_g)} / {formatGrams(spool.initialWeight_g)}
          </Text>
          {frac != null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {Math.round(frac * 100)}%
            </Text>
          ) : null}
        </View>
        {frac != null ? (
          <ProgressBar
            progress={frac}
            color={isSpent ? theme.colors.error : theme.colors.primary}
            style={styles.progress}
          />
        ) : null}

        <View style={styles.footerRow}>
          <OrderStatusChip status={spool.orderStatus} compact />
          {isSpent ? (
            <Text variant="labelSmall" style={{ color: theme.colors.error }}>
              SPENT
            </Text>
          ) : null}
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginVertical: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  titleBlock: {
    flex: 1,
  },
  weightRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  progress: {
    height: 6,
    borderRadius: 3,
    marginTop: 6,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
});

export const SpoolCard = React.memo(SpoolCardComponent);
