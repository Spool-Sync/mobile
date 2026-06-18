import React from 'react';
import { View, type ViewStyle } from 'react-native';
import { useTheme } from 'react-native-paper';

import { safeColorHex } from './spoolHelpers';

interface ColorSwatchProps {
  colorHex?: string | null;
  size?: number;
  style?: ViewStyle;
}

/** A small circular color chip rendered from a filament's colorHex. */
export function ColorSwatch({ colorHex, size = 28, style }: ColorSwatchProps) {
  const theme = useTheme();
  const color = safeColorHex(colorHex);
  return (
    <View
      accessibilityLabel="Filament color"
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          borderWidth: 1,
          borderColor: theme.colors.outlineVariant,
        },
        style,
      ]}
    />
  );
}
