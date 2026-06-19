import type { AppTheme } from '@/theme';

export interface StatusTone {
  bg: string;
  fg: string;
  dot: string;
}

/** Color tone for a printer status chip, mirroring the web status colors. */
export function printerStatusTone(theme: AppTheme, status: string | undefined): StatusTone {
  const s = (status ?? '').toUpperCase();
  if (s === 'PRINTING' || s === 'OPERATIONAL')
    return {
      bg: theme.colors.successContainer,
      fg: theme.colors.onSuccessContainer,
      dot: theme.colors.success,
    };
  if (s === 'PAUSED')
    return {
      bg: theme.colors.warningContainer,
      fg: theme.colors.onWarningContainer,
      dot: theme.colors.warning,
    };
  if (s === 'ERROR' || s === 'OFFLINE')
    return {
      bg: theme.colors.errorContainer,
      fg: theme.colors.onErrorContainer,
      dot: theme.colors.error,
    };
  return {
    bg: theme.colors.surfaceVariant,
    fg: theme.colors.onSurfaceVariant,
    dot: theme.colors.onSurfaceVariant,
  };
}

/** Title-cased status label. */
export function printerStatusLabel(status: string | undefined): string {
  if (!status) return 'Unknown';
  const s = status.toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
