import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, Divider, Modal, Portal, Text } from 'react-native-paper';

import type { ColorOption, OrderStatus, StorageLocation } from '@/types';
import { useAppTheme } from '@/theme';

import { ColorSwatch } from './ColorSwatch';
import { ORDER_STATUS_OPTIONS, orderStatusLabel } from './spoolHelpers';

export interface SortField {
  label: string;
  value: string;
}

export const SORT_FIELDS: SortField[] = [
  // Values are the backend's sortBy keys (GET /spools).
  { label: 'Date Added', value: 'createdAt' },
  { label: 'Weight', value: 'weight' },
  { label: 'Brand', value: 'brand' },
  { label: 'Material', value: 'material' },
  { label: 'Status', value: 'orderStatus' },
  { label: 'NFC Tag', value: 'nfcTagId' },
  { label: 'Color', value: 'hue' },
];

interface FilterSheetProps {
  visible: boolean;
  onDismiss: () => void;
  orderStatus?: OrderStatus;
  onOrderStatus: (s: OrderStatus | undefined) => void;
  material?: string;
  materials: string[];
  onMaterial: (m: string | undefined) => void;
  color?: string;
  colors: ColorOption[];
  onColor: (c: string | undefined) => void;
  locationId?: string;
  locations: StorageLocation[];
  onLocation: (id: string | undefined) => void;
  includeSpent: boolean;
  onIncludeSpent: (v: boolean) => void;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  onSort: (value: string) => void;
  onClearAll: () => void;
}

/** Count of active filters — drives the badge on the filter button. */
export function activeFilterCount(p: {
  orderStatus?: OrderStatus;
  material?: string;
  color?: string;
  locationId?: string;
  includeSpent: boolean;
}): number {
  return (
    (p.orderStatus ? 1 : 0) +
    (p.material ? 1 : 0) +
    (p.color ? 1 : 0) +
    (p.locationId ? 1 : 0) +
    (p.includeSpent ? 1 : 0)
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useAppTheme();
  return (
    <View style={styles.section}>
      <Text variant="labelLarge" style={[styles.sectionTitle, { color: theme.colors.primary }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Bottom sheet holding all spool filters plus sort options. */
export function FilterSheet({
  visible,
  onDismiss,
  orderStatus,
  onOrderStatus,
  material,
  materials,
  onMaterial,
  color,
  colors,
  onColor,
  locationId,
  locations,
  onLocation,
  includeSpent,
  onIncludeSpent,
  sortBy,
  sortOrder,
  onSort,
  onClearAll,
}: FilterSheetProps) {
  const theme = useAppTheme();

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onDismiss}
        style={styles.wrapper}
        contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.elevation.level2 }]}
      >
        <View style={styles.grabber} />
        <View style={styles.header}>
          <Text variant="titleLarge" style={styles.headerTitle}>
            Filter &amp; Sort
          </Text>
          <Button compact onPress={onClearAll}>
            Clear all
          </Button>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          <Section title="SORT BY">
            <View style={styles.wrap}>
              {SORT_FIELDS.map((f) => {
                const selected = sortBy === f.value;
                return (
                  <Chip
                    key={f.value}
                    selected={selected}
                    showSelectedOverlay
                    icon={selected ? (sortOrder === 'asc' ? 'arrow-up' : 'arrow-down') : undefined}
                    onPress={() => onSort(f.value)}
                  >
                    {f.label}
                  </Chip>
                );
              })}
            </View>
          </Section>

          {ORDER_STATUS_OPTIONS.length > 0 ? (
            <Section title="STATUS">
              <View style={styles.wrap}>
                {ORDER_STATUS_OPTIONS.map((s) => (
                  <Chip
                    key={s}
                    selected={s === orderStatus}
                    showSelectedOverlay
                    onPress={() => onOrderStatus(s === orderStatus ? undefined : s)}
                  >
                    {orderStatusLabel(s)}
                  </Chip>
                ))}
              </View>
            </Section>
          ) : null}

          {materials.length > 0 ? (
            <Section title="MATERIAL">
              <View style={styles.wrap}>
                {materials.map((m) => (
                  <Chip
                    key={m}
                    selected={m === material}
                    showSelectedOverlay
                    onPress={() => onMaterial(m === material ? undefined : m)}
                  >
                    {m}
                  </Chip>
                ))}
              </View>
            </Section>
          ) : null}

          {colors.length > 0 ? (
            <Section title="COLOR">
              <View style={styles.colorGrid}>
                {colors.map((c) => {
                  const selected = c.color === color;
                  return (
                    <Pressable
                      key={c.color}
                      onPress={() => onColor(selected ? undefined : c.color)}
                      style={[
                        styles.colorWrap,
                        selected && { borderColor: theme.colors.primary },
                      ]}
                      accessibilityLabel={c.color}
                    >
                      <ColorSwatch colorHex={c.colorHex} size={30} />
                    </Pressable>
                  );
                })}
              </View>
            </Section>
          ) : null}

          {locations.length > 0 ? (
            <Section title="LOCATION">
              <View style={styles.wrap}>
                {locations.map((l) => (
                  <Chip
                    key={l.storageLocationId}
                    selected={l.storageLocationId === locationId}
                    showSelectedOverlay
                    onPress={() =>
                      onLocation(l.storageLocationId === locationId ? undefined : l.storageLocationId)
                    }
                  >
                    {l.name || 'Location'}
                  </Chip>
                ))}
              </View>
            </Section>
          ) : null}

          <Section title="OTHER">
            <View style={styles.wrap}>
              <Chip
                icon={includeSpent ? 'eye' : 'eye-off-outline'}
                selected={includeSpent}
                showSelectedOverlay
                onPress={() => onIncludeSpent(!includeSpent)}
              >
                Include spent
              </Chip>
            </View>
          </Section>
        </ScrollView>

        <Divider />
        <View style={styles.footer}>
          <Button mode="contained" onPress={onDismiss}>
            Done
          </Button>
        </View>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  // Push the sheet to the bottom of the screen (Paper centers content by default).
  wrapper: {
    justifyContent: 'flex-end',
    margin: 0,
  },
  sheet: {
    width: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    maxHeight: '88%',
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(127,127,127,0.4)',
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 8,
    paddingBottom: 4,
  },
  headerTitle: { fontWeight: '700' },
  scroll: { flexGrow: 0 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 16 },
  section: { marginTop: 16 },
  sectionTitle: { marginBottom: 8, letterSpacing: 0.5 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  colorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  colorWrap: {
    borderRadius: 19,
    borderWidth: 2,
    borderColor: 'transparent',
    padding: 2,
  },
  footer: { padding: 16 },
});
