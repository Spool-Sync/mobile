import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  Badge,
  Divider,
  IconButton,
  Searchbar,
  Snackbar,
  Text,
  useTheme,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSpoolFilters, useSpools } from '@/api/hooks';
import type { OrderStatus, Spool, SpoolListParams } from '@/types';
import { useSpoolScan } from '@/components/scan/useSpoolScan';
import { FilterSheet, activeFilterCount } from '@/components/spools/FilterSheet';
import { SpoolCard } from '@/components/spools/SpoolCard';
import { EmptyState, ErrorState, SpoolListSkeleton } from '@/components/spools/StateViews';
import { usePullRefresh } from '@/lib/usePullRefresh';

const PAGE_SIZE = 20;

export default function SpoolsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const scan = useSpoolScan();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [material, setMaterial] = useState<string | undefined>();
  const [color, setColor] = useState<string | undefined>();
  const [orderStatus, setOrderStatus] = useState<OrderStatus | undefined>();
  const [locationId, setLocationId] = useState<string | undefined>();
  const [includeSpent, setIncludeSpent] = useState(false);
  const [sortBy, setSortBy] = useState('dateAdded');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [filterOpen, setFilterOpen] = useState(false);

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

  // Allow deep-links (e.g. Home's "Low Stock" card → ?status=REORDER_NEEDED) to
  // pre-apply the status filter. Only applies when a status param is present.
  const { status: statusParam } = useLocalSearchParams<{ status?: string }>();
  React.useEffect(() => {
    if (statusParam) {
      setOrderStatus(statusParam as OrderStatus);
      setPage(1);
    }
  }, [statusParam]);

  const params: SpoolListParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      material,
      color,
      orderStatus,
      locationId,
      includeSpent,
      page: 1,
      pageSize: PAGE_SIZE * page,
      sortBy,
      sortOrder,
    }),
    [debouncedSearch, material, color, orderStatus, locationId, includeSpent, page, sortBy, sortOrder],
  );

  // Tapping a sort field selects it (default desc); tapping the active one flips.
  const onSort = (value: string) =>
    resetPageAnd(() => {
      if (value === sortBy) {
        setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortBy(value);
        setSortOrder('desc');
      }
    });

  const { data, isLoading, isFetching, error, refetch } = useSpools(params);
  const pull = usePullRefresh(refetch);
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
  const locations = filters.data?.locations ?? [];
  const filterCount = activeFilterCount({ orderStatus, material, color, locationId, includeSpent });

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right']}>
      <View style={styles.searchWrap}>
        <Searchbar
          placeholder="Search spools"
          value={search}
          onChangeText={setSearch}
          style={styles.searchbar}
          // Scan button lives inside the search box, on the right.
          traileringIcon={scan.busy ? 'loading' : 'contactless-payment'}
          onTraileringIconPress={scan.busy ? undefined : scan.scan}
          traileringIconColor={theme.colors.primary}
        />
        <View>
          <IconButton
            icon="filter-variant"
            mode="contained-tonal"
            onPress={() => setFilterOpen(true)}
            accessibilityLabel="Filter spools"
          />
          {filterCount > 0 ? <Badge style={styles.filterBadge}>{filterCount}</Badge> : null}
        </View>
      </View>

      <FilterSheet
        visible={filterOpen}
        onDismiss={() => setFilterOpen(false)}
        orderStatus={orderStatus}
        onOrderStatus={(s) => resetPageAnd(() => setOrderStatus(s))}
        material={material}
        materials={materials}
        onMaterial={(m) => resetPageAnd(() => setMaterial(m))}
        color={color}
        colors={colors}
        onColor={(c) => resetPageAnd(() => setColor(c))}
        locationId={locationId}
        locations={locations}
        onLocation={(id) => resetPageAnd(() => setLocationId(id))}
        includeSpent={includeSpent}
        onIncludeSpent={(v) => resetPageAnd(() => setIncludeSpent(v))}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSort={onSort}
        onClearAll={() =>
          resetPageAnd(() => {
            setOrderStatus(undefined);
            setMaterial(undefined);
            setColor(undefined);
            setLocationId(undefined);
            setIncludeSpent(false);
          })
        }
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
          onRefresh={pull.onRefresh}
          refreshing={pull.refreshing}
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

      <Snackbar
        visible={!!scan.error}
        onDismiss={scan.clearError}
        duration={5000}
        action={{ label: 'Dismiss', onPress: scan.clearError }}
      >
        {scan.error ? `${scan.error.title}: ${scan.error.message}` : ''}
      </Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 4,
  },
  searchbar: {
    flex: 1,
  },
  filterBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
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
