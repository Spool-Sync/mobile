import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';

import { localAdapter } from '@/local/adapter';
import { isStandalone } from '@/local/mode';
import { getApiBaseUrl } from '@/lib/config';
import { deleteToken, getToken } from '@/lib/secureStore';

/**
 * A normalized error shape surfaced to UI / hooks so screens never have to
 * inspect raw axios internals.
 */
export interface ApiError {
  status: number | null;
  message: string;
  /** Raw server-provided error body, if any. */
  data?: unknown;
}

/**
 * Optional listener invoked whenever the API returns 401. AuthContext registers
 * here so it can clear local auth state and trigger a redirect to login.
 * We avoid importing AuthContext to prevent a circular dependency.
 */
type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

export const apiClient: AxiosInstance = axios.create({
  timeout: 20_000,
  headers: { 'Content-Type': 'application/json' },
});

// --- Request interceptor: inject baseURL (from stored host) + bearer token ---
apiClient.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  // Standalone: answered from the inventory on this phone, never the network.
  if (isStandalone()) {
    config.adapter = localAdapter;
    return config;
  }

  const baseUrl = await getApiBaseUrl();
  if (baseUrl) {
    config.baseURL = baseUrl;
  }

  const token = await getToken();
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`);
  }

  return config;
});

// --- Response interceptor: surface 401, normalize errors ---
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const status = error.response?.status ?? null;

    if (status === 401) {
      // Clear the (now invalid) token and signal the auth layer to log out.
      await deleteToken();
      onUnauthorized?.();
    }

    const normalized: ApiError = {
      status,
      message: extractMessage(error),
      data: error.response?.data,
    };

    return Promise.reject(normalized);
  },
);

function extractMessage(error: AxiosError): string {
  const data = error.response?.data as { message?: string; error?: string } | undefined;
  if (data?.message) return data.message;
  if (data?.error) return data.error;
  if (error.message) return error.message;
  return 'Unexpected network error';
}

export default apiClient;
