import * as SecureStore from 'expo-secure-store';

// SpoolSync is self-hosted: the API host is configured by the user during onboarding.
// There is NO default host — an empty host means onboarding is required.

const HOST_KEY = 'spoolsync.config.host';
const THEME_MODE_KEY = 'spoolsync.config.themeMode';

/** API version path appended to the user-provided host. */
export const API_PATH = '/api/v1';

/** User's theme preference: follow the OS, or force light/dark. */
export type ThemeMode = 'system' | 'light' | 'dark';

/** Read the saved theme preference, defaulting to "system". */
export async function getThemeMode(): Promise<ThemeMode> {
  const v = await SecureStore.getItemAsync(THEME_MODE_KEY);
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
}

/** Persist the theme preference. */
export async function setThemeMode(mode: ThemeMode): Promise<void> {
  await SecureStore.setItemAsync(THEME_MODE_KEY, mode);
}

/** Read the stored host origin (e.g. "https://spools.example.com"), or "" if unset. */
export async function getHost(): Promise<string> {
  const host = await SecureStore.getItemAsync(HOST_KEY);
  return host ?? '';
}

/**
 * Persist the host. Trailing slashes are stripped so we can safely append API_PATH.
 * Pass an empty string to clear it.
 */
export async function setHost(host: string): Promise<void> {
  const normalized = normalizeHost(host);
  if (normalized) {
    await SecureStore.setItemAsync(HOST_KEY, normalized);
  } else {
    await SecureStore.deleteItemAsync(HOST_KEY);
  }
}

/** Strip whitespace and trailing slashes from a host origin. */
export function normalizeHost(host: string): string {
  return host.trim().replace(/\/+$/, '');
}

/**
 * Build the full API base URL (host + /api/v1).
 * Returns "" if no host is configured (caller must redirect to onboarding).
 */
export async function getApiBaseUrl(): Promise<string> {
  const host = await getHost();
  if (!host) return '';
  return `${host}${API_PATH}`;
}
