// Shared presentational helpers for spool components/screens.
// Pure functions only — no API access here.
import type { OrderStatus, Spool } from '@/types';

/** Human-readable label for an OrderStatus value. */
export function orderStatusLabel(status: OrderStatus | undefined | null): string {
  if (!status) return 'Unknown';
  switch (status) {
    case 'IN_STOCK':
      return 'In stock';
    case 'ORDERED':
      return 'Ordered';
    case 'OUT_OF_STOCK':
      return 'Out of stock';
    case 'TO_ORDER':
      return 'To order';
    case 'DISCONTINUED':
      return 'Discontinued';
    default:
      // Fall back to a title-cased version of an unknown server value.
      return String(status)
        .toLowerCase()
        .split('_')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
        .join(' ');
  }
}

/** Known order-status options for filter/select controls. */
export const ORDER_STATUS_OPTIONS: OrderStatus[] = [
  'IN_STOCK',
  'ORDERED',
  'OUT_OF_STOCK',
  'TO_ORDER',
  'DISCONTINUED',
];

/** Fraction of filament remaining (0..1), clamped. Returns null if unknown. */
export function remainingFraction(spool: Pick<Spool, 'currentWeight_g' | 'initialWeight_g'>):
  | number
  | null {
  const initial = spool.initialWeight_g;
  if (!initial || initial <= 0) return null;
  const frac = spool.currentWeight_g / initial;
  if (Number.isNaN(frac)) return null;
  return Math.max(0, Math.min(1, frac));
}

/** A compact display title for a spool, derived from its filament type. */
export function spoolTitle(spool: Pick<Spool, 'spoolId' | 'filamentType'>): string {
  const ft = spool.filamentType;
  if (ft) {
    const brandName = [ft.brand, ft.name].filter(Boolean).join(' ');
    return brandName || ft.material || spool.spoolId;
  }
  return spool.spoolId;
}

/**
 * Validate a hex color (#rgb / #rrggbb). Returns a usable color string or a
 * neutral fallback so a swatch never crashes the renderer.
 */
export function safeColorHex(colorHex: string | undefined | null, fallback = '#9E9E9E'): string {
  if (!colorHex) return fallback;
  const c = colorHex.startsWith('#') ? colorHex : `#${colorHex}`;
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c) ? c : fallback;
}

/** Round grams for display (no decimals for whole numbers). */
export function formatGrams(value: number | undefined | null): string {
  if (value == null || Number.isNaN(value)) return '—';
  return `${Math.round(value)} g`;
}

/** Format an ISO date string for compact display; falls back to the raw value. */
export function formatDate(iso: string | undefined | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Format an ISO date string with time. */
export function formatDateTime(iso: string | undefined | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
