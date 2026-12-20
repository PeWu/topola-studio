import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { i18n, type StudioLocale } from '../i18n.js';
import type { PersonSearchEngine } from '../lib/person-search.js';
import type { SourceSpec } from '../lib/url-state.js';
import {
  buildWikiTreeLoginUrl,
  buildWikiTreeLogoutUrl,
  checkWikiTreeLogin,
  clearStoredWikiTreeUser,
  confirmWikiTreeAuthCode,
  fetchWikiTreeWatchlist,
  isWikiTreeAuthHost,
  loadStoredWikiTreeUser,
  saveStoredWikiTreeUser,
  watchlistToSearchCandidates,
  WikiTreeApiError,
  type WikiTreeUser,
  type WikiTreeWatchlistItem,
} from '../lib/wikitree-auth.js';

interface UseWikiTreeAuthOptions {
  isStaticMode: boolean;
  localeRef: MutableRefObject<StudioLocale>;
  sourceSpecRef: MutableRefObject<SourceSpec>;
  searchEngine: PersonSearchEngine;
  setWorkspaceToastError?: Dispatch<SetStateAction<string | null>>;
  onAuthConfirmed?: () => void;
}

/** Manages WikiTree `clientLogin` session state, `authcode` confirmation, and Watchlist loading. */
export function useWikiTreeAuth({
  isStaticMode,
  localeRef,
  sourceSpecRef,
  searchEngine,
  setWorkspaceToastError,
  onAuthConfirmed,
}: UseWikiTreeAuthOptions) {
  const onWikiTreeAuthHost = isWikiTreeAuthHost();
  const initialWikiTreeAuthCodeRef = useRef<string | null>(
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('authcode')
      : null,
  );
  const [wtUser, setWtUser] = useState<WikiTreeUser | null>(() =>
    onWikiTreeAuthHost ? loadStoredWikiTreeUser() : null,
  );
  const [wtAuthChecking, setWtAuthChecking] = useState(false);
  const [wtWatchlist, setWtWatchlist] = useState<WikiTreeWatchlistItem[]>([]);
  const [wtWatchlistTotal, setWtWatchlistTotal] = useState(0);
  const [wtWatchlistLoading, setWtWatchlistLoading] = useState(false);
  const [wtWatchlistError, setWtWatchlistError] = useState<string | null>(null);
  const wtUserRef = useRef<WikiTreeUser | null>(wtUser);
  const wtWatchlistRef = useRef<WikiTreeWatchlistItem[]>(wtWatchlist);
  const onAuthConfirmedRef = useRef(onAuthConfirmed);
  onAuthConfirmedRef.current = onAuthConfirmed;
  const setWorkspaceToastErrorRef = useRef(setWorkspaceToastError);
  setWorkspaceToastErrorRef.current = setWorkspaceToastError;
  const manualWatchlistAbortRef = useRef<AbortController | null>(null);

  const loadWikiTreeWatchlist = useCallback(
    async (signal?: AbortSignal) => {
      let effectiveSignal = signal;
      if (!effectiveSignal) {
        manualWatchlistAbortRef.current?.abort();
        const ac = new AbortController();
        manualWatchlistAbortRef.current = ac;
        effectiveSignal = ac.signal;
      }
      setWtWatchlistLoading(true);
      setWtWatchlistError(null);
      try {
        const { items, totalCount } = await fetchWikiTreeWatchlist({
          limit: 25,
          order: 'page_touched',
          signal: effectiveSignal,
        });
        if (effectiveSignal.aborted) return;
        setWtWatchlist(items);
        setWtWatchlistTotal(totalCount);
        wtWatchlistRef.current = items;
        if (sourceSpecRef.current.kind === 'wikitree' && items.length > 0) {
          searchEngine.upsert(watchlistToSearchCandidates(items));
        }
      } catch (err) {
        if (effectiveSignal.aborted) return;
        const msg =
          err instanceof WikiTreeApiError
            ? i18n.t('errWikiTreeApiError', { lng: localeRef.current, status: err.status })
            : err instanceof Error
              ? err.message
              : String(err);
        setWtWatchlistError(msg);
      } finally {
        if (!effectiveSignal.aborted) {
          setWtWatchlistLoading(false);
        }
      }
    },
    [localeRef, searchEngine, sourceSpecRef],
  );

  useEffect(() => {
    return () => {
      manualWatchlistAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!onWikiTreeAuthHost || isStaticMode) return;
    const ac = new AbortController();
    const authcode = initialWikiTreeAuthCodeRef.current;

    if (authcode) {
      initialWikiTreeAuthCodeRef.current = null;
      try {
        const cleanUrl = new URL(window.location.href);
        if (cleanUrl.searchParams.has('authcode')) {
          cleanUrl.searchParams.delete('authcode');
          window.history.replaceState(null, '', cleanUrl.toString());
        }
      } catch {
        // ignore URL cleanup errors
      }
      setWtAuthChecking(true);
      void confirmWikiTreeAuthCode(authcode, ac.signal)
        .then((user) => {
          if (ac.signal.aborted) return;
          if (user) {
            saveStoredWikiTreeUser(user);
            setWtUser(user);
            wtUserRef.current = user;
            onAuthConfirmedRef.current?.();
          }
        })
        .catch(() => {
          if (ac.signal.aborted) return;
          setWorkspaceToastErrorRef.current?.(
            i18n.t('errWikiTreeAuthFailed', { lng: localeRef.current }),
          );
        })
        .finally(() => {
          if (!ac.signal.aborted) {
            setWtAuthChecking(false);
          }
        });
    } else if (wtUserRef.current) {
      const cachedUserId = wtUserRef.current.userId;
      void checkWikiTreeLogin(cachedUserId, ac.signal)
        .then((valid) => {
          if (ac.signal.aborted) return;
          if (!valid) {
            clearStoredWikiTreeUser();
            setWtUser(null);
            wtUserRef.current = null;
            setWtWatchlist([]);
            setWtWatchlistTotal(0);
            wtWatchlistRef.current = [];
          }
        })
        .catch(() => {
          // keep cached user on transient network failure
        });
    }

    return () => ac.abort();
  }, [onWikiTreeAuthHost, isStaticMode]);

  useEffect(() => {
    if (!onWikiTreeAuthHost || isStaticMode || !wtUser) {
      setWtWatchlist([]);
      setWtWatchlistTotal(0);
      setWtWatchlistError(null);
      wtWatchlistRef.current = [];
      return;
    }
    const ac = new AbortController();
    void loadWikiTreeWatchlist(ac.signal);
    return () => ac.abort();
  }, [onWikiTreeAuthHost, isStaticMode, wtUser?.userId, loadWikiTreeWatchlist]);

  const handleWikiTreeLogin = useCallback(() => {
    window.location.assign(buildWikiTreeLoginUrl());
  }, []);

  const handleWikiTreeLogout = useCallback(() => {
    clearStoredWikiTreeUser();
    setWtUser(null);
    wtUserRef.current = null;
    setWtWatchlist([]);
    setWtWatchlistTotal(0);
    wtWatchlistRef.current = [];
    window.location.assign(buildWikiTreeLogoutUrl());
  }, []);

  return {
    onWikiTreeAuthHost,
    wtUser,
    wtUserRef,
    wtAuthChecking,
    wtWatchlist,
    wtWatchlistRef,
    wtWatchlistTotal,
    wtWatchlistLoading,
    wtWatchlistError,
    loadWikiTreeWatchlist,
    handleWikiTreeLogin,
    handleWikiTreeLogout,
  };
}
