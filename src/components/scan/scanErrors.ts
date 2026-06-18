/**
 * Maps low-level NFC / scan failures into user-facing copy.
 *
 * iOS CoreNFC surfaces a handful of distinct conditions through
 * react-native-nfc-manager. There is no stable error-code contract across
 * versions, so we match defensively on message text and known shapes.
 */

export type ScanErrorKind =
  | 'unsupported'
  | 'disabled'
  | 'cancelled'
  | 'timeout'
  | 'no-tag'
  | 'unknown';

export interface FriendlyScanError {
  kind: ScanErrorKind;
  title: string;
  message: string;
}

function messageOf(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object' && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  return '';
}

/** Classify a thrown scan error. `supported`/`enabled` are pre-checked flags. */
export function classifyScanError(
  err: unknown,
  flags?: { supported?: boolean; enabled?: boolean },
): FriendlyScanError {
  if (flags?.supported === false) {
    return {
      kind: 'unsupported',
      title: 'NFC not available',
      message:
        'This device does not support NFC scanning. You can still enter a tag UID manually below.',
    };
  }
  if (flags?.enabled === false) {
    return {
      kind: 'disabled',
      title: 'NFC is turned off',
      message: 'Enable NFC in your device settings, then try again.',
    };
  }

  const raw = messageOf(err).toLowerCase();

  // iOS: user dismissed the system scan sheet, or app cancelled the session.
  if (
    raw.includes('cancel') ||
    raw.includes('user') ||
    raw.includes('session invalidated by user') ||
    raw.includes('uicancel')
  ) {
    return {
      kind: 'cancelled',
      title: 'Scan cancelled',
      message: 'No problem — tap to scan again whenever you are ready.',
    };
  }

  if (raw.includes('timeout') || raw.includes('timed out') || raw.includes('time out')) {
    return {
      kind: 'timeout',
      title: 'Scan timed out',
      message: 'We did not detect a tag in time. Hold the spool tag near the top of your phone and try again.',
    };
  }

  if (
    raw.includes('no nfc tag') ||
    raw.includes('no readable identifier') ||
    raw.includes('not found') ||
    raw.includes('no tag')
  ) {
    return {
      kind: 'no-tag',
      title: 'Could not read tag',
      message: 'The tag did not return a readable identifier. Reposition the spool and try again.',
    };
  }

  return {
    kind: 'unknown',
    title: 'Scan failed',
    message: messageOf(err) || 'Something went wrong while scanning. Please try again.',
  };
}
