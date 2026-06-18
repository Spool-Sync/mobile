import * as SecureStore from 'expo-secure-store';

// Centralized keychain keys. Do not reuse these strings elsewhere.
const TOKEN_KEY = 'spoolsync.auth.token';

/** Read the stored JWT, or null if none. */
export async function getToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

/** Persist the JWT in the device keychain. */
export async function setToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

/** Remove the stored JWT (logout / 401). */
export async function deleteToken(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}
