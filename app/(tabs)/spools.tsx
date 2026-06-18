import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  Chip,
  Divider,
  IconButton,
  Menu,
  Searchbar,
  Text,
  useTheme,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSpoolFilters, useSpools } from '@/api/hooks';
import type { OrderStatus, Spool, SpoolListParams } from '@/types';
import { SpoolCard } from '@/components/spools/SpoolCard';
import { EmptyState, ErrorState, SpoolListSkeleton } from '@/components/spools/StateViews';
import { ORDER_STATUS_OPTIONS, orderStatusLabel } from '@/components/spools/spoolHelpers';

const PAGE_SIZE = 20;

interface SortOption {
  label: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
}

const SORT_OPTIONS: SortOption[] = [
  { label: 'Newest first', sortBy: 'dateAdded', sortOrder: 'desc' },
  { label: 'Oldest first', sortBy: 'dateAdded', sortOrder: 'asc' },
  { label: 'Weight: high to low', sortBy: 'currentWeight_g', sortOrder: 'desc' },
  { label: 'Weight: low to high', sortBy: 'currentWeight_g', sortOrder: 'asc' },
];

export default function SpoolsScreen() {
  const router = useRouter();
  const theme = useTheme();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [material, setMaterial] = useState<string | undefined>();
  const [color, setColor] = useState<string | undefined>();
  const [orderStatus, setOrderStatus] = useState<OrderStatus | undefined>();
  const [includeSpent, setIncludeSpent] = useState(false);
  const [sortIndex, setSortIndex] = useState(0);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  // Accumulated page count for infinite scroll. We always request page 1..N in
  // a single call by growing pageSize, which keeps useSpools (a plain query)
  // simple while still supporting "load more".
  const [page, setPage] = useState(1);

  // Debounce search input so we don't refetch on every keystroke.
  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const sort = SORT_OPTIONS[sortIndex];

  const params: SpoolListParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      material,
      color,
      orderStatus,
      includeSpent,
      page: 1,
      pageSize: PAGE_SIZE * page,
      sortBy: sort.sortBy,
      sortOrder: sort.sortOrder,
    }),
    [debouncedSearch, material, color, orderStatus, includeSpent, page, sort],
  );

  const { data, isLoading, isFetching, error, refetch } = useSpools(params);
  const filters = useSpoolFilters();

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const hasMore = items.length < total;

  const resetPageAnd = (fn: () => void) => {
    fn();
    setPage(1);
  };

  const renderItem = ({ item }: { item: Spool }) => (
    <SpoolCard spool={item} onPress={() => router.push(`/spool/${item.spoolId}`)} />
  );

  const materials = filters.data?.materials ?? [];
  const colors = filters.data?.colors ?? [];

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
      <View style={styles.searchWrap}>
        <Searchbar
          placeholder="Search spools"
          value={search}
          onChangeText={setSearch}
          style={styles.searchbar}
        />
        <Menu
          visible={sortMenuOpen}
          onDismiss={() => setSortMenuOpen(false)}
          anchor={
            <IconButton
              icon="sort"
              mode="contained-tonal"
              onPress={() => setSortMenuOpen(true)}
              accessibilityLabel="Sort spools"
            />
          }
        >
          {SORT_OPTIONS.map((opt, i) => (
            <Menu.Item
              key={opt.label}
              title={opt.label}
              leadingIcon={i === sortIndex ? 'check' : undefined}
              onPress={() => {
                resetPageAnd(() => setSortIndex(i));
                setSortMenuOpen(false);
              }}
            />
          ))}
        </Menu>
      </View>

      <FilterBar
        orderStatus={orderStatus}
        onOrderStatus={(s) => resetPageAnd(() => setOrderStatus(s))}
        material={material}
        materials={materials}
        onMaterial={(m) => resetPageAnd(() => setMaterial(m))}
        color={color}
        colors={colors}
        onColor={(c) => resetPageAnd(() => setColor(c))}
        includeSpent={includeSpent}
        onIncludeSpent={(v) => resetPageAnd(() => setIncludeSpent(v))}
      />

      <Divider />

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <SpoolListSkeleton />
      ) : items.length === 0 ? (
        <EmptyState
          icon="cube-outline"
          title="No spools found"
          description={
            debouncedSearch || material || color || orderStatus
              ? 'Try clearing some filters.'
              : 'Scan a tag or add a spool to get started.'
          }
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(s) => s.spoolId}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          onRefresh={() => refetch()}
          refreshing={isFetching && !isLoading}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (hasMore && !isFetching) setPage((p) => p + 1);
          }}
          ListHeaderComponent={
            <Text variant="bodySmall" style={[styles.count, { color: theme.colors.onSurfaceVariant }]}>
              {total} spool{total === 1 ? '' : 's'}
            </Text>
          }
          ListFooterComponent={
            hasMore ? (
              <Text variant="bodySmall" style={[styles.count, { color: theme.colors.onSurfaceVariant }]}>
                {isFetching ? 'Loading more…' : ''}
              </Text>
            ) : null
          }
        />
      )}
    </SafeAreaView>
  );
}

interface FilterBarProps {
  orderStatus?: OrderStatus;
  onOrderStatus: (s: OrderStatus | undefined) => void;
  material?: string;
  materials: string[];
  onMaterial: (m: string | undefined) => void;
  color?: string;
  colors: string[];
  onColor: (c: string | undefined) => void;
  includeSpent: boolean;
  onIncludeSpent: (v: boolean) => void;
}

function FilterBar({
  orderStatus,
  onOrderStatus,
  material,
  materials,
  onMaterial,
  color,
  colors,
  onColor,
  includeSpent,
  onIncludeSpent,
}: FilterBarProps) {
  const [statusMenu, setStatusMenu] = useState(false);
  const [materialMenu, setMaterialMenu] = useState(false);
  const [colorMenu, setColorMenu] = useState(false);

  return (
    <FlatList
      horizontal
      showsHorizontalScrollIndicator={false}
      data={[0]}
      keyExtractor={() => 'filters'}
      contentContainerStyle={styles.filterRow}
      renderItem={() => (
        <View style={styles.filterChips}>
          <Menu
            visible={statusMenu}
            onDismiss={() => setStatusMenu(false)}
            anchor={
              <Chip
                icon="filter-variant"
                selected={!!orderStatus}
                onPress={() => setStatusMenu(true)}
                onClose={orderStatus ? () => onOrderStatus(undefined) : undefined}
              >
                {orderStatus ? orderStatusLabel(orderStatus) : 'Status'}
              </Chip>
            }
          >
            {ORDER_STATUS_OPTIONS.map((s) => (
              <Menu.Item
                key={s}
                title={orderStatusLabel(s)}
                leadingIcon={s === orderStatus ? 'check' : undefined}
                onPress={() => {
                  onOrderStatus(s === orderStatus ? undefined : s);
                  setStatusMenu(false);
                }}
              />
            ))}
          </Menu>

          {materials.length > 0 ? (
            <Menu
              visible={materialMenu}
              onDismiss={() => setMaterialMenu(false)}
              anchor={
                <Chip
                  icon="cube-outline"
                  selected={!!material}
                  onPress={() => setMaterialMenu(true)}
                  onClose={material ? () => onMaterial(undefined) : undefined}
                >
                  {material ?? 'Material'}
                </Chip>
              }
            >
              {materials.map((m) => (
                <Menu.Item
                  key={m}
                  title={m}
                  leadingIcon={m === material ? 'check' : undefined}
                  onPress={() => {
                    onMaterial(m === material ? undefined : m);
                    setMaterialMenu(false);
                  }}
                />
              ))}
            </Menu>
          ) : null}

          {colors.length > 0 ? (
            <Menu
              visible={colorMenu}
              onDismiss={() => setColorMenu(false)}
              anchor={
                <Chip
                  icon="palette-outline"
                  selected={!!color}
                  onPress={() => setColorMenu(true)}
                  onClose={color ? () => onColor(undefined) : undefined}
                >
                  {color ?? 'Color'}
                </Chip>
              }
            >
              {colors.map((c) => (
                <Menu.Item
                  key={c}
                  title={c}
                  leadingIcon={c === color ? 'check' : undefined}
                  onPress={() => {
                    onColor(c === color ? undefined : c);
                    setColorMenu(false);
                  }}
                />
              ))}
            </Menu>
          ) : null}

          <Chip
            icon={includeSpent ? 'eye' : 'eye-off-outline'}
            selected={includeSpent}
            onPress={() => onIncludeSpent(!includeSpent)}
          >
            Spent
          </Chip>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 8,
  },
  searchbar: {
    flex: 1,
  },
  filterRow: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterChips: {
    flexDirection: 'row',
    gap: 8,
  },
  listContent: {
    paddingVertical: 8,
    flexGrow: 1,
  },
  count: {
    marginHorizontal: 16,
    marginBottom: 4,
  },
});
