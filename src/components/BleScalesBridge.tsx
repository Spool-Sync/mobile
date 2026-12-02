import { useEffect } from 'react';

import { useSpoolHolders } from '@/api/hooks';
import { setBleHolders } from '@/lib/bleScale';

/**
 * Feeds the holder list to the app-wide BLE manager so it links every scale
 * that belongs to the user from launch, and picks up new or recalibrated
 * holders as the list refreshes. Renders nothing.
 */
export function BleScalesBridge() {
  const { data } = useSpoolHolders();
  useEffect(() => {
    if (data) setBleHolders(data);
  }, [data]);
  return null;
}
