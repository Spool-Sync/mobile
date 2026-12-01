import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Card, Icon, Text } from 'react-native-paper';

import type { Spool } from '@/types';
import { useAppTheme } from '@/theme';

import { SpoolAssignSheet, type AssignMode } from './SpoolAssignSheet';
import { nfcTagFormatIcon } from '@/lib/nfcTagFormat';
import { formatGrams, remainingFraction, safeColorHex, spoolTitle } from './spoolHelpers';

interface SpoolCardProps {
  spool: Spool;
  onPress?: () => void;
}

const THRESHOLD = 44; // px of drag to commit a direction

/**
 * Spool list row, styled to match the web app: square color swatch, filament
 * name + "brand · material", remaining weight, and a filament-colored progress
 * line along the bottom. Long-press to reveal a hint overlay, then drag up
 * (printer tool) / down (storage section) to assign the spool.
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

  // active = hold recognized; dir = -1 up / 1 down / 0 neutral (UI-thread state).
  const active = useSharedValue(0);
  const dir = useSharedValue(0);

  const drag = Gesture.Pan()
    .activateAfterLongPress(300)
    .onStart(() => {
      active.value = withTiming(1, { duration: 120 });
    })
    .onUpdate((e) => {
      dir.value = e.translationY < -THRESHOLD ? -1 : e.translationY > THRESHOLD ? 1 : 0;
    })
    .onEnd((e) => {
      if (e.translationY < -THRESHOLD) runOnJS(setAssignMode)('printer');
      else if (e.translationY > THRESHOLD) runOnJS(setAssignMode)('storage');
    })
    .onFinalize(() => {
      active.value = withTiming(0, { duration: 150 });
      dir.value = 0;
    });

  const overlayStyle = useAnimatedStyle(() => ({ opacity: active.value }));
  const upStyle = useAnimatedStyle(() => ({ opacity: dir.value === -1 ? 1 : 0.45 }));
  const downStyle = useAnimatedStyle(() => ({ opacity: dir.value === 1 ? 1 : 0.45 }));

  return (
    <>
      <GestureDetector gesture={drag}>
        <View style={styles.wrapper}>
          <Card mode="elevated" style={styles.card} onPress={onPress}>
            {/* Inner clip keeps the bottom progress bar inside the rounded corners
                without putting overflow:hidden on the Surface (which clips its shadow). */}
            <View style={styles.clip}>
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
                {isLinked ? <Icon source={nfcTagFormatIcon(spool.nfcTagFormat)} size={20} color={theme.colors.primary} /> : null}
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
            </View>
          </Card>

          {/* Hold-to-assign hint overlay (drag up = printer, down = storage). */}
          <Animated.View style={[styles.overlay, overlayStyle]} pointerEvents="none">
            <Animated.View style={[styles.hint, upStyle]}>
              <Icon source="arrow-up-bold" size={18} color="#fff" />
              <Icon source="printer-3d-nozzle" size={20} color="#fff" />
              <Text style={styles.hintText}>Assign to printer</Text>
            </Animated.View>
            <Animated.View style={[styles.hint, downStyle]}>
              <Icon source="arrow-down-bold" size={18} color="#fff" />
              <Icon source="archive-arrow-down-outline" size={20} color="#fff" />
              <Text style={styles.hintText}>Place in storage</Text>
            </Animated.View>
          </Animated.View>
        </View>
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
  wrapper: {
    marginHorizontal: 16,
    marginVertical: 6,
  },
  card: {},
  clip: {
    borderRadius: 12,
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
  overlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.74)',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 8,
  },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hintText: {
    color: '#fff',
    fontWeight: '600',
  },
});

export const SpoolCard = React.memo(SpoolCardComponent);
