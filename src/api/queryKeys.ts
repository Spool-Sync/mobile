import type { SpoolListParams } from '@/types';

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

  filamentTypes: () => ['filament-types'] as const,
  printers: () => ['printers'] as const,
  storageLocations: () => ['storage-locations'] as const,
} as const;
