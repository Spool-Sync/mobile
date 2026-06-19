import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';

import apiClient, { type ApiError } from '@/lib/apiClient';
import { queryKeys } from '@/api/queryKeys';
import type {
  AssociateLocationRequest,
  CreateSpoolRequest,
  FilamentType,
  LinkNfcRequest,
  LoginRequest,
  LoginResponse,
  MarkSpentRequest,
  Printer,
  RegisterRequest,
  Spool,
  SpoolFilters,
  SpoolListParams,
  SpoolListResponse,
  StorageLocation,
  UpdateSpoolRequest,
  UpdateStatusRequest,
  UpdateWeightRequest,
  UsageTrendPoint,
  User,
  UserPreferences,
  WeightHistory,
} from '@/types';

// All hooks throw/expose the normalized ApiError from apiClient.

// ---- Auth ----------------------------------------------------------------

export function useLogin(): UseMutationResult<LoginResponse, ApiError, LoginRequest> {
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<LoginResponse>('/users/login', body);
      return data;
    },
  });
}

export function useRegister(): UseMutationResult<User, ApiError, RegisterRequest> {
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<User>('/users/register', body);
      return data;
    },
  });
}

/**
 * Whether the configured server has SSO/OIDC enabled. Public (no token needed);
 * gated on `host` so it only runs once onboarding has set a server. Mirrors the
 * web's GET /auth/oidc-status. Failures are treated as "SSO unavailable".
 */
export function useOidcStatus(host: string): UseQueryResult<{ enabled: boolean }, ApiError> {
  return useQuery({
    queryKey: queryKeys.auth.oidcStatus(host),
    enabled: !!host,
    retry: false,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await apiClient.get<{ enabled: boolean }>('/auth/oidc-status');
      return data;
    },
  });
}

export function useMe(enabled = true): UseQueryResult<User, ApiError> {
  return useQuery({
    queryKey: queryKeys.me(),
    enabled,
    queryFn: async () => {
      const { data } = await apiClient.get<User>('/users/me');
      return data;
    },
  });
}

export function useLogout(): UseMutationResult<void, ApiError, void> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await apiClient.post('/users/me/logout');
    },
    onSettled: () => {
      qc.clear();
    },
  });
}

export function usePreferences(): UseQueryResult<UserPreferences, ApiError> {
  return useQuery({
    queryKey: queryKeys.preferences(),
    queryFn: async () => {
      const { data } = await apiClient.get<UserPreferences>('/users/me/preferences');
      return data;
    },
  });
}

export function useUpdatePreferences(): UseMutationResult<
  UserPreferences,
  ApiError,
  UserPreferences
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<UserPreferences>('/users/me/preferences', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.preferences() });
    },
  });
}

// ---- Spools: queries -----------------------------------------------------

export function useSpools(params?: SpoolListParams): UseQueryResult<SpoolListResponse, ApiError> {
  return useQuery({
    queryKey: queryKeys.spools.list(params),
    // Keep showing the current page while a larger page loads, so the list
    // doesn't empty + remount (which resets scroll to the top) on "load more".
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data } = await apiClient.get<SpoolListResponse>('/spools', { params });
      return data;
    },
  });
}

export function useSpool(spoolId: string | undefined): UseQueryResult<Spool, ApiError> {
  return useQuery({
    queryKey: queryKeys.spools.detail(spoolId ?? ''),
    enabled: !!spoolId,
    queryFn: async () => {
      const { data } = await apiClient.get<Spool>(`/spools/${spoolId}`);
      return data;
    },
  });
}

export function useSpoolHistory(
  spoolId: string | undefined,
): UseQueryResult<WeightHistory[], ApiError> {
  return useQuery({
    queryKey: queryKeys.spools.history(spoolId ?? ''),
    enabled: !!spoolId,
    queryFn: async () => {
      const { data } = await apiClient.get<WeightHistory[]>(`/spools/${spoolId}/history`);
      return data;
    },
  });
}

/**
 * Primary scan lookup. `nfcTagId` should already be the lowercase colon-separated
 * UID (see lib/nfc.ts). Enabled-gated: pass a falsy id to disable. A 404 means
 * "no spool linked to this tag" — callers route to ingest in that case.
 */
export function useSpoolByNfc(nfcTagId: string | undefined): UseQueryResult<Spool, ApiError> {
  return useQuery({
    queryKey: queryKeys.spools.byNfc(nfcTagId ?? ''),
    enabled: !!nfcTagId,
    retry: false,
    queryFn: async () => {
      const { data } = await apiClient.get<Spool>(`/spools/by-nfc/${nfcTagId}`);
      return data;
    },
  });
}

export function useSpoolFilters(): UseQueryResult<SpoolFilters, ApiError> {
  return useQuery({
    queryKey: queryKeys.spools.filters(),
    queryFn: async () => {
      const { data } = await apiClient.get<SpoolFilters>('/spools/filters');
      return data;
    },
  });
}

export function useUsageTrend(): UseQueryResult<UsageTrendPoint[], ApiError> {
  return useQuery({
    queryKey: queryKeys.spools.usageTrend(),
    queryFn: async () => {
      const { data } = await apiClient.get<UsageTrendPoint[]>('/spools/usage-trend');
      return data;
    },
  });
}

export function useUsageTrendByType(): UseQueryResult<UsageTrendPoint[], ApiError> {
  return useQuery({
    queryKey: queryKeys.spools.usageTrendByType(),
    queryFn: async () => {
      const { data } = await apiClient.get<UsageTrendPoint[]>('/spools/usage-trend-by-type');
      return data;
    },
  });
}

// ---- Spools: mutations ---------------------------------------------------

/** Invalidate every spool-derived query (lists, filters, trends). */
function invalidateSpools(qc: ReturnType<typeof useQueryClient>): void {
  qc.invalidateQueries({ queryKey: queryKeys.spools.all() });
}

export function useCreateSpool(): UseMutationResult<Spool, ApiError, CreateSpoolRequest> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<Spool>('/spools', body);
      return data;
    },
    onSuccess: () => invalidateSpools(qc),
  });
}

export function useUpdateSpool(): UseMutationResult<
  Spool,
  ApiError,
  { spoolId: string; body: UpdateSpoolRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolId, body }) => {
      const { data } = await apiClient.put<Spool>(`/spools/${spoolId}`, body);
      return data;
    },
    onSuccess: (_data, { spoolId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.spools.detail(spoolId) });
      invalidateSpools(qc);
    },
  });
}

export function useDeleteSpool(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (spoolId) => {
      await apiClient.delete(`/spools/${spoolId}`);
    },
    onSuccess: () => invalidateSpools(qc),
  });
}

export function useUpdateWeight(): UseMutationResult<
  Spool,
  ApiError,
  { spoolId: string; body: UpdateWeightRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolId, body }) => {
      const { data } = await apiClient.put<Spool>(`/spools/${spoolId}/update-weight`, body);
      return data;
    },
    onSuccess: (_data, { spoolId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.spools.detail(spoolId) });
      qc.invalidateQueries({ queryKey: queryKeys.spools.history(spoolId) });
      invalidateSpools(qc);
    },
  });
}

export function useUpdateStatus(): UseMutationResult<
  Spool,
  ApiError,
  { spoolId: string; body: UpdateStatusRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolId, body }) => {
      const { data } = await apiClient.put<Spool>(`/spools/${spoolId}/update-status`, body);
      return data;
    },
    onSuccess: (_data, { spoolId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.spools.detail(spoolId) });
      invalidateSpools(qc);
    },
  });
}

export function useAssociateLocation(): UseMutationResult<
  Spool,
  ApiError,
  { spoolId: string; body: AssociateLocationRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolId, body }) => {
      const { data } = await apiClient.put<Spool>(`/spools/${spoolId}/associate-location`, body);
      return data;
    },
    onSuccess: (_data, { spoolId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.spools.detail(spoolId) });
      invalidateSpools(qc);
    },
  });
}

export function useLinkNfc(): UseMutationResult<
  Spool,
  ApiError,
  { spoolId: string; body: LinkNfcRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolId, body }) => {
      const { data } = await apiClient.post<Spool>(`/spools/${spoolId}/link-nfc`, body);
      return data;
    },
    onSuccess: (_data, { spoolId, body }) => {
      qc.invalidateQueries({ queryKey: queryKeys.spools.detail(spoolId) });
      qc.invalidateQueries({ queryKey: queryKeys.spools.byNfc(body.nfcTagId) });
      invalidateSpools(qc);
    },
  });
}

export function useMarkSpent(): UseMutationResult<
  Spool,
  ApiError,
  { spoolId: string; body: MarkSpentRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolId, body }) => {
      const { data } = await apiClient.post<Spool>(`/spools/${spoolId}/mark-spent`, body);
      return data;
    },
    onSuccess: (_data, { spoolId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.spools.detail(spoolId) });
      invalidateSpools(qc);
    },
  });
}

export function useRefill(): UseMutationResult<Spool, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (spoolId) => {
      const { data } = await apiClient.post<Spool>(`/spools/${spoolId}/refill`);
      return data;
    },
    onSuccess: (_data, spoolId) => {
      qc.invalidateQueries({ queryKey: queryKeys.spools.detail(spoolId) });
      qc.invalidateQueries({ queryKey: queryKeys.spools.history(spoolId) });
      invalidateSpools(qc);
    },
  });
}

// ---- Browse lists --------------------------------------------------------

export function useFilamentTypes(): UseQueryResult<FilamentType[], ApiError> {
  return useQuery({
    queryKey: queryKeys.filamentTypes(),
    queryFn: async () => {
      const { data } = await apiClient.get<FilamentType[]>('/filament-types');
      return data;
    },
  });
}

export function usePrinters(): UseQueryResult<Printer[], ApiError> {
  return useQuery({
    queryKey: queryKeys.printers(),
    queryFn: async () => {
      const { data } = await apiClient.get<Printer[]>('/printers');
      return data;
    },
  });
}

export function useStorageLocations(): UseQueryResult<StorageLocation[], ApiError> {
  return useQuery({
    queryKey: queryKeys.storageLocations(),
    queryFn: async () => {
      const { data } = await apiClient.get<StorageLocation[]>('/storage-locations');
      return data;
    },
  });
}

// ---- Spool assignment (printer tool / storage section) -------------------

/** Assign a spool to a printer tool slot (spool holder). */
export function useAssignSpoolToHolder(): UseMutationResult<
  Printer,
  ApiError,
  { spoolHolderId: string; spoolId: string; force?: boolean }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolHolderId, spoolId, force }) => {
      const { data } = await apiClient.put<Printer>(
        `/printers/holders/${spoolHolderId}/assign-spool`,
        { spoolId, force },
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.printers() });
      invalidateSpools(qc);
    },
  });
}

/** Place a spool directly into a storage location (no specific zone). */
export function useLinkSpoolToLocation(): UseMutationResult<
  StorageLocation,
  ApiError,
  { storageLocationId: string; spoolId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ storageLocationId, spoolId }) => {
      const { data } = await apiClient.post<StorageLocation>(
        `/storage-locations/${storageLocationId}/link-spool`,
        { spoolId },
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations() });
      invalidateSpools(qc);
    },
  });
}

/** Place a spool into a specific section (zone) of a storage location. */
export function useAssignSpoolToZone(): UseMutationResult<
  void,
  ApiError,
  { zoneId: string; spoolId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ zoneId, spoolId }) => {
      await apiClient.post(`/storage-locations/zones/${zoneId}/assign-spool`, { spoolId });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations() });
      invalidateSpools(qc);
    },
  });
}
