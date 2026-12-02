import type { AppTheme } from '@/theme';

/** Holder assignment type → icon / label / chip colors (mirrors web utils/spoolHolderTypes.js). */
export function assignmentMeta(type: string | undefined, colors: AppTheme['colors']) {
  switch (type) {
    case 'PRINTER':
      return { icon: 'printer-3d', label: 'Printer', bg: colors.infoContainer, fg: colors.onInfoContainer };
    case 'STORAGE':
      return { icon: 'archive', label: 'Storage', bg: colors.successContainer, fg: colors.onSuccessContainer };
    case 'INGEST_POINT':
      return { icon: 'tray-arrow-down', label: 'Ingest Point', bg: colors.warningContainer, fg: colors.onWarningContainer };
    default:
      return { icon: 'help', label: type ?? '—', bg: colors.surfaceVariant, fg: colors.onSurfaceVariant };
  }
}
