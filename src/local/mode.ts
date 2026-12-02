// Which inventory the app works on: a SpoolSync server's, or the one kept on
// this phone (standalone). The mode is read once at launch and cached, so
// the API client can route each request without awaiting storage.
import * as SecureStore from 'expo-secure-store';

export type AppMode = 'server' | 'standalone';

const MODE_KEY = 'spoolsync.config.mode';
let cached: AppMode = 'server';

export async function loadMode(): Promise<AppMode> {
  const v = await SecureStore.getItemAsync(MODE_KEY);
  cached = v === 'standalone' ? 'standalone' : 'server';
  return cached;
}

export async function saveMode(mode: AppMode): Promise<void> {
  cached = mode;
  if (mode === 'standalone') await SecureStore.setItemAsync(MODE_KEY, mode);
  else await SecureStore.deleteItemAsync(MODE_KEY);
}

/** The mode as last loaded or saved. */
export function isStandalone(): boolean {
  return cached === 'standalone';
}
