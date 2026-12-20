import type { ServerVaultStatusState } from './github';

export function isLoginBlockedState(
  state: ServerVaultStatusState | 'unknown' | null,
): boolean {
  return state === 'sign_in_required' || state === 'unauthorized';
}

/**
 * A previously confirmed session may be reused only when the status check could not run.
 * A login-gate redirect, HTML sign-in page, or 401 must not be treated as still signed in.
 */
export function shouldReusePersistedServerSession(
  statusState: ServerVaultStatusState | null,
  persistedConfirmed: boolean,
): boolean {
  if (!persistedConfirmed) return false;
  if (statusState === null || statusState === 'unavailable') return true;
  return false;
}

export function shouldKeepLocalVaultVisible(options: {
  serverReady: boolean;
  hasPat: boolean;
  hasLocalCache: boolean;
  online: boolean;
  loginBlocked: boolean;
}): boolean {
  if (options.serverReady || options.hasPat) return true;
  if (!options.hasLocalCache) return false;
  return !options.online || options.loginBlocked;
}
