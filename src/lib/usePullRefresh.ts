import { useCallback, useState } from 'react';

/**
 * Pull-to-refresh state that only spins for a refresh the user started.
 * Binding RefreshControl to react-query's `isFetching` also spins on every
 * background refetch — and socket events (e.g. ESP32 scale reports) trigger
 * those constantly, leaving the spinner stuck on screen.
 */
export function usePullRefresh(refetch: () => Promise<unknown>): {
  refreshing: boolean;
  onRefresh: () => void;
} {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    refetch().finally(() => setRefreshing(false));
  }, [refetch]);
  return { refreshing, onRefresh };
}
