import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text, useTheme } from 'react-native-paper';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

interface ScanButtonProps {
  onPress: () => void;
  scanning: boolean;
  disabled?: boolean;
}

/**
 * Big tappable NFC scan affordance. Shows a spinner while a scan session is in
 * flight (on iOS CoreNFC the OS also presents its own system scan sheet).
 */
export function ScanButton({ onPress, scanning, disabled }: ScanButtonProps): React.ReactElement {
  const theme = useTheme();
  const inactive = disabled || scanning;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Scan NFC tag"
      accessibilityState={{ disabled: inactive, busy: scanning }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.circle,
        {
          backgroundColor: theme.colors.primary,
          opacity: inactive ? 0.5 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.inner}>
        {scanning ? (
          <ActivityIndicator size="large" color={theme.colors.onPrimary} />
        ) : (
          <MaterialCommunityIcons name="nfc" size={88} color={theme.colors.onPrimary} />
        )}
        <Text
          variant="titleMedium"
          style={[styles.label, { color: theme.colors.onPrimary }]}
        >
          {scanning ? 'Scanning…' : 'Tap to scan'}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  circle: {
    width: 240,
    height: 240,
    borderRadius: 120,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  inner: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  label: { marginTop: 4 },
});
