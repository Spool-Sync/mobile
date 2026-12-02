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
  ApiToken,
  ApiTokenWithRaw,
  AssociateLocationRequest,
  CreateApiTokenRequest,
  CreateOrderRequest,
  CreateRoleRequest,
  CreateSpoolRequest,
  CreateUserRequest,
  CreateZoneRequest,
  Esp32Device,
  FilamentType,
  FirmwareAvailable,
  FirmwareUpdatesMap,
  IntegrationInstallResponse,
  IntegrationStatusResponse,
  IntegrationType,
  LinkNfcRequest,
  LoginRequest,
  LoginResponse,
  MarkSpentRequest,
  OidcConfig,
  Order,
  OrderStatus,
  PermissionOption,
  PrintFile,
  Printer,
  QueuedActionResponse,
  RegisterRequest,
  Role,
  Spool,
  SpoolFilters,
  SpoolHolder,
  SpoolListParams,
  SpoolListResponse,
  StorageLocation,
  StorageZone,
  Timelapse,
  TriggerReorderResponse,
  TuneState,
  UpdateEsp32DeviceRequest,
  UpdateOrderRequest,
  UpdateRoleRequest,
  UpdateSpoolRequest,
  UpdateStatusRequest,
  UpdateTuneRequest,
  UpdateUserRequest,
  UpdateWeightRequest,
  UpdateZoneRequest,
  UploadFileInput,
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

/**
 * Self-service sign-up. The server refuses it (403 "Registration is disabled")
 * unless an administrator has opened registration; check useRegistrationStatus
 * before offering it.
 */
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

/**
 * Whether the configured server allows self-service registration. Public (no
 * token needed); mirrors the web's GET /auth/registration. Closed by default,
 * and failures are treated as closed.
 */
export function useRegistrationStatus(host: string): UseQueryResult<{ enabled: boolean }, ApiError> {
  return useQuery({
    queryKey: queryKeys.auth.registrationStatus(host),
    enabled: !!host,
    retry: false,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await apiClient.get<{ enabled: boolean }>('/auth/registration');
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

// ---- Filament catalog: cascading picker (brand → material type → material →
// color variant), mirroring the web ingest dialog. ------------------------

/** Ingest stations: spool holders with a load cell / NFC used to weigh new spools. */
export function useIngestStations(): UseQueryResult<SpoolHolder[], ApiError> {
  return useQuery({
    queryKey: ['spool-holders', 'ingest'],
    queryFn: async () => {
      const { data } = await apiClient.get<SpoolHolder[]>('/spool-holders', {
        params: { assignmentType: 'INGEST_POINT' },
      });
      return data;
    },
  });
}

/** Every spool holder (web: /spool-holders). */
export function useSpoolHolders(): UseQueryResult<SpoolHolder[], ApiError> {
  return useQuery({
    queryKey: queryKeys.spoolHolders.list(),
    queryFn: async () => {
      const { data } = await apiClient.get<SpoolHolder[]>('/spool-holders');
      return data;
    },
  });
}

/** One spool holder with its spool, board and calibration (web: /spool-holders/:id). */
export function useSpoolHolder(
  spoolHolderId: string | undefined,
): UseQueryResult<SpoolHolder, ApiError> {
  return useQuery({
    queryKey: queryKeys.spoolHolders.detail(spoolHolderId ?? ''),
    enabled: !!spoolHolderId,
    queryFn: async () => {
      const { data } = await apiClient.get<SpoolHolder>(`/spool-holders/${spoolHolderId}`);
      return data;
    },
  });
}

/** Set a load cell's zero offset and/or raw-per-gram scale. */
export function useCalibrateSpoolHolder(): UseMutationResult<
  SpoolHolder,
  ApiError,
  { spoolHolderId: string; offset?: number; scale?: number }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolHolderId, offset, scale }) => {
      const { data } = await apiClient.post<SpoolHolder>(
        `/spool-holders/${spoolHolderId}/calibrate`,
        { offset, scale },
      );
      return data;
    },
    onSuccess: (holder, { spoolHolderId }) => {
      qc.setQueryData(queryKeys.spoolHolders.detail(spoolHolderId), holder);
      qc.invalidateQueries({ queryKey: queryKeys.spoolHolders.list() });
    },
  });
}

/** Add a spool holder (standalone: a Bluetooth scale channel found nearby). */
export function useCreateSpoolHolder(): UseMutationResult<SpoolHolder, ApiError, Partial<SpoolHolder>> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<SpoolHolder>('/spool-holders', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.spoolHolders.all() });
    },
  });
}

export function useDeleteSpoolHolder(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (spoolHolderId) => {
      await apiClient.delete(`/spool-holders/${spoolHolderId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.spoolHolders.all() });
    },
  });
}

/**
 * ESP32 heartbeats every 60 s (and reports on every change), so a board that
 * hasn't been heard from in 3 minutes is treated as offline.
 */
export const SCALE_ONLINE_WINDOW_MS = 3 * 60 * 1000;

/** True when the holder has a load cell on an ESP32 board that reported recently. */
export function isScaleOnline(holder: SpoolHolder, now: number = Date.now()): boolean {
  if (!holder.hasLoadCell || !holder.esp32Device) return false;
  // Live WebSocket presence from the server; older servers only send lastSeen.
  if (typeof holder.esp32Device.online === 'boolean') return holder.esp32Device.online;
  if (!holder.esp32Device.lastSeen) return false;
  const seen = new Date(holder.esp32Device.lastSeen).getTime();
  return Number.isFinite(seen) && now - seen <= SCALE_ONLINE_WINDOW_MS;
}

/**
 * Load-cell holders whose ESP32 board is currently online. Polls while enabled
 * so a board dropping offline (or coming back) is reflected. Users without
 * spool_holders:view get an error and simply fall back to manual entry.
 */
export function useOnlineScales(enabled = true): UseQueryResult<SpoolHolder[], ApiError> {
  return useQuery({
    queryKey: queryKeys.spoolHolders.scales(),
    enabled,
    retry: false,
    refetchInterval: enabled ? 30_000 : false,
    queryFn: async () => {
      const { data } = await apiClient.get<SpoolHolder[]>('/spool-holders');
      return data;
    },
    select: (holders) => {
      const now = Date.now();
      return holders.filter((h) => isScaleOnline(h, now));
    },
  });
}

export function useFilamentBrands(): UseQueryResult<string[], ApiError> {
  return useQuery({
    queryKey: queryKeys.filamentTypes.brands(),
    queryFn: async () => {
      const { data } = await apiClient.get<string[]>('/filament-types/brands');
      return data;
    },
  });
}

export function useMaterialTypes(brand: string | undefined): UseQueryResult<string[], ApiError> {
  return useQuery({
    queryKey: queryKeys.filamentTypes.materialTypes(brand ?? ''),
    enabled: !!brand,
    queryFn: async () => {
      const { data } = await apiClient.get<string[]>('/filament-types/material-types', {
        params: { brand },
      });
      return data;
    },
  });
}

export function useMaterials(
  brand: string | undefined,
  materialType: string | undefined,
): UseQueryResult<string[], ApiError> {
  return useQuery({
    queryKey: queryKeys.filamentTypes.materials(brand ?? '', materialType ?? ''),
    enabled: !!brand && !!materialType,
    queryFn: async () => {
      const { data } = await apiClient.get<string[]>('/filament-types/materials', {
        params: { brand, materialType },
      });
      return data;
    },
  });
}

/**
 * All filament types for a brand + material type (product name optional). Used to
 * auto-match an OpenPrintTag: we pick the closest color among these, mirroring
 * the web's lenient matching rather than requiring an exact product-name hit.
 */
export function useFilamentMatch(
  brand: string | undefined,
  materialType: string | undefined,
): UseQueryResult<FilamentType[], ApiError> {
  return useQuery({
    queryKey: ['filament-types', 'match', brand ?? '', materialType ?? ''],
    enabled: !!brand && !!materialType,
    queryFn: async () => {
      const { data } = await apiClient.get<FilamentType[]>('/filament-types', {
        params: { brand, material: materialType },
      });
      return data;
    },
  });
}

/** Color variants for a brand + material type + product name. */
export function useFilamentVariants(
  brand: string | undefined,
  materialType: string | undefined,
  name: string | undefined,
): UseQueryResult<FilamentType[], ApiError> {
  return useQuery({
    queryKey: queryKeys.filamentTypes.variants(brand ?? '', materialType ?? '', name ?? ''),
    enabled: !!brand && !!materialType && !!name,
    queryFn: async () => {
      const { data } = await apiClient.get<FilamentType[]>('/filament-types', {
        params: { brand, material: materialType, name },
      });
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

/** Remove a spool from a zone (it stays in the parent location, zoneId -> null). */
export function useRemoveSpoolFromZone(): UseMutationResult<
  void,
  ApiError,
  { zoneId: string; spoolId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ zoneId, spoolId }) => {
      await apiClient.delete(`/storage-locations/zones/${zoneId}/remove-spool`, {
        data: { spoolId },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations() });
      invalidateSpools(qc);
    },
  });
}

// ---- Storage location detail + zones -------------------------------------

export function useStorageLocationDetail(
  locationId: string | undefined,
): UseQueryResult<StorageLocation, ApiError> {
  return useQuery({
    queryKey: queryKeys.storageLocations.detail(locationId ?? ''),
    enabled: !!locationId,
    queryFn: async () => {
      const { data } = await apiClient.get<StorageLocation>(
        `/storage-locations/${locationId}`,
      );
      return data;
    },
  });
}

export function useCreateZone(): UseMutationResult<
  StorageZone,
  ApiError,
  { locationId: string; body: CreateZoneRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ locationId, body }) => {
      const { data } = await apiClient.post<StorageZone>(
        `/storage-locations/${locationId}/zones`,
        body,
      );
      return data;
    },
    onSuccess: (_data, { locationId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations.detail(locationId) });
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations() });
    },
  });
}

export function useUpdateZone(): UseMutationResult<
  StorageZone,
  ApiError,
  { zoneId: string; locationId: string; body: UpdateZoneRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ zoneId, body }) => {
      const { data } = await apiClient.put<StorageZone>(
        `/storage-locations/zones/${zoneId}`,
        body,
      );
      return data;
    },
    onSuccess: (_data, { locationId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations.detail(locationId) });
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations() });
    },
  });
}

export function useDeleteZone(): UseMutationResult<
  void,
  ApiError,
  { zoneId: string; locationId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ zoneId }) => {
      await apiClient.delete(`/storage-locations/zones/${zoneId}`);
    },
    onSuccess: (_data, { locationId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations.detail(locationId) });
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations() });
    },
  });
}

/**
 * Delete a storage location. Any spools linked to it are detached server-side
 * (the spools themselves are kept); zones are removed.
 */
export function useDeleteStorageLocation(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (locationId) => {
      await apiClient.delete(`/storage-locations/${locationId}`);
    },
    onSuccess: (_data, locationId) => {
      qc.removeQueries({ queryKey: queryKeys.storageLocations.detail(locationId) });
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations() });
    },
  });
}

export function useCreateStorageLocation(): UseMutationResult<
  StorageLocation,
  ApiError,
  { name: string; type?: string; description?: string | null }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<StorageLocation>('/storage-locations', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.storageLocations() });
    },
  });
}

// ---- Orders --------------------------------------------------------------

export function useOrders(status?: OrderStatus): UseQueryResult<Order[], ApiError> {
  return useQuery({
    queryKey: queryKeys.orders.list(status),
    queryFn: async () => {
      const { data } = await apiClient.get<Order[]>('/orders', {
        params: status ? { status } : {},
      });
      return data;
    },
  });
}

export function useOrder(orderId: string | undefined): UseQueryResult<Order, ApiError> {
  return useQuery({
    queryKey: queryKeys.orders.detail(orderId ?? ''),
    enabled: !!orderId,
    queryFn: async () => {
      const { data } = await apiClient.get<Order>(`/orders/${orderId}`);
      return data;
    },
  });
}

function invalidateOrders(qc: ReturnType<typeof useQueryClient>): void {
  qc.invalidateQueries({ queryKey: queryKeys.orders.all() });
}

export function useCreateOrder(): UseMutationResult<Order, ApiError, CreateOrderRequest> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<Order>('/orders', body);
      return data;
    },
    onSuccess: () => invalidateOrders(qc),
  });
}

export function useUpdateOrder(): UseMutationResult<
  Order,
  ApiError,
  { orderId: string; body: UpdateOrderRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ orderId, body }) => {
      const { data } = await apiClient.put<Order>(`/orders/${orderId}`, body);
      return data;
    },
    onSuccess: (_data, { orderId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
      invalidateOrders(qc);
    },
  });
}

export function useDeleteOrder(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderId) => {
      await apiClient.delete(`/orders/${orderId}`);
    },
    onSuccess: () => invalidateOrders(qc),
  });
}

export function useTriggerReorder(): UseMutationResult<
  TriggerReorderResponse,
  ApiError,
  void
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post<TriggerReorderResponse>('/orders/trigger-reorder');
      return data;
    },
    onSuccess: () => invalidateOrders(qc),
  });
}

// ---- Printer detail + controls -------------------------------------------

export function usePrinter(
  printerId: string | undefined,
): UseQueryResult<Printer, ApiError> {
  return useQuery({
    queryKey: queryKeys.printers.detail(printerId ?? ''),
    enabled: !!printerId,
    staleTime: 5 * 1000,
    queryFn: async () => {
      const { data } = await apiClient.get<Printer>(`/printers/${printerId}`);
      return data;
    },
  });
}

function invalidatePrinterDetail(
  qc: ReturnType<typeof useQueryClient>,
  printerId: string,
): void {
  qc.invalidateQueries({ queryKey: queryKeys.printers.detail(printerId) });
}

export function usePauseJob(): UseMutationResult<{ ok: true }, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (printerId) => {
      const { data } = await apiClient.post<{ ok: true }>(`/printers/${printerId}/job/pause`);
      return data;
    },
    onSuccess: (_data, printerId) => invalidatePrinterDetail(qc, printerId),
  });
}

export function useResumeJob(): UseMutationResult<{ ok: true }, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (printerId) => {
      const { data } = await apiClient.post<{ ok: true }>(`/printers/${printerId}/job/resume`);
      return data;
    },
    onSuccess: (_data, printerId) => invalidatePrinterDetail(qc, printerId),
  });
}

export function useStopJob(): UseMutationResult<{ ok: true }, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (printerId) => {
      const { data } = await apiClient.delete<{ ok: true }>(`/printers/${printerId}/job`);
      return data;
    },
    onSuccess: (_data, printerId) => invalidatePrinterDetail(qc, printerId),
  });
}

export function useTuneState(
  printerId: string | undefined,
): UseQueryResult<TuneState | null, ApiError> {
  return useQuery({
    queryKey: queryKeys.printers.tune(printerId ?? ''),
    enabled: !!printerId,
    staleTime: 3 * 1000,
    queryFn: async () => {
      const { data } = await apiClient.get<TuneState | null>(`/printers/${printerId}/tune`);
      return data;
    },
  });
}

export function useApplyTune(): UseMutationResult<
  TuneState,
  ApiError,
  { printerId: string; body: UpdateTuneRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ printerId, body }) => {
      const { data } = await apiClient.put<TuneState>(`/printers/${printerId}/tune`, body);
      return data;
    },
    onSuccess: (_data, { printerId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.printers.tune(printerId) });
      invalidatePrinterDetail(qc, printerId);
    },
  });
}

// ---- Firmware over-the-air updates ----------------------------------------

/**
 * Fleet-wide firmware update status, keyed by printerId — backs the
 * "update available" badge on the printers list. Backed by a 10-minute CDN
 * manifest cache server-side, so it can poll cheaply.
 */
export function useFirmwareUpdates(): UseQueryResult<FirmwareUpdatesMap, ApiError> {
  return useQuery({
    queryKey: queryKeys.printers.firmwareUpdates(),
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data } = await apiClient.get<FirmwareUpdatesMap>('/printers/firmware/updates');
      return data;
    },
  });
}

/** Available firmware versions for one printer's model, newest-first. */
export function useFirmwareAvailable(
  printerId: string | undefined,
): UseQueryResult<FirmwareAvailable, ApiError> {
  return useQuery({
    queryKey: queryKeys.printers.firmwareAvailable(printerId ?? ''),
    enabled: !!printerId,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const { data } = await apiClient.get<FirmwareAvailable>(
        `/printers/${printerId}/firmware/available`,
      );
      return data;
    },
  });
}

/**
 * Start an OTA update: the backend pushes the chosen .bbf over the websocket
 * and flashes it. Returns 202 immediately; progress arrives over sockets
 * (printer:firmware_*). Refused (409) if the printer is busy or disconnected.
 */
export function useUpdateFirmware(): UseMutationResult<
  { started: boolean; model: string; version: string; size: number },
  ApiError,
  { printerId: string; version: string }
> {
  return useMutation({
    mutationFn: async ({ printerId, version }) => {
      const { data } = await apiClient.post(`/printers/${printerId}/firmware/update`, { version });
      return data;
    },
  });
}

export function useMoveAxis(): UseMutationResult<
  QueuedActionResponse,
  ApiError,
  { printerId: string; axis: string; distance: number }
> {
  return useMutation({
    mutationFn: async ({ printerId, axis, distance }) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/move`,
        { axis, distance },
      );
      return data;
    },
  });
}

export function useMoveAxisAbsolute(): UseMutationResult<
  QueuedActionResponse,
  ApiError,
  { printerId: string; x?: number; y?: number; z?: number; feedrate?: number }
> {
  return useMutation({
    mutationFn: async ({ printerId, x, y, z, feedrate }) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/move-to`,
        { x, y, z, feedrate },
      );
      return data;
    },
  });
}

export function useHomeAxes(): UseMutationResult<
  QueuedActionResponse,
  ApiError,
  { printerId: string; axes?: string }
> {
  return useMutation({
    mutationFn: async ({ printerId, axes }) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/home`,
        { axes },
      );
      return data;
    },
  });
}

export function useFilamentLoad(): UseMutationResult<
  QueuedActionResponse,
  ApiError,
  { printerId: string; tool: number; material?: string }
> {
  return useMutation({
    mutationFn: async ({ printerId, tool, material }) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/filament/load`,
        { tool, material },
      );
      return data;
    },
  });
}

export function useFilamentUnload(): UseMutationResult<
  QueuedActionResponse,
  ApiError,
  { printerId: string; tool: number }
> {
  return useMutation({
    mutationFn: async ({ printerId, tool }) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/filament/unload`,
        { tool },
      );
      return data;
    },
  });
}

export function useFilamentChange(): UseMutationResult<
  QueuedActionResponse,
  ApiError,
  { printerId: string; tool: number; replace?: boolean }
> {
  return useMutation({
    mutationFn: async ({ printerId, tool, replace }) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/filament/change`,
        { tool, replace },
      );
      return data;
    },
  });
}

export function useFilamentDialogResponse(): UseMutationResult<
  QueuedActionResponse,
  ApiError,
  { printerId: string; dialogId: string; button: string }
> {
  return useMutation({
    mutationFn: async ({ printerId, dialogId, button }) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/filament/dialog-response`,
        { dialog_id: dialogId, button },
      );
      return data;
    },
  });
}

export function useSelectTool(): UseMutationResult<
  QueuedActionResponse,
  ApiError,
  { printerId: string; tool: number }
> {
  return useMutation({
    mutationFn: async ({ printerId, tool }) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/tool`,
        { action: 'select', tool },
      );
      return data;
    },
  });
}

export function useParkTool(): UseMutationResult<QueuedActionResponse, ApiError, string> {
  return useMutation({
    mutationFn: async (printerId) => {
      const { data } = await apiClient.post<QueuedActionResponse>(
        `/printers/${printerId}/tool`,
        { action: 'park' },
      );
      return data;
    },
  });
}

/** Remove a spool from a printer holder slot. */
export function useRemoveSpoolFromHolder(): UseMutationResult<
  Printer,
  ApiError,
  { spoolHolderId: string; force?: boolean }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolHolderId, force }) => {
      const { data } = await apiClient.delete<Printer>(
        `/printers/holders/${spoolHolderId}/assign-spool`,
        { params: { force: force ? '1' : undefined } },
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.printers() });
      invalidateSpools(qc);
    },
  });
}

/** Stage a spool on a holder for the reload workflow. */
export function useStageSpool(): UseMutationResult<
  Printer,
  ApiError,
  { spoolHolderId: string; spoolId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolHolderId, spoolId }) => {
      const { data } = await apiClient.put<Printer>(
        `/printers/holders/${spoolHolderId}/stage-spool`,
        { spoolId },
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.printers() });
      invalidateSpools(qc);
    },
  });
}

/** Clear a staged spool from a holder. */
export function useClearStagedSpool(): UseMutationResult<
  Printer,
  ApiError,
  { spoolHolderId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ spoolHolderId }) => {
      const { data } = await apiClient.delete<Printer>(
        `/printers/holders/${spoolHolderId}/stage-spool`,
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.printers() });
      invalidateSpools(qc);
    },
  });
}

/** Initiate the filament reload sequence on a printer. */
export function useBeginReload(): UseMutationResult<Printer, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (printerId) => {
      const { data } = await apiClient.post<Printer>(`/printers/${printerId}/begin-reload`);
      return data;
    },
    onSuccess: (_data, printerId) => {
      invalidatePrinterDetail(qc, printerId);
      qc.invalidateQueries({ queryKey: queryKeys.printers() });
    },
  });
}

// ---- ESP32 devices -------------------------------------------------------

/**
 * Whether a board is connected right now: the server's live WebSocket state,
 * or, from a server too old to send it, a report within the last 5 minutes.
 */
export function isEsp32DeviceOnline(device: Esp32Device, now: number = Date.now()): boolean {
  if (typeof device.online === 'boolean') return device.online;
  return device.lastSeen != null && now - new Date(device.lastSeen).getTime() < 5 * 60 * 1000;
}

export function useEsp32Devices(): UseQueryResult<Esp32Device[], ApiError> {
  return useQuery({
    queryKey: queryKeys.esp32Devices.list(),
    queryFn: async () => {
      const { data } = await apiClient.get<Esp32Device[]>('/esp32-devices');
      return data;
    },
  });
}

export function useEsp32Device(
  deviceId: string | undefined,
): UseQueryResult<Esp32Device, ApiError> {
  return useQuery({
    queryKey: queryKeys.esp32Devices.detail(deviceId ?? ''),
    enabled: !!deviceId,
    queryFn: async () => {
      const { data } = await apiClient.get<Esp32Device>(`/esp32-devices/${deviceId}`);
      return data;
    },
  });
}

export function useUpdateEsp32Device(): UseMutationResult<
  Esp32Device,
  ApiError,
  { deviceId: string; body: UpdateEsp32DeviceRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ deviceId, body }) => {
      const { data } = await apiClient.put<Esp32Device>(`/esp32-devices/${deviceId}`, body);
      return data;
    },
    onSuccess: (_data, { deviceId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.esp32Devices.detail(deviceId) });
      qc.invalidateQueries({ queryKey: queryKeys.esp32Devices.list() });
    },
  });
}

/**
 * Issue a new report token for a device (revokes the old one). Resolves to the
 * raw `dev_…` token, which the server shows only once.
 */
export function useRegenerateEsp32DeviceToken(): UseMutationResult<string, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (deviceId) => {
      const { data } = await apiClient.post<{ deviceId: string; deviceToken: string }>(
        `/esp32-devices/${deviceId}/token`,
      );
      return data.deviceToken;
    },
    onSuccess: (_token, deviceId) => {
      qc.invalidateQueries({ queryKey: queryKeys.esp32Devices.detail(deviceId) });
      qc.invalidateQueries({ queryKey: queryKeys.esp32Devices.list() });
    },
  });
}

export function useDeleteEsp32Device(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (deviceId) => {
      await apiClient.delete(`/esp32-devices/${deviceId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.esp32Devices.list() });
    },
  });
}

// ---- Files + Timelapses --------------------------------------------------

export function useFiles(): UseQueryResult<PrintFile[], ApiError> {
  return useQuery({
    queryKey: queryKeys.files.list(),
    queryFn: async () => {
      const { data } = await apiClient.get<PrintFile[]>('/files');
      return data;
    },
  });
}

export function useUploadFile(): UseMutationResult<
  PrintFile,
  ApiError,
  { file: UploadFileInput; onProgress?: (progress: number) => void }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, onProgress }) => {
      const formData = new FormData();
      // RN file shape: { uri, name, type }; web: a File/Blob. Both accepted by FormData.
      formData.append('file', file as never);
      const { data } = await apiClient.post<PrintFile>('/files', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => {
          const pct = e.total ? Math.round((e.loaded / e.total) * 100) : 0;
          onProgress?.(pct);
        },
      });
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.files.list() });
    },
  });
}

export function useDeleteFile(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (fileId) => {
      await apiClient.delete(`/files/${fileId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.files.list() });
    },
  });
}

export function usePrintFile(): UseMutationResult<
  unknown,
  ApiError,
  { fileId: string; printerId: string; printAfterUpload?: boolean; uploadId?: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ fileId, printerId, printAfterUpload, uploadId }) => {
      const { data } = await apiClient.post(`/files/${fileId}/print`, {
        printerId,
        printAfterUpload,
        uploadId,
      });
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.timelapses.all() });
    },
  });
}

export function useAllTimelapses(
  printerId?: string,
): UseQueryResult<Timelapse[], ApiError> {
  return useQuery({
    queryKey: queryKeys.timelapses.list(),
    queryFn: async () => {
      const { data } = await apiClient.get<Timelapse[]>('/printers/timelapse', {
        params: printerId ? { printerId } : {},
      });
      return data;
    },
  });
}

export function useTimelapsesByPrinter(
  printerId: string | undefined,
): UseQueryResult<Timelapse[], ApiError> {
  return useQuery({
    queryKey: queryKeys.timelapses.byPrinter(printerId ?? ''),
    enabled: !!printerId,
    queryFn: async () => {
      const { data } = await apiClient.get<Timelapse[]>(`/printers/${printerId}/timelapse`);
      return data;
    },
  });
}

export function useDeleteTimelapse(): UseMutationResult<
  void,
  ApiError,
  { printerId: string; jobId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ printerId, jobId }) => {
      await apiClient.delete(`/printers/${printerId}/timelapse/${jobId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.timelapses.all() });
    },
  });
}

// ---- Users ---------------------------------------------------------------

export function useUsers(): UseQueryResult<User[], ApiError> {
  return useQuery({
    queryKey: queryKeys.users.list(),
    queryFn: async () => {
      const { data } = await apiClient.get<User[]>('/users');
      return data;
    },
  });
}

export function useUser(userId: string | undefined): UseQueryResult<User, ApiError> {
  return useQuery({
    queryKey: queryKeys.users.detail(userId ?? ''),
    enabled: !!userId,
    queryFn: async () => {
      const { data } = await apiClient.get<User>(`/users/${userId}`);
      return data;
    },
  });
}

export function useCreateUser(): UseMutationResult<User, ApiError, CreateUserRequest> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<User>('/users', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.users.list() });
    },
  });
}

export function useUpdateUser(): UseMutationResult<
  User,
  ApiError,
  { userId: string; body: UpdateUserRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, body }) => {
      const { data } = await apiClient.put<User>(`/users/${userId}`, body);
      return data;
    },
    onSuccess: (_data, { userId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.users.detail(userId) });
      qc.invalidateQueries({ queryKey: queryKeys.users.list() });
    },
  });
}

export function useDeleteUser(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId) => {
      await apiClient.delete(`/users/${userId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.users.list() });
    },
  });
}

// ---- Roles ---------------------------------------------------------------

function invalidateRoles(qc: ReturnType<typeof useQueryClient>): void {
  qc.invalidateQueries({ queryKey: queryKeys.roles.all() });
}

export function useRoles(): UseQueryResult<Role[], ApiError> {
  return useQuery({
    queryKey: queryKeys.roles.list(),
    queryFn: async () => {
      const { data } = await apiClient.get<Role[]>('/roles');
      return data;
    },
  });
}

export function useRole(roleId: string | undefined): UseQueryResult<Role, ApiError> {
  return useQuery({
    queryKey: queryKeys.roles.detail(roleId ?? ''),
    enabled: !!roleId,
    queryFn: async () => {
      const { data } = await apiClient.get<Role>(`/roles/${roleId}`);
      return data;
    },
  });
}

/** The catalogue of available permissions, grouped by feature area. */
export function usePermissions(): UseQueryResult<PermissionOption[], ApiError> {
  return useQuery({
    queryKey: queryKeys.roles.permissions(),
    queryFn: async () => {
      const { data } = await apiClient.get<PermissionOption[]>('/roles/permissions');
      return data;
    },
  });
}

export function useCreateRole(): UseMutationResult<Role, ApiError, CreateRoleRequest> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<Role>('/roles', body);
      return data;
    },
    onSuccess: () => invalidateRoles(qc),
  });
}

export function useUpdateRole(): UseMutationResult<
  Role,
  ApiError,
  { roleId: string; body: UpdateRoleRequest }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roleId, body }) => {
      const { data } = await apiClient.put<Role>(`/roles/${roleId}`, body);
      return data;
    },
    onSuccess: (_data, { roleId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.roles.detail(roleId) });
      invalidateRoles(qc);
    },
  });
}

export function useDeleteRole(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (roleId) => {
      await apiClient.delete(`/roles/${roleId}`);
    },
    onSuccess: () => invalidateRoles(qc),
  });
}

// ---- Advanced settings: OIDC / integrations / API tokens -----------------

export function useOidcConfig(): UseQueryResult<OidcConfig | null, ApiError> {
  return useQuery({
    queryKey: queryKeys.settings.oidcConfig(),
    queryFn: async () => {
      const { data } = await apiClient.get<OidcConfig | null>('/auth/oidc-config');
      return data;
    },
  });
}

export function useUpdateOidcConfig(): UseMutationResult<OidcConfig, ApiError, OidcConfig> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<OidcConfig>('/auth/oidc-config', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.settings.oidcConfig() });
    },
  });
}

// Self-service registration toggle: read needs settings:view, write settings:edit.
export function useRegistrationSettings(
  enabled = true,
): UseQueryResult<{ registrationEnabled: boolean }, ApiError> {
  return useQuery({
    queryKey: queryKeys.settings.registration(),
    enabled,
    queryFn: async () => {
      const { data } = await apiClient.get<{ registrationEnabled: boolean }>('/settings/registration');
      return data;
    },
  });
}

export function useUpdateRegistrationSettings(): UseMutationResult<
  { registrationEnabled: boolean },
  ApiError,
  { registrationEnabled: boolean }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<{ registrationEnabled: boolean }>('/settings/registration', body);
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.settings.registration(), data);
      qc.invalidateQueries({ queryKey: ['auth', 'registration'] });
    },
  });
}

export function useIntegrationTypes(): UseQueryResult<IntegrationType[], ApiError> {
  return useQuery({
    queryKey: queryKeys.settings.integrations.types(),
    queryFn: async () => {
      const { data } = await apiClient.get<IntegrationType[]>('/integrations/types');
      return data;
    },
  });
}

export function useIntegrationStatus(
  typeId: string | undefined,
): UseQueryResult<IntegrationStatusResponse, ApiError> {
  return useQuery({
    queryKey: queryKeys.settings.integrations.status(typeId ?? ''),
    enabled: !!typeId,
    queryFn: async () => {
      const { data } = await apiClient.get<IntegrationStatusResponse>(
        `/integrations/${typeId}/status`,
      );
      return data;
    },
  });
}

export function useUploadIntegrationConfig(): UseMutationResult<
  IntegrationInstallResponse,
  ApiError,
  FormData
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (formData) => {
      const { data } = await apiClient.post<IntegrationInstallResponse>(
        '/integrations/upload-config',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } },
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.settings.integrations.types() });
    },
  });
}

export function useApiTokens(): UseQueryResult<ApiToken[], ApiError> {
  return useQuery({
    queryKey: queryKeys.settings.apiTokens.list(),
    queryFn: async () => {
      const { data } = await apiClient.get<ApiToken[]>('/api-tokens');
      return data;
    },
  });
}

export function useCreateApiToken(): UseMutationResult<
  ApiTokenWithRaw,
  ApiError,
  CreateApiTokenRequest
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<ApiTokenWithRaw>('/api-tokens', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.settings.apiTokens.list() });
    },
  });
}

export function useRevokeApiToken(): UseMutationResult<void, ApiError, string> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (tokenId) => {
      await apiClient.delete(`/api-tokens/${tokenId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.settings.apiTokens.list() });
    },
  });
}
