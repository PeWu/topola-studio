import type { DataSource, SearchCandidate } from '@oaksjs/shell';
import { AlertCircle, Loader2, Search, X } from 'lucide-react';
import { memo, useDeferredValue, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FOCUS_SEARCH_EVENT } from '../hooks/useStudioUtilities.js';
import type { PersonSearchEngine } from '../lib/person-search.js';

interface Props {
  searchEngine: PersonSearchEngine;
  dataSource: DataSource | null;
  rootPersonId?: string | null;
  onSelectPerson: (personId: string) => void;
  compact?: boolean;
}

/** Hybrid local/remote person search combobox with keyboard navigation to focus a person in the tree. */
export const PersonSearch = memo(function PersonSearch({
  searchEngine,
  dataSource,
  rootPersonId = null,
  onSelectPerson,
  compact = false,
}: Props) {
  const { t } = useTranslation();
  const listboxId = useId();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [open, setOpen] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [results, setResults] = useState<SearchCandidate[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusRef = useRef<'first' | 'last' | null>(null);

  useEffect(() => {
    const onDocPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setMobileExpanded(false);
        setActiveIndex(-1);
      }
    };
    const onWindowBlur = () => {
      window.requestAnimationFrame(() => {
        if (document.activeElement?.tagName === 'IFRAME') {
          setOpen(false);
          setMobileExpanded(false);
          setActiveIndex(-1);
        }
      });
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    if (open || mobileExpanded) {
      window.addEventListener('blur', onWindowBlur);
    }
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [open, mobileExpanded]);

  useEffect(() => {
    setQuery('');
    setOpen(false);
    setMobileExpanded(false);
    setActiveIndex(-1);
    setResults([]);
    setLoadingRemote(false);
    setRemoteError(false);
  }, [dataSource]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [query, open]);

  const highlightOption = (idx: number) => {
    if (idx < 0 || idx >= results.length) return;
    setActiveIndex(idx);
    optionRefs.current[idx]?.scrollIntoView({ block: 'nearest' });
  };

  useEffect(() => {
    if (!open || results.length === 0 || !pendingFocusRef.current) return;
    const mode = pendingFocusRef.current;
    pendingFocusRef.current = null;
    highlightOption(mode === 'first' ? 0 : results.length - 1);
  }, [open, results]);

  useEffect(() => {
    const focusSearchInput = (selectAll: boolean) => {
      setMobileExpanded(true);
      window.setTimeout(() => {
        inputRef.current?.focus();
        if (selectAll) inputRef.current?.select();
      }, 0);
      setOpen(true);
    };
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusSearchInput(true);
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        focusSearchInput(false);
      }
    };
    const onForwardedFocusSearch = () => {
      if (document.querySelector('[role="dialog"]')) return;
      focusSearchInput(true);
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    window.addEventListener(FOCUS_SEARCH_EVENT, onForwardedFocusSearch);
    return () => {
      window.removeEventListener('keydown', onGlobalKeyDown);
      window.removeEventListener(FOCUS_SEARCH_EVENT, onForwardedFocusSearch);
    };
  }, []);

  const selectResult = (personId: string) => {
    onSelectPerson(personId);
    setQuery('');
    setOpen(false);
    setMobileExpanded(false);
    setActiveIndex(-1);
  };

  useEffect(() => {
    searchEngine.setRootPersonId(rootPersonId);
  }, [searchEngine, rootPersonId]);

  useEffect(() => {
    if (!dataSource || !open) return;
    searchEngine.setRootPersonId(rootPersonId);
    const ac = new AbortController();
    const local = searchEngine.searchLocal(deferredQuery, 20);
    setResults(local);
    setRemoteError(false);

    if (dataSource.searchRemote && deferredQuery.trim().length >= 2) {
      setLoadingRemote(true);
      const timer = setTimeout(() => {
        const { remotePromise } = searchEngine.searchHybrid(deferredQuery, dataSource, {
          limit: 20,
          signal: ac.signal,
          localResults: local,
        });
        remotePromise
          ?.then((merged) => {
            if (!ac.signal.aborted) {
              setResults(merged);
              setLoadingRemote(false);
              setRemoteError(false);
            }
          })
          .catch(() => {
            if (!ac.signal.aborted) {
              setLoadingRemote(false);
              setRemoteError(true);
            }
          });
      }, 280);
      return () => {
        clearTimeout(timer);
        ac.abort();
      };
    } else {
      setLoadingRemote(false);
    }
    return () => ac.abort();
  }, [deferredQuery, dataSource, rootPersonId, open, searchEngine]);

  const showNearbyHeader = query.trim().length === 0 && results.length > 0 && Boolean(rootPersonId);

  return (
    <>
      {mobileExpanded && !compact && (
        <div
          aria-hidden="true"
          data-testid="mobile-search-backdrop"
          onPointerDown={() => {
            setOpen(false);
            setMobileExpanded(false);
            setActiveIndex(-1);
          }}
          className="fixed inset-0 z-30 bg-slate-900/15 sm:hidden"
        />
      )}
      <div
        ref={containerRef}
        className={`relative ${
          compact
            ? 'min-w-0 flex-1 max-w-[208px] sm:w-56 sm:flex-none'
            : mobileExpanded
              ? 'order-last z-40 w-full min-w-0 sm:order-none sm:z-auto sm:w-auto sm:flex-1 sm:max-w-xs'
              : 'sm:w-auto sm:flex-1 sm:max-w-xs'
        }`}
      >
        {/* Compact search icon trigger on mobile (< sm) when collapsed so topbar stays a single row */}
        {!compact && !mobileExpanded && (
          <button
            ref={mobileToggleRef}
            type="button"
            data-testid="btn-mobile-search-toggle"
            onClick={() => {
              flushSync(() => {
                setMobileExpanded(true);
                setOpen(true);
              });
              inputRef.current?.focus();
            }}
            title={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <Search className="h-4 w-4" />
          </button>
        )}

        <div
          className={`relative items-center ${!compact && !mobileExpanded ? 'hidden sm:flex' : 'flex'}`}
        >
          <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={open && results.length > 0 ? listboxId : undefined}
            aria-activedescendant={
              open && activeIndex >= 0 && results[activeIndex]
                ? `${listboxId}-opt-${activeIndex}`
                : undefined
            }
            aria-autocomplete="list"
            aria-label={t('searchPlaceholder')}
            data-testid="person-search-input"
            value={query}
            onFocus={() => {
              setOpen(true);
              setActiveIndex(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                const wasMobileExpanded = mobileExpanded;
                setOpen(false);
                setMobileExpanded(false);
                setActiveIndex(-1);
                if (wasMobileExpanded) {
                  window.setTimeout(() => mobileToggleRef.current?.focus(), 0);
                }
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (!open) {
                  pendingFocusRef.current = 'first';
                  setOpen(true);
                } else if (results.length > 0) {
                  highlightOption(activeIndex < 0 ? 0 : (activeIndex + 1) % results.length);
                }
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (!open) {
                  pendingFocusRef.current = 'last';
                  setOpen(true);
                } else if (results.length > 0) {
                  if (activeIndex === 0) {
                    setActiveIndex(-1);
                  } else if (activeIndex < 0) {
                    highlightOption(results.length - 1);
                  } else {
                    highlightOption(activeIndex - 1);
                  }
                }
                return;
              }
              if (e.key === 'Home' && open && results.length > 0 && activeIndex >= 0) {
                e.preventDefault();
                highlightOption(0);
                return;
              }
              if (e.key === 'End' && open && results.length > 0 && activeIndex >= 0) {
                e.preventDefault();
                highlightOption(results.length - 1);
                return;
              }
              if (e.key === 'Enter' && open && results.length > 0) {
                e.preventDefault();
                const target = results[activeIndex >= 0 ? activeIndex : 0];
                if (target) selectResult(target.id);
              }
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder={t('searchPlaceholder')}
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-10 pl-8 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none sm:pr-9 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {query || mobileExpanded ? (
            <button
              type="button"
              data-testid="btn-person-search-clear"
              onClick={() => {
                if (query) {
                  setQuery('');
                  inputRef.current?.focus();
                } else {
                  setMobileExpanded(false);
                  setOpen(false);
                }
              }}
              className="absolute right-0.5 flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:right-1 sm:h-7 sm:w-7 dark:hover:text-slate-200"
              aria-label={query ? t('clearSearchLabel') : t('closeLabel')}
            >
              <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          ) : (
            !compact &&
            !open && (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-2 hidden rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 sm:inline-block dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
              >
                /
              </kbd>
            )
          )}
        </div>

        {open && (
          <div
            data-testid="person-search-results"
            className={`absolute z-40 mt-1 max-h-[min(20rem,45dvh)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white shadow-xl sm:max-h-80 dark:border-slate-700 dark:bg-slate-900 ${
              compact
                ? 'right-0 left-auto w-[min(260px,calc(100vw-2rem))]'
                : 'right-0 left-0 min-w-[240px]'
            }`}
          >
            {loadingRemote && (
              <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t('searchingRemote')}
              </div>
            )}
            {remoteError && !loadingRemote && (
              <div
                data-testid="person-search-remote-error"
                role="status"
                className="flex items-center gap-1.5 border-b border-amber-200 bg-amber-50/80 px-3 py-1.5 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{t('searchRemoteError')}</span>
              </div>
            )}
            {!loadingRemote &&
              !remoteError &&
              dataSource?.searchRemote &&
              query.trim().length < 2 && (
                <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-1.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  {t('searchRemoteHint')}
                </div>
              )}
            {showNearbyHeader && (
              <div
                data-testid="person-search-nearby-header"
                className="border-b border-slate-100 bg-slate-50/70 px-3 py-1 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400"
              >
                {t('searchNearbyHeader')}
              </div>
            )}
            {results.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('noSearchResults')}
              </div>
            ) : (
              <ul
                id={listboxId}
                role="listbox"
                aria-label={t('searchPlaceholder')}
                className="divide-y divide-slate-100 dark:divide-slate-800"
              >
                {results.map((c, idx) => {
                  const isCurrentRoot = Boolean(rootPersonId && c.id === rootPersonId);
                  return (
                    <li key={c.id} role="presentation">
                      <button
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        id={`${listboxId}-opt-${idx}`}
                        type="button"
                        tabIndex={-1}
                        role="option"
                        aria-selected={idx === activeIndex}
                        data-testid={`person-search-result-${c.id}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => selectResult(c.id)}
                        className={`block w-full px-3 py-2 text-left transition focus:outline-none ${
                          idx === activeIndex
                            ? 'bg-blue-50 ring-1 ring-inset ring-blue-200 dark:bg-blue-950/60 dark:ring-blue-800'
                            : 'hover:bg-blue-50/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                            {c.name}
                          </span>
                          {isCurrentRoot && (
                            <span className="shrink-0 rounded-full bg-blue-100 px-1.5 py-0.25 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/60 dark:text-blue-200">
                              {t('searchCurrentPersonBadge')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{c.id}</span>
                          {(c.birthYear || c.deathYear) && (
                            <span>
                              {c.birthYear ?? '?'}–{c.deathYear ?? ''}
                            </span>
                          )}
                          {c.source === 'remote' && (
                            <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                              {t('wikitreeBadge')}
                            </span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </>
  );
});
