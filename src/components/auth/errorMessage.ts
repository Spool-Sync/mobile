// Auth-screen error helpers. Normalizes the various error shapes that can reach
// a screen (the apiClient `ApiError` object, a thrown Error, or anything else)
// into a friendly, user-facing string.

import type { ApiError } from '@/lib/apiClient';

/** Type guard for the normalized apiClient error shape. */
function isApiError(value: unknown): value is ApiError {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    'message' in value
  );
}

/**
 * Map an unknown thrown value to a friendly message for the login flow.
 * Distinguishes bad credentials, a wrong/unreachable host, and generic errors.
 */
export function loginErrorMessage(err: unknown): string {
  if (isApiError(err)) {
    if (err.status === 401 || err.status === 403) {
      return 'Incorrect email or password.';
    }
    if (err.status === 404) {
      return "Couldn't reach the login endpoint — check the server host.";
    }
    if (err.status === null) {
      return "Can't reach the server. Check the host and your connection.";
    }
    return err.message || 'Sign in failed. Please try again.';
  }
  if (err instanceof Error) return err.message;
  return 'Sign in failed. Please try again.';
}

/** Generic message extractor for any auth/onboarding error. */
export function authErrorMessage(err: unknown): string {
  if (isApiError(err)) {
    if (err.status === null) {
      return "Can't reach the server. Check the host and your connection.";
    }
    return err.message || 'Something went wrong. Please try again.';
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}
