import { isOnWikiTreeHost, WIKITREE_API_URL } from '@oaksjs/datasource';

export const WIKITREE_AUTH_STORAGE_KEY = 'topola-studio:wikitree-auth:v1';
export const WIKITREE_STUDIO_APP_ID = 'topola-studio';

export interface WikiTreeAuthUser {
  userId: string;
  userName: string;
}

export type WikiTreeCheckLoginStatus = 'ok' | 'logged_out' | 'error';

export interface WikiTreeBootAuthResult {
  user: WikiTreeAuthUser | null;
  loginError: boolean;
}

interface RawClientLoginResponse {
  clientLogin?: {
    result?: string;
    userid?: number | string;
    username?: string;
    checkLogin?: number | string;
  };
}

/** Reads the locally cached WikiTree user info from `localStorage`. */
export function loadStoredWikiTreeAuth(): WikiTreeAuthUser | null {
  try {
    const raw = window.localStorage.getItem(WIKITREE_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WikiTreeAuthUser>;
    if (
      parsed &&
      typeof parsed.userId === 'string' &&
      parsed.userId.trim() !== '' &&
      typeof parsed.userName === 'string' &&
      parsed.userName.trim() !== ''
    ) {
      return { userId: parsed.userId.trim(), userName: parsed.userName.trim() };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

/** Persists the authenticated WikiTree user info to `localStorage`. */
export function saveStoredWikiTreeAuth(user: WikiTreeAuthUser): void {
  try {
    window.localStorage.setItem(WIKITREE_AUTH_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // ignore storage errors
  }
}

/** Clears any locally cached WikiTree user info from `localStorage`. */
export function clearStoredWikiTreeAuth(): void {
  try {
    window.localStorage.removeItem(WIKITREE_AUTH_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Builds a clean `returnURL` from `currentHref`, stripping any stale `authcode`
 * query parameter and optionally applying query parameter overrides (e.g. `source`).
 */
export function buildWikiTreeReturnUrl(
  currentHref: string = typeof window !== 'undefined' ? window.location.href : '',
  extraParams?: Record<string, string | null>,
): string {
  const url = new URL(currentHref);
  url.searchParams.delete('authcode');
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      if (v === null) {
        url.searchParams.delete(k);
      } else {
        url.searchParams.set(k, v);
      }
    }
  }
  return url.toString();
}

/** Builds the WikiTree `action=clientLogin` redirect URL to initiate sign-in. */
export function buildWikiTreeLoginUrl(returnUrl: string = buildWikiTreeReturnUrl()): string {
  const url = new URL(WIKITREE_API_URL);
  url.searchParams.set('action', 'clientLogin');
  url.searchParams.set('returnURL', returnUrl);
  return url.toString();
}

/** Builds the WikiTree `action=clientLogin&doLogout=1` redirect URL to terminate the API session. */
export function buildWikiTreeLogoutUrl(returnUrl: string = buildWikiTreeReturnUrl()): string {
  const url = new URL(WIKITREE_API_URL);
  url.searchParams.set('action', 'clientLogin');
  url.searchParams.set('doLogout', '1');
  url.searchParams.set('returnURL', returnUrl);
  return url.toString();
}

/**
 * Extracts `authcode` from `window.location.search` and removes it from the address bar
 * via `history.replaceState` so it isn't leaked or re-processed on reload.
 */
export function extractAndStripAuthCode(): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const authcode = url.searchParams.get('authcode')?.trim() || null;
  if (!authcode) return null;
  url.searchParams.delete('authcode');
  try {
    window.history.replaceState(window.history.state, '', url.toString());
  } catch {
    // ignore history errors
  }
  return authcode;
}

/**
 * Exchanges a returned `authcode` via `POST action=clientLogin` with `credentials: 'include'`
 * to confirm the authenticated WikiTree session and retrieve `{ userId, userName }`.
 */
export async function confirmWikiTreeAuthCode(
  authcode: string,
  appId: string = WIKITREE_STUDIO_APP_ID,
  fetchImpl: typeof fetch = fetch,
): Promise<WikiTreeAuthUser | null> {
  const body = new URLSearchParams({
    action: 'clientLogin',
    authcode,
    appId,
    format: 'json',
  });
  const resp = await fetchImpl(WIKITREE_API_URL, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!resp.ok) return null;
  const json = (await resp.json()) as RawClientLoginResponse | RawClientLoginResponse[];
  const payload = Array.isArray(json) ? json[0] : json;
  const cl = payload?.clientLogin;
  if (!cl || typeof cl.result !== 'string' || cl.result.toLowerCase() !== 'success') {
    return null;
  }
  const userId = cl.userid !== undefined && cl.userid !== null ? String(cl.userid).trim() : '';
  const userName = typeof cl.username === 'string' ? cl.username.trim() : '';
  if (!userId || !userName) return null;
  return { userId, userName };
}

/**
 * Verifies whether `userId` still has an active session cookie on `api.wikitree.com`
 * via `POST action=clientLogin&checkLogin=<userId>` with `credentials: 'include'`.
 */
export async function checkWikiTreeLogin(
  userId: string,
  appId: string = WIKITREE_STUDIO_APP_ID,
  fetchImpl: typeof fetch = fetch,
): Promise<WikiTreeCheckLoginStatus> {
  try {
    const body = new URLSearchParams({
      action: 'clientLogin',
      checkLogin: userId,
      appId,
      format: 'json',
    });
    const resp = await fetchImpl(WIKITREE_API_URL, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!resp.ok) return 'error';
    const json = (await resp.json()) as RawClientLoginResponse | RawClientLoginResponse[];
    const payload = Array.isArray(json) ? json[0] : json;
    const result = payload?.clientLogin?.result;
    if (typeof result === 'string' && result.toLowerCase() === 'ok') {
      return 'ok';
    }
    return 'logged_out';
  } catch {
    return 'error';
  }
}

/**
 * Wraps `fetch` to attach `credentials: 'include'` exclusively for direct requests
 * to `api.wikitree.com` (leaving photo/other-origin requests untouched).
 */
export function createWikiTreeCredentialedFetch(baseFetch: typeof fetch = fetch): typeof fetch {
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let isWikiTreeApi = false;
    try {
      const parsed = new URL(
        urlStr,
        typeof window !== 'undefined' ? window.location.href : undefined,
      );
      isWikiTreeApi = parsed.hostname === 'api.wikitree.com';
    } catch {
      isWikiTreeApi = false;
    }
    if (!isWikiTreeApi) {
      return baseFetch(input, init);
    }
    return baseFetch(input, { ...init, credentials: 'include' });
  };
}

/**
 * Runs on app startup when hosted on `apps.wikitree.com` (`isOnWikiTreeHost()`):
 * 1. If `?authcode=...` is present in the URL, strips it and confirms the login with WikiTree.
 * 2. Otherwise, if a stored user exists in `localStorage`, verifies it with `checkLogin`.
 */
export async function initWikiTreeAuthOnBoot(
  fetchImpl: typeof fetch = fetch,
): Promise<WikiTreeBootAuthResult> {
  if (!isOnWikiTreeHost()) {
    return { user: null, loginError: false };
  }

  const authcode = extractAndStripAuthCode();
  if (authcode) {
    try {
      const user = await confirmWikiTreeAuthCode(authcode, WIKITREE_STUDIO_APP_ID, fetchImpl);
      if (user) {
        saveStoredWikiTreeAuth(user);
        return { user, loginError: false };
      }
    } catch {
      // fall through to loginError
    }
    clearStoredWikiTreeAuth();
    return { user: null, loginError: true };
  }

  const stored = loadStoredWikiTreeAuth();
  if (!stored) {
    return { user: null, loginError: false };
  }

  const status = await checkWikiTreeLogin(stored.userId, WIKITREE_STUDIO_APP_ID, fetchImpl);
  if (status === 'ok') {
    return { user: stored, loginError: false };
  }
  if (status === 'logged_out') {
    clearStoredWikiTreeAuth();
    return { user: null, loginError: false };
  }
  // Transient network error: preserve cached state without clearing it
  return { user: stored, loginError: false };
}
