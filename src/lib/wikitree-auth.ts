import { isOnWikiTreeHost, WIKITREE_API_URL } from '@oaksjs/datasource';
import type { SearchCandidate } from '@oaksjs/shell';

const WIKITREE_APP_ID = 'topola-studio';
const USER_STORAGE_KEY = 'topola-studio:wikitree-user:v1';

/** Error thrown when a WikiTree API request returns a non-OK HTTP status. */
export class WikiTreeApiError extends Error {
  readonly status: number;
  readonly statusText: string;

  constructor(status: number, statusText: string) {
    super(`WikiTree API HTTP ${status} ${statusText}`);
    this.name = 'WikiTreeApiError';
    this.status = status;
    this.statusText = statusText;
  }
}

/** Authenticated WikiTree member session metadata cached in localStorage. */
export interface WikiTreeUser {
  userId: number;
  userName: string;
  displayName?: string;
}

/** Person profile entry returned by WikiTree `action=getWatchlist`. */
export interface WikiTreeWatchlistItem {
  id: number;
  name: string;
  displayName: string;
  birthYear?: string;
  deathYear?: string;
  isLiving?: boolean;
  touched?: string;
}

interface WikiTreeWatchlistResult {
  items: WikiTreeWatchlistItem[];
  totalCount: number;
}

type WikiTreeWatchlistOrder =
  'page_touched' | 'user_last_name_current' | 'user_name' | 'user_birth_date' | 'user_death_date';

function isLocalTestEnvironment(): boolean {
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') return true;
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1';
}

/**
 * Returns `true` when WikiTree clientLogin authentication is available
 * (i.e. running on `apps.wikitree.com` or another `*.wikitree.com` host).
 */
export function isWikiTreeAuthHost(): boolean {
  if (
    typeof window !== 'undefined' &&
    isLocalTestEnvironment() &&
    (window as { __topolaForceWikiTreeHost?: boolean }).__topolaForceWikiTreeHost === true
  ) {
    return true;
  }
  return isOnWikiTreeHost();
}

function getWikiTreeUserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  // On shared-origin apps.wikitree.com, isolate cached WikiTree user metadata to sessionStorage so
  // other third-party WikiTree apps on the same origin cannot read or tamper with the user ID/name.
  return isWikiTreeAuthHost() ? window.sessionStorage : window.localStorage;
}

/** Loads the cached WikiTree user from browser storage, if present and valid. */
export function loadStoredWikiTreeUser(): WikiTreeUser | null {
  try {
    const raw = getWikiTreeUserStorage()?.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WikiTreeUser> | null;
    if (
      parsed &&
      typeof parsed.userId === 'number' &&
      Number.isFinite(parsed.userId) &&
      parsed.userId > 0 &&
      typeof parsed.userName === 'string' &&
      parsed.userName.trim().length > 0
    ) {
      return {
        userId: parsed.userId,
        userName: parsed.userName.trim(),
        ...(typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? { displayName: parsed.displayName.trim() }
          : {}),
      };
    }
  } catch {
    // ignore storage / parse errors
  }
  return null;
}

/** Persists the authenticated WikiTree user in browser storage. */
export function saveStoredWikiTreeUser(user: WikiTreeUser): void {
  try {
    getWikiTreeUserStorage()?.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // ignore storage errors
  }
}

/** Removes the cached WikiTree user from browser storage. */
export function clearStoredWikiTreeUser(): void {
  try {
    getWikiTreeUserStorage()?.removeItem(USER_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function stripAuthCodeFromUrl(href: string): string {
  try {
    const url = new URL(href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return '';
    }
    url.searchParams.delete('authcode');
    return url.toString();
  } catch {
    return '';
  }
}

/** Builds the WikiTree `clientLogin` URL that redirects back to `returnUrl` with an `authcode`. */
export function buildWikiTreeLoginUrl(returnUrl?: string): string {
  const target = stripAuthCodeFromUrl(
    returnUrl ?? (typeof window !== 'undefined' ? window.location.href : ''),
  );
  const params = new URLSearchParams({
    action: 'clientLogin',
    appId: WIKITREE_APP_ID,
    returnURL: target,
  });
  return `${WIKITREE_API_URL}?${params.toString()}`;
}

/** Builds the WikiTree `clientLogin` logout URL that clears the `api.wikitree.com` session cookie. */
export function buildWikiTreeLogoutUrl(returnUrl?: string): string {
  const target = stripAuthCodeFromUrl(
    returnUrl ?? (typeof window !== 'undefined' ? window.location.href : ''),
  );
  const params = new URLSearchParams({
    action: 'clientLogin',
    appId: WIKITREE_APP_ID,
    doLogout: '1',
    returnURL: target,
  });
  return `${WIKITREE_API_URL}?${params.toString()}`;
}

/**
 * Extracts a year from a WikiTree date string (e.g. `"1926-04-21"` -> `"1926"`, `"0987-00-00"` -> `"987"`).
 * Returns `undefined` for empty or placeholder `"0000-00-00"` dates.
 */
function extractYear(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const isoMatch = raw.trim().match(/^(\d{4})(?:-|$)/);
  if (isoMatch) {
    const yearNum = Number(isoMatch[1]);
    return yearNum > 0 ? String(yearNum) : undefined;
  }
  const fallbackMatch = raw.match(/\b([1-9]\d{2,3})\b/);
  return fallbackMatch?.[1];
}

function formatWatchlistDisplayName(raw: Record<string, unknown>, fallbackId: string): string {
  const candidates = [raw.LongNamePrivate, raw.LongName, raw.RealName];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  const first = typeof raw.FirstName === 'string' ? raw.FirstName.trim() : '';
  const last =
    typeof raw.LastNameCurrent === 'string' && raw.LastNameCurrent.trim()
      ? raw.LastNameCurrent.trim()
      : typeof raw.LastNameAtBirth === 'string'
        ? raw.LastNameAtBirth.trim()
        : '';
  const combined = [first, last].filter(Boolean).join(' ');
  return combined || fallbackId;
}

async function postWikiTreeApi(
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<unknown> {
  const body = new URLSearchParams({
    ...params,
    appId: WIKITREE_APP_ID,
    format: 'json',
  });
  const resp = await fetch(WIKITREE_API_URL, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    },
    body: body.toString(),
    signal,
  });
  if (!resp.ok) {
    throw new WikiTreeApiError(resp.status, resp.statusText);
  }
  return resp.json();
}

function unwrapClientLoginPayload(json: unknown): Record<string, unknown> | null {
  const root = Array.isArray(json) ? json[0] : json;
  if (!root || typeof root !== 'object') return null;
  const rec = root as Record<string, unknown>;
  if (rec.clientLogin && typeof rec.clientLogin === 'object') {
    return rec.clientLogin as Record<string, unknown>;
  }
  return rec;
}

/**
 * Confirms a `clientLogin` redirect `authcode` with `api.wikitree.com`, establishing the
 * authenticated session cookie and returning the signed-in user's ID and WikiTree ID.
 */
export async function confirmWikiTreeAuthCode(
  authcode: string,
  signal?: AbortSignal,
): Promise<WikiTreeUser | null> {
  const json = await postWikiTreeApi(
    {
      action: 'clientLogin',
      authcode,
    },
    signal,
  );
  const payload = unwrapClientLoginPayload(json);
  if (!payload) return null;

  const result = String(payload.result ?? '').toLowerCase();
  if (result !== 'success' && result !== 'ok') {
    return null;
  }

  const rawUserName = payload.username ?? payload.user_name ?? payload.userName;
  const rawUserId = payload.userid ?? payload.user_id ?? payload.userId;
  const userName = typeof rawUserName === 'string' ? rawUserName.trim() : '';
  const userId = Number(rawUserId);
  if (!userName || !Number.isFinite(userId) || userId <= 0) {
    return null;
  }
  return { userId, userName };
}

/**
 * Verifies whether the cached `userId` still has an active session on `api.wikitree.com`.
 * Returns `true` if valid, `false` if the API reports the session is no longer logged in.
 */
export async function checkWikiTreeLogin(userId: number, signal?: AbortSignal): Promise<boolean> {
  const json = await postWikiTreeApi(
    {
      action: 'clientLogin',
      checkLogin: String(userId),
    },
    signal,
  );
  const payload = unwrapClientLoginPayload(json);
  if (!payload) return false;
  const result = String(payload.result ?? '').toLowerCase();
  return result === 'ok' || result === 'success';
}

/**
 * Fetches person profiles from the signed-in user's WikiTree Watchlist.
 * Defaults to sorting by `page_touched` so recently edited profiles appear first.
 */
export async function fetchWikiTreeWatchlist(options?: {
  limit?: number;
  offset?: number;
  order?: WikiTreeWatchlistOrder;
  signal?: AbortSignal;
}): Promise<WikiTreeWatchlistResult> {
  const json = await postWikiTreeApi(
    {
      action: 'getWatchlist',
      getPerson: '1',
      getSpace: '0',
      limit: String(options?.limit ?? 25),
      offset: String(options?.offset ?? 0),
      order: options?.order ?? 'page_touched',
      fields:
        'Id,Name,FirstName,MiddleName,LastNameAtBirth,LastNameCurrent,RealName,LongName,LongNamePrivate,BirthDate,DeathDate,IsLiving,Touched',
    },
    options?.signal,
  );

  const container = (Array.isArray(json) ? json[0] : json) as Record<string, unknown> | null;
  if (!container || typeof container !== 'object') {
    return { items: [], totalCount: 0 };
  }

  const rawList = Array.isArray(container.watchlist)
    ? container.watchlist
    : container.watchlist && typeof container.watchlist === 'object'
      ? Object.values(container.watchlist as Record<string, unknown>)
      : [];

  const items: WikiTreeWatchlistItem[] = [];
  const seen = new Set<string>();
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawName = rec.Name ?? rec.name;
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());

    const rawId = rec.Id ?? rec.id;
    const id = Number(rawId);
    const birthYear = extractYear(rec.BirthDate ?? rec.birth_date);
    const deathYear = extractYear(rec.DeathDate ?? rec.death_date);
    const isLiving =
      rec.IsLiving === 1 || rec.IsLiving === true || rec.IsLiving === '1' ? true : undefined;
    const touched =
      typeof rec.Touched === 'string'
        ? rec.Touched
        : typeof rec.page_touched === 'string'
          ? rec.page_touched
          : undefined;

    items.push({
      id: Number.isFinite(id) ? id : 0,
      name,
      displayName: formatWatchlistDisplayName(rec, name),
      ...(birthYear ? { birthYear } : {}),
      ...(deathYear ? { deathYear } : {}),
      ...(isLiving !== undefined ? { isLiving } : {}),
      ...(touched ? { touched } : {}),
    });
  }

  const offset = options?.offset ?? 0;
  const totalCountRaw = Number(container.watchlistCount);
  const minTotal = offset + items.length;
  const totalCount =
    Number.isFinite(totalCountRaw) && totalCountRaw >= minTotal ? totalCountRaw : minTotal;

  return { items, totalCount };
}

/** Converts Watchlist items into `SearchCandidate` entries for local `PersonSearch` indexing. */
export function watchlistToSearchCandidates(
  items: readonly WikiTreeWatchlistItem[],
): SearchCandidate[] {
  return items.map((item) => {
    const birthYearNum = item.birthYear ? Number(item.birthYear) : undefined;
    const deathYearNum = item.deathYear ? Number(item.deathYear) : undefined;
    return {
      id: item.name,
      name: item.displayName,
      source: 'local',
      ...(birthYearNum && Number.isFinite(birthYearNum) ? { birthYear: birthYearNum } : {}),
      ...(deathYearNum && Number.isFinite(deathYearNum) ? { deathYear: deathYearNum } : {}),
    };
  });
}

const WIKITREE_API_PARSED = new URL(WIKITREE_API_URL);

/**
 * Wraps `fetch` so direct requests to `api.wikitree.com` include session cookies
 * (`credentials: 'include'`), unlocking private/Trusted List profiles on `apps.wikitree.com`.
 */
export function createCredentialedWikiTreeFetch(): typeof fetch {
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    try {
      const parsed = new URL(rawUrl, WIKITREE_API_PARSED.origin);
      if (
        parsed.origin === WIKITREE_API_PARSED.origin &&
        parsed.pathname === WIKITREE_API_PARSED.pathname
      ) {
        return fetch(input, { ...init, credentials: 'include' });
      }
    } catch {
      // fall through to uncredentialed fetch
    }
    return fetch(input, init);
  };
}
