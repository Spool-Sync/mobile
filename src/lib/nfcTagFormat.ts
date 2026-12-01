import type { NfcTagFormat } from '@/types';

/** Short chip label for a linked tag. Unknown formats read as plain NFC. */
export function nfcTagFormatLabel(format?: NfcTagFormat | null): string {
  return format === 'OPENPRINTTAG' ? 'OpenPrintTag' : 'NFC';
}

/** Icon for a linked tag (MaterialCommunityIcons). */
export function nfcTagFormatIcon(format?: NfcTagFormat | null): string {
  if (format === 'OPENPRINTTAG') return 'tag-text';
  if (format === 'NFC') return 'nfc-variant';
  return 'nfc';
}

/** One-line description for the spool details. */
export function nfcTagFormatDescription(format?: NfcTagFormat | null): string {
  if (format === 'OPENPRINTTAG') return 'OpenPrintTag (carries filament data)';
  if (format === 'NFC') return 'Plain NFC (chip UID only)';
  return 'Not recorded — rescan the tag to detect it';
}
