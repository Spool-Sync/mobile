import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { Card, Icon, Text } from 'react-native-paper';

import type { Spool } from '@/types';
import { useAppTheme } from '@/theme';

import { SpoolAssignSheet, type AssignMode } from './SpoolAssignSheet';
import { formatGrams, remainingFraction, safeColorHex, spoolTitle } from './spoolHelpers';

interface SpoolCardProps {
  spool: Spool;
  onPress?: () => void;
}

/**
 * Spool list row, styled to match the web app: square color swatch, filament
 * name + "brand · material", remaining weight, and a filament-colored progress
 * line along the bottom. Long-press then drag up (printer) / down (storage) to
 * assign the spool.
 */
function SpoolCardComponent({ spool, onPress }: SpoolCardProps) {
  const theme = useAppTheme();
  const ft = spool.filamentType;
  const frac = remainingFraction(spool);
  const isLinked = !!spool.nfcTagId;
  const isSpent = spool.status === 'SPENT';
  const swatchColor = safeColorHex(ft?.colorHex);

  const title = ft?.name || ft?.material || spoolTitle(spool);
  const subtitle = [ft?.brand, ft?.material].filter(Boolean).join(' · ');

  const [assignMode, setAssignMode] = useState<AssignMode>(null);

  // Long-press, then drag up = printer tool, drag down = storage section.
  const drag = Gesture.Pan()
    .activateAfterLongPress(300)
    .onEnd((e) => {
      if (e.translationY < -40) runOnJS(setAssignMode)('printer');
      else if (e.translationY > 40) runOnJS(setAssignMode)('storage');
    });

  return (
    <>
      <GestureDetector gesture={drag}>
        <Card mode="elevated" style={styles.card} onPress={onPress}>
          <View style={styles.row}>
            <View
              style={[
                styles.swatch,
                { backgroundColor: swatchColor, borderColor: theme.colors.outlineVariant },
              ]}
            />
            <View style={styles.body}>
              <Text variant="titleMedium" numberOfLines={1} style={styles.title}>
                {title}
              </Text>
              {subtitle ? (
                <Text
                  variant="bodySmall"
                  numberOfLines={1}
                  style={{ color: theme.colors.onSurfaceVariant }}
                >
                  {subtitle}
                </Text>
              ) : null}
              <Text
                variant="bodySmall"
                style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
              >
                {isSpent ? 'Spent' : `${formatGrams(spool.currentWeight_g)} remaining`}
              </Text>
            </View>
            {isLinked ? <Icon source="nfc" size={20} color={theme.colors.primary} /> : null}
          </View>

          {frac != null ? (
            <View style={[styles.track, { backgroundColor: theme.colors.surfaceVariant }]}>
              <View
                style={[
                  styles.fill,
                  { width: `${Math.round(frac * 100)}%`, backgroundColor: swatchColor },
                ]}
              />
            </View>
          ) : null}
        </Card>
      </GestureDetector>

      <SpoolAssignSheet
        spoolId={spool.spoolId}
        mode={assignMode}
        onDismiss={() => setAssignMode(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginVertical: 6,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
  },
  swatch: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
  },
  body: {
    flex: 1,
  },
  title: {
    fontWeight: '700',
  },
  track: {
    height: 4,
    width: '100%',
  },
  fill: {
    height: '100%',
  },
});

export const SpoolCard = React.memo(SpoolCardComponent);
