import React from 'react';
import { Chip } from 'react-native-paper';

import type { OrderStatus } from '@/types';
import { useAppTheme } from '@/theme';

import { orderStatusLabel } from './spoolHelpers';

interface OrderStatusChipProps {
  status: OrderStatus | undefined | null;
  compact?: boolean;
  selected?: boolean;
  onPress?: () => void;
}

const ICON_BY_STATUS: Record<string, string> = {
  IN_STOCK: 'check-circle-outline',
  ORDERED: 'truck-outline',
  OUT_OF_STOCK: 'alert-circle-outline',
  TO_ORDER: 'cart-outline',
  DISCONTINUED: 'close-circle-outline',
  // Server may also use these (mirrors web frontend/src/utils/spoolStatus.js).
  REORDER_NEEDED: 'cart-outline',
  DELIVERED: 'check-circle-outline',
};

/**
 * Semantic color key per status — mirrors SPOOL_ORDER_STATUS_COLORS in the web
 * app (frontend/src/utils/spoolStatus.js), extended for the statuses the mobile
 * type declares. `null` means use Paper's default neutral chip.
 */
const COLOR_BY_STATUS: Record<string, 'success' | 'warning' | 'info' | 'error' | null> = {
  IN_STOCK: 'success',
  DELIVERED: 'success',
  ORDERED: 'info',
  TO_ORDER: 'warning',
  REORDER_NEEDED: 'warning',
  OUT_OF_STOCK: 'error',
  DISCONTINUED: null,
};

/** A Paper chip describing a spool's procurement (order) status. */
export function OrderStatusChip({ status, compact, selected, onPress }: OrderStatusChipProps) {
  const { colors } = useAppTheme();
  const icon = (status && ICON_BY_STATUS[status]) || 'help-circle-outline';
  const colorKey = (status && COLOR_BY_STATUS[status]) ?? null;

  // Tonal styling = a container background with its readable on-container text,
  // mirroring the Vuetify chips on the web. Theme-aware so it stays legible in
  // both light and dark mode. Neutral statuses use Paper's default chip.
  const tone =
    colorKey === 'success'
      ? { bg: colors.successContainer, fg: colors.onSuccessContainer }
      : colorKey === 'warning'
        ? { bg: colors.warningContainer, fg: colors.onWarningContainer }
        : colorKey === 'info'
          ? { bg: colors.infoContainer, fg: colors.onInfoContainer }
          : colorKey === 'error'
            ? { bg: colors.errorContainer, fg: colors.onErrorContainer }
            : null;

  return (
    <Chip
      compact={compact}
      icon={icon}
      selected={selected}
      onPress={onPress}
      showSelectedOverlay={!!onPress}
      style={tone ? { backgroundColor: tone.bg } : undefined}
      // Generous lineHeight + capped font scaling so larger system text isn't
      // clipped at the bottom (Paper hard-codes the variant's lineHeight).
      textStyle={{ lineHeight: undefined, ...(tone ? { color: tone.fg } : null) }}
      selectedColor={tone ? tone.fg : undefined}
    >
      {orderStatusLabel(status)}
    </Chip>
  );
}
