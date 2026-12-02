import type { OrderStatus, SpoolListParams } from '@/types';

/**
 * Centralized react-query key factory. Every query/mutation in the app uses
 * these so invalidation stays consistent. Screen agents: do NOT invent ad-hoc keys.
 */
export const queryKeys = {
  me: () => ['me'] as const,
  preferences: () => ['preferences'] as const,

  auth: {
    // Keyed by host so switching servers re-checks SSO availability.
    oidcStatus: (host: string) => ['auth', 'oidc-status', host] as const,
    // Keyed by host: whether that server allows self-service sign-up.
    registrationStatus: (host: string) => ['auth', 'registration', host] as const,
  },

  spools: {
    all: () => ['spools'] as const,
    list: (params?: SpoolListParams) => ['spools', 'list', params ?? {}] as const,
    detail: (spoolId: string) => ['spools', 'detail', spoolId] as const,
    history: (spoolId: string) => ['spools', 'history', spoolId] as const,
    byNfc: (nfcTagId: string) => ['spools', 'by-nfc', nfcTagId] as const,
    filters: () => ['spools', 'filters'] as const,
    usageTrend: () => ['spools', 'usage-trend'] as const,
    usageTrendByType: () => ['spools', 'usage-trend-by-type'] as const,
  },

  filamentTypes: Object.assign(() => ['filament-types'] as const, {
    brands: () => ['filament-types', 'brands'] as const,
    materialTypes: (brand: string) => ['filament-types', 'material-types', brand] as const,
    materials: (brand: string, materialType: string) =>
      ['filament-types', 'materials', brand, materialType] as const,
    variants: (brand: string, materialType: string, name: string) =>
      ['filament-types', 'variants', brand, materialType, name] as const,
  }),

  printers: Object.assign(() => ['printers'] as const, {
    all: () => ['printers'] as const,
    detail: (printerId: string) => ['printers', 'detail', printerId] as const,
    tune: (printerId: string) => ['printers', 'tune', printerId] as const,
    firmwareUpdates: () => ['printers', 'firmware-updates'] as const,
    firmwareAvailable: (printerId: string) =>
      ['printers', 'firmware-available', printerId] as const,
  }),

  storageLocations: Object.assign(() => ['storage-locations'] as const, {
    all: () => ['storage-locations'] as const,
    detail: (locationId: string) => ['storage-locations', 'detail', locationId] as const,
  }),

  orders: {
    all: () => ['orders'] as const,
    list: (status?: OrderStatus) => ['orders', 'list', status ?? null] as const,
    detail: (orderId: string) => ['orders', 'detail', orderId] as const,
  },

  spoolHolders: {
    all: () => ['spool-holders'] as const,
    scales: () => ['spool-holders', 'scales'] as const,
    list: () => ['spool-holders', 'list'] as const,
    detail: (spoolHolderId: string) => ['spool-holders', 'detail', spoolHolderId] as const,
  },

  esp32Devices: {
    all: () => ['esp32-devices'] as const,
    list: () => ['esp32-devices', 'list'] as const,
    detail: (deviceId: string) => ['esp32-devices', 'detail', deviceId] as const,
  },

  files: {
    all: () => ['files'] as const,
    list: () => ['files', 'list'] as const,
    detail: (fileId: string) => ['files', 'detail', fileId] as const,
  },

  timelapses: {
    all: () => ['timelapses'] as const,
    list: () => ['timelapses', 'list'] as const,
    byPrinter: (printerId: string) => ['timelapses', 'by-printer', printerId] as const,
  },

  users: {
    all: () => ['users'] as const,
    list: () => ['users', 'list'] as const,
    detail: (userId: string) => ['users', 'detail', userId] as const,
  },

  roles: {
    all: () => ['roles'] as const,
    list: () => ['roles', 'list'] as const,
    detail: (roleId: string) => ['roles', 'detail', roleId] as const,
    permissions: () => ['roles', 'permissions'] as const,
  },

  settings: {
    oidcConfig: () => ['settings', 'oidc-config'] as const,
    registration: () => ['settings', 'registration'] as const,
    integrations: {
      all: () => ['integrations'] as const,
      types: () => ['integrations', 'types'] as const,
      status: (typeId: string) => ['integrations', 'status', typeId] as const,
    },
    apiTokens: {
      all: () => ['api-tokens'] as const,
      list: () => ['api-tokens', 'list'] as const,
    },
  },
} as const;
