import React from 'react';
import { Chip } from 'react-native-paper';

import type { OrderStatus } from '@/types';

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
};

/** A Paper chip describing a spool's procurement (order) status. */
export function OrderStatusChip({ status, compact, selected, onPress }: OrderStatusChipProps) {
  const icon = (status && ICON_BY_STATUS[status]) || 'help-circle-outline';
  return (
    <Chip
      compact={compact}
      icon={icon}
      selected={selected}
      onPress={onPress}
      showSelectedOverlay={!!onPress}
    >
      {orderStatusLabel(status)}
    </Chip>
  );
}
