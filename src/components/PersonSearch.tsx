import type { DataSource, SearchCandidate } from '@oaksjs/shell';
import { AlertCircle, ChevronRight, Crosshair, Loader2, Search, X } from 'lucide-react';
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FOCUS_SEARCH_EVENT } from '../hooks/useStudioUtilities.js';
import type { PersonSearchEngine } from '../lib/person-search.js';

interface Props {
  searchEngine: PersonSearchEngine;
  dataSource: DataSource | null;
  rootPersonId?: string | null;
  selectedPersonId?: string | null;
  onSelectPerson: (personId: string) => void;
  onInspectPerson?: (personId: string) => void;
  compact?: boolean;
}

/** Hybrid local/remote person search combobox with Root/Selected context and keyboard navigation. */
export const PersonSearch = memo(function PersonSearch({
  searchEngine,
  dataSource,
  rootPersonId = null,
  selectedPersonId = null,
  onSelectPerson,
  onInspectPerson,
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
  const optionRefs = useRef<Array<HTMLElement | null>>([]);
  const pendingFocusRef = useRef<'first' | 'last' | null>(null);

  const subscribeSearch = useCallback(
    (listener: () => void) => searchEngine.subscribe(listener),
    [searchEngine],
  );
  const getSearchVersion = useCallback(() => searchEngine.getVersion(), [searchEngine]);
  useSyncExternalStore(subscribeSearch, getSearchVersion, getSearchVersion);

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

  const inspectResult = (personId: string) => {
    if (onInspectPerson) {
      onInspectPerson(personId);
    } else {
      onSelectPerson(personId);
    }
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
  const hasDistinctSelection = Boolean(
    rootPersonId && selectedPersonId && selectedPersonId !== rootPersonId,
  );
  const rootCandidate = searchEngine.getPersonById(rootPersonId);
  const selectedCandidate = hasDistinctSelection
    ? searchEngine.getPersonById(selectedPersonId)
    : null;
  const showContextChips = !compact && !open && !query && Boolean(rootCandidate);
  const showSelectedChip = showContextChips && hasDistinctSelection;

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
              ? 'order-last z-40 w-full min-w-0 sm:order-none sm:z-auto sm:w-auto sm:flex-1 sm:max-w-md lg:max-w-lg'
              : 'sm:w-auto sm:min-w-0 sm:flex-1 sm:max-w-md lg:max-w-lg'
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
          onClick={() => inputRef.current?.focus()}
          className={`relative items-center gap-1.5 rounded-lg border border-slate-300 bg-white pl-2.5 pr-1.5 transition focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 ${
            !compact && !mobileExpanded ? 'hidden sm:flex' : 'flex'
          }`}
        >
          <Search className="h-4 w-4 shrink-0 text-slate-400" />

          {showContextChips && rootCandidate && (
            <div
              data-testid="topbar-person-context"
              className="hidden min-w-0 shrink items-center gap-1 sm:flex"
            >
              <button
                type="button"
                data-testid="topbar-root-chip"
                title={`${t('topbarRootPersonTooltip')}: ${rootCandidate.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (hasDistinctSelection && rootPersonId && onInspectPerson) {
                    onInspectPerson(rootPersonId);
                  } else {
                    inputRef.current?.focus();
                  }
                }}
                className="inline-flex h-6 max-w-[140px] min-w-0 items-center gap-1.5 rounded-md bg-slate-100 px-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-200/80 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none lg:max-w-[175px] dark:bg-slate-700/80 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-900 dark:bg-slate-100"
                />
                <span className="truncate">{rootCandidate.name}</span>
              </button>

              {showSelectedChip && selectedPersonId && (
                <>
                  <ChevronRight
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500"
                  />
                  <div
                    data-testid="topbar-selected-chip"
                    className="inline-flex h-6 max-w-[190px] min-w-0 items-center gap-1 rounded-md border border-blue-200 bg-blue-50/90 py-0.5 pr-0.5 pl-2 text-xs text-slate-900 lg:max-w-[235px] dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-slate-100"
                  >
                    <span
                      title={selectedCandidate?.name ?? t('selectedPersonFallback')}
                      className="min-w-0 truncate font-semibold"
                    >
                      {selectedCandidate?.name ?? t('selectedPersonFallback')}
                    </span>
                    <button
                      type="button"
                      data-testid="btn-topbar-set-root"
                      title={t('topbarSetAsRootTooltip')}
                      aria-label={t('topbarSetAsRootTooltip')}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectPerson(selectedPersonId);
                      }}
                      className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded bg-blue-600 px-1.5 text-[10.5px] font-semibold text-white transition hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:bg-blue-500 dark:hover:bg-blue-400"
                    >
                      <Crosshair className="h-2.5 w-2.5 shrink-0" />
                      <span className="hidden md:inline">{t('topbarSetAsRootBtn')}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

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
            placeholder={showSelectedChip ? '' : t('searchPlaceholder')}
            className="min-w-[1.5rem] flex-1 bg-transparent py-1.5 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm dark:text-slate-100 dark:placeholder:text-slate-500"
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
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-7 sm:w-7 dark:hover:text-slate-200"
              aria-label={query ? t('clearSearchLabel') : t('closeLabel')}
            >
              <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          ) : (
            !compact &&
            !open && (
              <kbd
                aria-hidden="true"
                className="pointer-events-none hidden shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 sm:inline-block dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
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
                  const isCurrentSelected = Boolean(
                    !isCurrentRoot && selectedPersonId && c.id === selectedPersonId,
                  );
                  return (
                    <li
                      key={c.id}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      id={`${listboxId}-opt-${idx}`}
                      role="option"
                      aria-selected={idx === activeIndex}
                      data-testid={`person-search-result-${c.id}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectResult(c.id)}
                      className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left transition ${
                        idx === activeIndex
                          ? 'bg-blue-50 ring-1 ring-inset ring-blue-200 dark:bg-blue-950/60 dark:ring-blue-800'
                          : 'hover:bg-blue-50/70 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            data-testid="person-search-result-name"
                            className="truncate text-sm font-medium text-slate-900 dark:text-slate-100"
                          >
                            {c.name}
                          </span>
                          {isCurrentRoot && (
                            <span className="shrink-0 rounded-full bg-slate-900 px-1.5 py-0.25 text-[10px] font-semibold text-white dark:bg-slate-100 dark:text-slate-900">
                              {t('searchCurrentPersonBadge')}
                            </span>
                          )}
                          {isCurrentSelected && (
                            <span className="shrink-0 rounded-full bg-blue-100 px-1.5 py-0.25 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/60 dark:text-blue-200">
                              {t('searchSelectedPersonBadge')}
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
                      </div>
                      {!compact && onInspectPerson && !isCurrentRoot && !isCurrentSelected && (
                        <button
                          type="button"
                          tabIndex={-1}
                          data-testid={`person-search-select-${c.id}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            inspectResult(c.id);
                          }}
                          className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
                        >
                          {t('searchSelectPersonBtn')}
                        </button>
                      )}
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
