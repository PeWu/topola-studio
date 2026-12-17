import type { DataSource, SearchCandidate } from '@oaksjs/shell';
import { Loader2, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PersonSearchEngine } from '../lib/person-search.js';

interface Props {
  searchEngine: PersonSearchEngine;
  dataSource: DataSource | null;
  rootPersonId?: string | null;
  onSelectPerson: (personId: string) => void;
  compact?: boolean;
}

/** Hybrid local/remote person search combobox with keyboard navigation to focus a person in the tree. */
export function PersonSearch({
  searchEngine,
  dataSource,
  rootPersonId = null,
  onSelectPerson,
  compact = false,
}: Props) {
  const { t } = useTranslation();
  const listboxId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<SearchCandidate[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusRef = useRef<'first' | 'last' | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    setQuery('');
    setOpen(false);
    setActiveIndex(-1);
    setResults([]);
    setLoadingRemote(false);
  }, [dataSource]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [query, open]);

  const focusOption = (idx: number) => {
    if (idx < 0 || idx >= results.length) return;
    setActiveIndex(idx);
    const btn = optionRefs.current[idx];
    if (btn) {
      btn.focus();
      btn.scrollIntoView({ block: 'nearest' });
    }
  };

  useEffect(() => {
    if (!open || results.length === 0 || !pendingFocusRef.current) return;
    const mode = pendingFocusRef.current;
    pendingFocusRef.current = null;
    focusOption(mode === 'first' ? 0 : results.length - 1);
  }, [open, results]);

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setOpen(true);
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
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  const selectResult = (personId: string) => {
    onSelectPerson(personId);
    setQuery('');
    setOpen(false);
    setActiveIndex(-1);
  };

  useEffect(() => {
    searchEngine.setRootPersonId(rootPersonId);
  }, [searchEngine, rootPersonId]);

  useEffect(() => {
    if (!dataSource || !open) return;
    searchEngine.setRootPersonId(rootPersonId);
    const ac = new AbortController();
    const local = searchEngine.searchLocal(query, 20);
    setResults(local);

    if (dataSource.searchRemote && query.trim().length >= 2) {
      setLoadingRemote(true);
      const timer = setTimeout(() => {
        const { remotePromise } = searchEngine.searchHybrid(query, dataSource, {
          limit: 20,
          signal: ac.signal,
        });
        remotePromise
          ?.then((merged) => {
            if (!ac.signal.aborted) {
              setResults(merged);
              setLoadingRemote(false);
            }
          })
          .catch(() => {
            if (!ac.signal.aborted) setLoadingRemote(false);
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
  }, [query, dataSource, rootPersonId, open, searchEngine]);

  return (
    <div
      ref={containerRef}
      className={`relative ${compact ? 'w-52 sm:w-56' : 'order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1 sm:max-w-xs'}`}
    >
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-400" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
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
              setOpen(false);
              setActiveIndex(-1);
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) {
                pendingFocusRef.current = 'first';
                setOpen(true);
              } else if (results.length > 0) {
                focusOption(0);
              }
              return;
            }
            if (e.key === 'ArrowUp') {
              if (!open) {
                e.preventDefault();
                pendingFocusRef.current = 'last';
                setOpen(true);
              } else if (results.length > 0) {
                e.preventDefault();
                focusOption(results.length - 1);
              }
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
          className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults(searchEngine.searchLocal('', 20));
            }}
            className="absolute right-2 rounded text-slate-400 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
            aria-label={t('clearSearchLabel')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          !compact &&
          !open && (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute right-2 hidden rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-400 sm:inline-block"
            >
              /
            </kbd>
          )
        )}
      </div>

      {open && (
        <div
          id={listboxId}
          role="region"
          aria-label={t('searchPlaceholder')}
          data-testid="person-search-results"
          className="absolute right-0 left-0 z-40 mt-1 max-h-80 min-w-[240px] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          {loadingRemote && (
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t('searchingRemote')}
            </div>
          )}
          {!loadingRemote && dataSource?.searchRemote && query.trim().length < 2 && (
            <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-1.5 text-[11px] text-slate-500">
              {t('searchRemoteHint')}
            </div>
          )}
          {results.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-slate-500">
              {t('noSearchResults')}
            </div>
          ) : (
            <ul role="listbox" className="divide-y divide-slate-100">
              {results.map((c, idx) => (
                <li key={c.id} role="presentation">
                  <button
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    id={`${listboxId}-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    data-testid={`person-search-result-${c.id}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onFocus={() => setActiveIndex(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        focusOption((idx + 1) % results.length);
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        if (idx === 0) {
                          setActiveIndex(-1);
                          inputRef.current?.focus();
                        } else {
                          focusOption(idx - 1);
                        }
                      } else if (e.key === 'Home') {
                        e.preventDefault();
                        focusOption(0);
                      } else if (e.key === 'End') {
                        e.preventDefault();
                        focusOption(results.length - 1);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setOpen(false);
                        setActiveIndex(-1);
                        inputRef.current?.focus();
                      } else if (
                        e.key === 'Backspace' ||
                        (e.key.length === 1 &&
                          e.key !== ' ' &&
                          !e.ctrlKey &&
                          !e.metaKey &&
                          !e.altKey)
                      ) {
                        inputRef.current?.focus();
                      }
                    }}
                    onClick={() => selectResult(c.id)}
                    className={`block w-full px-3 py-2 text-left transition focus:outline-none ${
                      idx === activeIndex
                        ? 'bg-blue-50 ring-1 ring-inset ring-blue-200'
                        : 'hover:bg-blue-50/70'
                    }`}
                  >
                    <div className="truncate text-sm font-medium text-slate-900">{c.name}</div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono">{c.id}</span>
                      {(c.birthYear || c.deathYear) && (
                        <span>
                          {c.birthYear ?? '?'}–{c.deathYear ?? ''}
                        </span>
                      )}
                      {c.source === 'remote' && (
                        <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-800">
                          {t('wikitreeBadge')}
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
