// An axios adapter that answers from the standalone database instead of the
// network: the hooks call apiClient as always, and in standalone mode the
// request never leaves the phone.
import {
  AxiosError,
  AxiosHeaders,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';

import { getLocalDb } from '@/local/expoDb';
import { exclusive } from '@/local/lock';
import { handleLocal } from '@/local/router';

function parseBody(data: unknown): Record<string, unknown> {
  if (data == null || data === '') return {};
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) ?? {};
    } catch {
      return {};
    }
  }
  return typeof data === 'object' ? (data as Record<string, unknown>) : {};
}

export async function localAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  // React Native's URL has no searchParams: split by hand.
  const [rawPath, rawQuery = ''] = (config.url ?? '/').split('?');
  const query: Record<string, unknown> = {};
  for (const part of rawQuery.split('&')) {
    if (!part) continue;
    const [k, v = ''] = part.split('=');
    query[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
  }
  for (const [k, v] of Object.entries(config.params ?? {})) if (v !== undefined && v !== null) query[k] = v;

  const db = await getLocalDb();
  const { status, data } = await exclusive(() =>
    handleLocal(db, {
      method: config.method ?? 'get',
      path: rawPath.replace(/^https?:\/\/[^/]+/, '').replace(/^\/api\/v1/, ''),
      query,
      body: parseBody(config.data),
    }),
  );
  // Through JSON, as from a server: callers never share the handler's objects.
  const body = data === '' || data === undefined ? '' : JSON.parse(JSON.stringify(data));
  const response: AxiosResponse = {
    data: body,
    status,
    statusText: String(status),
    headers: new AxiosHeaders(),
    config,
    request: null,
  };
  if (status >= 400) {
    throw new AxiosError(
      (body as { message?: string })?.message ?? `Request failed with status ${status}`,
      status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config,
      null,
      response,
    );
  }
  return response;
}
