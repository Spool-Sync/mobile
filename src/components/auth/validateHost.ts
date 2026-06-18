// Client-side validation + normalization for the self-hosted server URL entered
// during onboarding. The canonical normalization (trailing-slash strip) lives in
// `@/lib/config`; this adds a scheme default and a basic shape check so we can
// give the user immediate feedback before persisting.

import { normalizeHost } from '@/lib/config';

export interface HostValidationResult {
  /** The cleaned-up value to persist via auth.setHost(), if valid. */
  value: string;
  /** A user-facing error, or null when the input is acceptable. */
  error: string | null;
}

/**
 * Validate and normalize a user-entered host. Prepends `https://` when no scheme
 * is given, strips trailing slashes, and checks for a parseable http(s) origin.
 */
export function validateHost(raw: string): HostValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: '', error: 'Enter your SpoolSync server URL.' };
  }

  // Default to https when the user omits the scheme.
  const withScheme = /^[a-zA-Z][\w+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { value: trimmed, error: "That doesn't look like a valid URL." };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { value: trimmed, error: 'URL must start with http:// or https://.' };
  }
  if (!parsed.hostname) {
    return { value: trimmed, error: 'URL is missing a host name.' };
  }

  // Rebuild a clean origin (drops any path/query the user may have pasted),
  // then run it through the shared normalizer.
  const origin = `${parsed.protocol}//${parsed.host}`;
  return { value: normalizeHost(origin), error: null };
}
