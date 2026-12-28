import { isValidWikiTreeId, type StoredTreeMetadata } from '@oaksjs/datasource';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Clock,
  Database,
  ExternalLink,
  Globe,
  HardDrive,
  Loader2,
  LogIn,
  ShieldCheck,
  Sparkles,
  Trash2,
  TreePine,
  Upload,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale } from '../i18n.js';
import { GITHUB_REPO_URL, WIKITREE_STUDIO_URL } from '../lib/links.js';
import { sourceSpecKey, type RecentDatasetEntry } from '../lib/recent-datasets.js';
import type { SourceSpec } from '../lib/url-state.js';
import {
  isWikiTreeAuthHost,
  type WikiTreeUser,
  type WikiTreeWatchlistItem,
} from '../lib/wikitree-auth.js';
import { getLocalizedSourceLabel, PREDEFINED_DATASETS } from '../predefined-datasets.js';

interface Props {
  recentDatasets: RecentDatasetEntry[];
  storedTrees: StoredTreeMetadata[];
  corsProxyUrl: string;
  canRetryWithCorsProxy?: boolean;
  onRetryWithCorsProxy?: () => void;
  canSignInWikiTree?: boolean;
  wtUser?: WikiTreeUser | null;
  wtAuthChecking?: boolean;
  wtWatchlist?: WikiTreeWatchlistItem[];
  wtWatchlistTotal?: number;
  wtWatchlistLoading?: boolean;
  onWikiTreeLogin?: () => void;
  loading?: boolean;
  error?: string | null;
  initialUrlValue?: string;
  initialWikiTreeId?: string;
  onClearError?: () => void;
  onUploadFile: (file: File, allowLinkedImages: boolean) => Promise<void>;
  onSelectSource: (source: SourceSpec, allowLinkedImages: boolean) => void;
  onDeleteStoredTree?: (treeId: string) => void;
  onCancel?: () => void;
}

/**
 * Centered data-loading view rendered inside the main workspace canvas when no dataset
 * is loaded yet, or non-destructively over an active workspace when switching sources.
 */
export function DataLoaderPanel({
  recentDatasets,
  storedTrees,
  corsProxyUrl,
  canRetryWithCorsProxy = false,
  onRetryWithCorsProxy,
  canSignInWikiTree = false,
  wtUser = null,
  wtAuthChecking = false,
  wtWatchlist = [],
  wtWatchlistTotal = 0,
  wtWatchlistLoading = false,
  onWikiTreeLogin,
  loading = false,
  error = null,
  initialUrlValue,
  initialWikiTreeId,
  onClearError,
  onUploadFile,
  onSelectSource,
  onDeleteStoredTree,
  onCancel,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = toStudioLocale(i18n.language);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const onWtHost = isWikiTreeAuthHost();

  const [allowLinkedImages, setAllowLinkedImages] = useState(false);
  const [urlInput, setUrlInput] = useState(initialUrlValue ?? '');
  const [wtId, setWtId] = useState(initialWikiTreeId ?? '');
  const [otherSourcesOpen, setOtherSourcesOpen] = useState(
    () => Boolean(initialUrlValue) || storedTrees.length > 0,
  );

  useEffect(() => {
    if (initialUrlValue && !urlInput) {
      setUrlInput(initialUrlValue);
    }
    if (initialUrlValue) {
      setOtherSourcesOpen(true);
    }
  }, [initialUrlValue, urlInput]);

  useEffect(() => {
    if (initialWikiTreeId && !wtId) {
      setWtId(initialWikiTreeId);
    }
  }, [initialWikiTreeId, wtId]);

  const storedTreeIds = new Set(storedTrees.map((tree) => tree.id));
  const visibleRecentDatasets = recentDatasets.filter(
    (entry) => !(entry.spec.kind === 'local' && storedTreeIds.has(entry.spec.treeId)),
  );
  const [uploadingFile, setUploadingFile] = useState(false);
  const [pendingAction, setPendingAction] = useState<'sample' | 'url' | 'wikitree' | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  useEffect(() => {
    if (!loading) {
      setPendingAction(null);
      setPendingKey(null);
    }
  }, [loading]);

  const busy = loading || uploadingFile;

  useEffect(() => {
    if (!onCancel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !busy &&
        !document.querySelector('[role="dialog"]:not([data-testid="data-loader-panel"])') &&
        !document.querySelector('[role="menu"]')
      ) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, busy]);

  const openSource = (source: SourceSpec, kind: 'sample' | 'url' | 'wikitree' = 'sample') => {
    setLocalError(null);
    onClearError?.();
    setPendingAction(kind);
    setPendingKey(sourceSpecKey(source));
    onSelectSource(source, source.kind === 'local' && allowLinkedImages);
  };

  const handleFileChosen = async (file: File) => {
    setUploadingFile(true);
    setPendingAction(null);
    setPendingKey(null);
    setLocalError(null);
    onClearError?.();
    try {
      await onUploadFile(file, allowLinkedImages);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) {
      setLocalError(t('errInvalidUrl'));
      return;
    }
    // Auto-prepend https:// when a user pastes a bare domain like example.com/family.ged
    const normalized = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setLocalError(t('errInvalidUrl'));
        return;
      }
    } catch {
      setLocalError(t('errInvalidUrl'));
      return;
    }
    openSource({ kind: 'url', url: normalized }, 'url');
  };

  const handleSubmitWikiTree = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = wtId.trim();
    if (!isValidWikiTreeId(trimmed)) {
      setLocalError(t('errInvalidWikiTreeId', { id: trimmed }));
      return;
    }
    openSource({ kind: 'wikitree', wikitreeId: trimmed }, 'wikitree');
  };

  const recentDatasetsBlock = visibleRecentDatasets.length > 0 && (
    <div
      data-testid="launcher-recent-datasets"
      className="flex flex-wrap items-center justify-center gap-2"
    >
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
        <Clock className="h-3.5 w-3.5" />
        {t('launcherRecentTitle')}:
      </span>
      {visibleRecentDatasets.map((entry) => {
        const label = getLocalizedSourceLabel(entry.spec, entry.label, locale);
        const isPending = loading && pendingKey === entry.key;
        return (
          <button
            key={entry.key}
            type="button"
            disabled={busy}
            data-testid={`launcher-recent-${entry.key}`}
            onClick={() => openSource(entry.spec)}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-800 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
          >
            {isPending && <Loader2 className="h-3 w-3 animate-spin text-blue-600" />}
            <span className="max-w-[180px] truncate">{label}</span>
            {!isPending && <ArrowRight className="h-3 w-3 text-slate-400" />}
          </button>
        );
      })}
    </div>
  );

  const storedTreesBlock = storedTrees.length > 0 && (
    <div className="flex flex-wrap gap-1.5">
      {storedTrees.map((tree) => (
        <div
          key={tree.id}
          data-testid={`stored-tree-${tree.id}`}
          className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800"
        >
          <button
            type="button"
            disabled={busy}
            data-testid={`launcher-stored-${tree.id}`}
            title={`${tree.filename} (${t('peopleCount', { count: tree.individualCount })})`}
            onClick={() => openSource({ kind: 'local', treeId: tree.id })}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-800 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 dark:text-slate-200 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
          >
            <HardDrive className="h-3 w-3 text-slate-400" />
            <span className="max-w-[160px] truncate">{tree.filename}</span>
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              ({tree.individualCount})
            </span>
          </button>
          {onDeleteStoredTree && (
            <button
              type="button"
              disabled={busy}
              data-testid={`delete-tree-${tree.id}`}
              title={
                confirmDeleteId === tree.id
                  ? t('deleteTreeConfirmTitle')
                  : `${t('deleteTreeBtn')}: ${tree.filename}`
              }
              aria-label={
                confirmDeleteId === tree.id
                  ? `${t('deleteTreeConfirmTitle')}: ${tree.filename}`
                  : `${t('deleteTreeBtn')}: ${tree.filename}`
              }
              onClick={() => {
                if (confirmDeleteId === tree.id) {
                  setConfirmDeleteId(null);
                  onDeleteStoredTree(tree.id);
                } else {
                  setConfirmDeleteId(tree.id);
                }
              }}
              className={`inline-flex items-center gap-1 border-l border-slate-200 px-2 py-1 text-[11px] font-semibold transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 dark:border-slate-700 ${
                confirmDeleteId === tree.id
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/60 dark:hover:text-red-400'
              }`}
            >
              <Trash2 className="h-3 w-3" />
              {confirmDeleteId === tree.id && <span>{t('deleteTreeConfirm')}</span>}
            </button>
          )}
        </div>
      ))}
    </div>
  );

  const fileInputElement = (
    <input
      ref={fileInputRef}
      type="file"
      data-testid="launcher-file-input"
      accept=".ged,.gdz,.zip"
      className="hidden"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) void handleFileChosen(f);
        e.target.value = '';
      }}
    />
  );

  const urlFormElement = (
    <form onSubmit={handleSubmitUrl} className="space-y-1.5">
      <label
        htmlFor="launcher-url-input"
        className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"
      >
        <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
        {t('launcherUrlLabel')}
      </label>
      <div className="flex gap-2">
        <input
          id="launcher-url-input"
          type="text"
          inputMode="url"
          data-testid="launcher-url-input"
          value={urlInput}
          onChange={(e) => {
            setUrlInput(e.target.value);
            setLocalError(null);
            onClearError?.();
          }}
          placeholder={t('gedcomUrlPlaceholder')}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
        />
        <button
          type="submit"
          data-testid="launcher-url-submit"
          disabled={busy || !urlInput.trim()}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-bold text-white transition hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 sm:h-auto sm:py-1.5"
        >
          {loading && pendingAction === 'url' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>{t('launcherOpenAction')}</span>
        </button>
      </div>
    </form>
  );

  return (
    <div
      data-testid="data-loader-panel"
      role={onCancel ? 'region' : undefined}
      aria-label={onCancel ? t(onWtHost ? 'launcherWtHeadline' : 'launcherHeadline') : undefined}
      className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-slate-50 bg-gradient-to-b from-slate-50 via-slate-50 to-blue-50/40 p-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 dark:bg-slate-950 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900"
    >
      <div className="my-auto flex w-full max-w-3xl flex-col gap-3.5 sm:gap-5">
        {/* Concise Heading (+ non-destructive Cancel / Back to tree when a dataset is active) */}
        <div className="space-y-1.5 text-center">
          <div className="relative flex flex-wrap items-center justify-center gap-3">
            {onCancel && (
              <button
                type="button"
                data-testid="btn-loader-cancel"
                disabled={busy}
                onClick={onCancel}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 sm:absolute sm:left-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t('launcherBackToTree')}</span>
              </button>
            )}
            <h1 className="text-center text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
              {t(onWtHost ? 'launcherWtHeadline' : 'launcherHeadline')}
            </h1>
          </div>
          {onWtHost ? (
            <p
              data-testid="launcher-wikitree-subtitle"
              className="mx-auto max-w-md text-center text-xs leading-snug font-medium text-slate-500 dark:text-slate-400"
            >
              <TreePine className="-mt-0.5 mr-1 inline h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {t('launcherWtSubtitle')}
            </p>
          ) : (
            <p
              data-testid="launcher-privacy-subtitle"
              className="mx-auto max-w-md text-center text-xs leading-snug font-medium text-slate-500 dark:text-slate-400"
            >
              <ShieldCheck className="-mt-0.5 mr-1 inline h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {t('launcherPrivacySubtitle')}
            </p>
          )}
        </div>

        {(error || localError) && (
          <div
            data-testid="launcher-error"
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/70 dark:text-red-200"
          >
            <div>{localError ?? error}</div>
            {canRetryWithCorsProxy && !localError && onRetryWithCorsProxy && (
              <div
                data-testid="cors-proxy-offer"
                className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-red-200/80 pt-2.5 text-xs text-slate-700 dark:border-red-900/60 dark:text-slate-300"
              >
                <div>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {t('corsProxyOfferTitle')}
                  </span>{' '}
                  <span>{t('corsProxyOfferDesc')}</span>{' '}
                  <code className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                    {corsProxyUrl}
                  </code>
                </div>
                <button
                  type="button"
                  data-testid="btn-retry-cors-proxy"
                  disabled={busy}
                  onClick={() => {
                    setPendingAction(null);
                    onRetryWithCorsProxy();
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-amber-700 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none disabled:opacity-50"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t('corsProxyRetryBtn')}
                </button>
              </div>
            )}
            {canSignInWikiTree && !localError && onWikiTreeLogin && (
              <div
                data-testid="wikitree-signin-error-offer"
                className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-red-200/80 pt-2.5 text-xs text-slate-700 dark:border-red-900/60 dark:text-slate-300"
              >
                <span>{t('wikitreePrivateSignInHint')}</span>
                <button
                  type="button"
                  data-testid="btn-wikitree-error-signin"
                  disabled={busy || wtAuthChecking}
                  onClick={onWikiTreeLogin}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {t('wikitreeSignInBtn')}
                </button>
              </div>
            )}
          </div>
        )}

        {fileInputElement}

        {onWtHost ? (
          <>
            {/* WikiTree Primary Hero Card on apps.wikitree.com */}
            <section
              data-testid="launcher-wikitree-hero"
              className="rounded-2xl border border-emerald-200/90 bg-gradient-to-b from-emerald-50/60 to-white p-4 shadow-xs sm:p-5 dark:border-emerald-800/70 dark:from-emerald-950/35 dark:to-slate-900"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <TreePine className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  {t('wikitreeBadge')}
                </h2>
                <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                  {t('launcherWtDirectBadge')}
                </span>
              </div>

              {wtUser && (
                <>
                  <div
                    data-testid="launcher-wikitree-personal"
                    className="mb-3.5 space-y-2.5 rounded-xl border border-emerald-200/80 bg-white/90 p-3 dark:border-emerald-800/70 dark:bg-slate-900/80"
                  >
                    <button
                      type="button"
                      data-testid="launcher-wikitree-my-tree"
                      disabled={busy}
                      onClick={() => {
                        setWtId(wtUser.userName);
                        openSource({ kind: 'wikitree', wikitreeId: wtUser.userName }, 'wikitree');
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:opacity-50"
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <TreePine className="h-4 w-4 shrink-0" />
                        <span className="truncate">{t('wikitreeOpenMyTree')}</span>
                      </span>
                      <span className="shrink-0 rounded bg-emerald-700/80 px-2 py-0.5 font-mono text-[11px]">
                        {wtUser.userName}
                      </span>
                    </button>

                    {wtWatchlistLoading && wtWatchlist.length === 0 ? (
                      <div className="flex items-center gap-1.5 text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>{t('wikitreeWatchlistLoading')}</span>
                      </div>
                    ) : wtWatchlist.length > 0 ? (
                      <div data-testid="launcher-wikitree-watchlist" className="space-y-1.5">
                        <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-900/80 dark:text-emerald-200/80">
                          <Users className="h-3 w-3" />
                          <span>{t('wikitreeWatchlistRecentTitle')}</span>
                          {wtWatchlistTotal > 0 && (
                            <span className="text-emerald-700/70 dark:text-emerald-300/70">
                              ({wtWatchlistTotal})
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {wtWatchlist.slice(0, 8).map((item) => (
                            <button
                              key={item.name}
                              type="button"
                              data-testid={`launcher-watchlist-${item.name}`}
                              disabled={busy}
                              title={`${item.displayName} (${item.name})`}
                              onClick={() => {
                                setWtId(item.name);
                                openSource({ kind: 'wikitree', wikitreeId: item.name }, 'wikitree');
                              }}
                              className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-900 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:opacity-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-600 dark:hover:bg-emerald-950/60"
                            >
                              <span className="max-w-[140px] truncate">{item.displayName}</span>
                              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {item.name}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <div className="mb-3 flex items-center gap-2.5 text-[10.5px] font-semibold tracking-wide text-slate-400 uppercase dark:text-slate-500">
                    <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    <span>{t('launcherWtOrAnyProfile')}</span>
                    <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                  </div>
                </>
              )}

              <form onSubmit={handleSubmitWikiTree} className="space-y-2.5">
                <div className="flex gap-2">
                  <input
                    id="launcher-wikitree-input"
                    type="text"
                    aria-label={t('wikitreeBadge')}
                    data-testid="launcher-wikitree-input"
                    value={wtId}
                    onChange={(e) => {
                      setWtId(e.target.value);
                      setLocalError(null);
                      onClearError?.();
                    }}
                    placeholder={t('wikitreeIdPlaceholder')}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    data-testid="launcher-wikitree-submit"
                    disabled={busy || !wtId.trim()}
                    className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:opacity-50 sm:h-auto sm:py-2"
                  >
                    {loading && pendingAction === 'wikitree' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>{t('launcherOpenAction')}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t('launcherWtTryLabel')}
                  </span>
                  {['Windsor-1', 'Skłodowska-2', 'Lincoln-1'].map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setWtId(ex);
                        openSource({ kind: 'wikitree', wikitreeId: ex }, 'wikitree');
                      }}
                      className="cursor-pointer rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-mono text-[11px] text-slate-600 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </form>

              {!wtUser && onWikiTreeLogin && (
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200/80 bg-white/90 px-3.5 py-2.5 dark:border-emerald-800/70 dark:bg-slate-900/80">
                  <p className="min-w-0 flex-1 text-xs leading-snug text-slate-600 dark:text-slate-300">
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {t('launcherWtSignInPromptTitle')}
                    </strong>{' '}
                    {t('launcherWtSignInPromptDesc')}
                  </p>
                  <button
                    type="button"
                    data-testid="launcher-wikitree-login"
                    disabled={busy || wtAuthChecking}
                    onClick={onWikiTreeLogin}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 transition hover:border-emerald-400 hover:bg-emerald-100 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-200 dark:hover:border-emerald-500 dark:hover:bg-emerald-950"
                  >
                    {wtAuthChecking ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogIn className="h-3.5 w-3.5" />
                    )}
                    {t('wikitreeSignInBtn')}
                  </button>
                </div>
              )}
            </section>

            {/* Recent datasets directly below WikiTree hero */}
            {recentDatasetsBlock}

            {/* Collapsible secondary section: Local GEDCOM file or URL */}
            <section
              data-testid="launcher-other-sources"
              className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <button
                type="button"
                data-testid="launcher-other-sources-toggle"
                aria-expanded={otherSourcesOpen}
                onClick={() => setOtherSourcesOpen((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-4 py-3 text-left text-xs font-semibold text-slate-600 transition hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-slate-300 dark:hover:text-slate-100"
              >
                <span className="inline-flex items-center gap-1.5">
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 transition-transform ${otherSourcesOpen ? 'rotate-90' : ''}`}
                  />
                  <span>{t('launcherOtherSourcesTitle')}</span>
                </span>
                <span className="hidden text-[11px] font-medium text-slate-400 sm:inline dark:text-slate-500">
                  {t('launcherOtherSourcesHint')}
                </span>
              </button>

              {otherSourcesOpen && (
                <div className="border-t border-slate-100 px-4 pt-3 pb-4 dark:border-slate-800">
                  <div className="grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        data-testid="launcher-file-dropzone"
                        disabled={busy}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const f = e.dataTransfer.files?.[0];
                          if (f) void handleFileChosen(f);
                        }}
                        onClick={() => fileInputRef.current?.click()}
                        className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-blue-300 bg-blue-50/30 px-3.5 py-2.5 text-xs font-semibold text-slate-800 transition hover:border-blue-500 hover:bg-blue-50/60 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 dark:border-blue-700/70 dark:bg-blue-950/25 dark:text-slate-100 dark:hover:border-blue-500 dark:hover:bg-blue-950/45"
                      >
                        {uploadingFile ? (
                          <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
                        ) : (
                          <Upload className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        )}
                        {uploadingFile ? (
                          <span>{t('launcherUploading')}</span>
                        ) : (
                          <>
                            <span className="[@media(hover:hover)]:hidden">
                              {t('launcherChooseShort')}
                            </span>
                            <span className="hidden [@media(hover:hover)]:inline">
                              {t('launcherDropShort')}
                            </span>
                          </>
                        )}
                      </button>

                      <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          data-testid="allow-linked-images"
                          checked={allowLinkedImages}
                          disabled={busy}
                          onChange={(e) => setAllowLinkedImages(e.currentTarget.checked)}
                        />
                        {t('launcherLinkedImages')}
                      </label>
                      {storedTreesBlock}
                      <p
                        data-testid="launcher-session-only-notice"
                        className="text-[11px] leading-snug text-slate-500 dark:text-slate-400"
                      >
                        {t('launcherSessionOnlyNotice')}
                      </p>
                    </div>

                    <div className="flex flex-col justify-start">{urlFormElement}</div>
                  </div>
                </div>
              )}
            </section>
          </>
        ) : (
          /* Your Data: Compact 2-Column Card (Local File | URL & WikiTree) */
          <section
            data-testid="launcher-own-data-panel"
            className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-900 sm:mb-3.5 dark:text-slate-100">
              <HardDrive className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              {t('launcherOwnDataHeading')}
            </h2>

            <div className="grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-2">
              {/* Left: Local File + Saved Browser Trees */}
              <div className="flex flex-col gap-2.5 sm:gap-3">
                <button
                  type="button"
                  data-testid="launcher-file-dropzone"
                  disabled={busy}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleFileChosen(f);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/30 px-4 py-3.5 text-sm font-semibold text-slate-800 transition hover:border-blue-500 hover:bg-blue-50/60 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 sm:gap-2 sm:py-6 dark:border-blue-700/70 dark:bg-blue-950/25 dark:text-slate-100 dark:hover:border-blue-500 dark:hover:bg-blue-950/45"
                >
                  {uploadingFile ? (
                    <Loader2 className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400" />
                  ) : (
                    <Upload className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  )}
                  {uploadingFile ? (
                    <span>{t('launcherUploading')}</span>
                  ) : (
                    <>
                      <span className="[@media(hover:hover)]:hidden">
                        {t('launcherChooseShort')}
                      </span>
                      <span className="hidden [@media(hover:hover)]:inline">
                        {t('launcherDropShort')}
                      </span>
                    </>
                  )}
                </button>

                <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    data-testid="allow-linked-images"
                    checked={allowLinkedImages}
                    disabled={busy}
                    onChange={(e) => setAllowLinkedImages(e.currentTarget.checked)}
                  />
                  {t('launcherLinkedImages')}
                </label>
                {storedTreesBlock}
              </div>

              {/* Right: GEDCOM URL + WikiTree */}
              <div className="flex flex-col justify-center gap-2.5 sm:gap-3.5">
                {urlFormElement}

                {/* WikiTree */}
                <form onSubmit={handleSubmitWikiTree} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="launcher-wikitree-input"
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"
                    >
                      <Database className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      {t('wikitreeBadge')}
                    </label>
                  </div>

                  <div className="flex gap-2">
                    <input
                      id="launcher-wikitree-input"
                      type="text"
                      data-testid="launcher-wikitree-input"
                      value={wtId}
                      onChange={(e) => {
                        setWtId(e.target.value);
                        setLocalError(null);
                        onClearError?.();
                      }}
                      placeholder={t('wikitreeIdPlaceholder')}
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <button
                      type="submit"
                      data-testid="launcher-wikitree-submit"
                      disabled={busy || !wtId.trim()}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-bold text-white transition hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 sm:h-auto sm:py-1.5"
                    >
                      {loading && pendingAction === 'wikitree' && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      <span>{t('launcherOpenAction')}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {['Windsor-1', 'Skłodowska-2', 'Lincoln-1'].map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setWtId(ex);
                          openSource({ kind: 'wikitree', wikitreeId: ex }, 'wikitree');
                        }}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] text-slate-600 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                  <p
                    data-testid="launcher-wikitree-proxy-info"
                    className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5 text-[11px] leading-snug text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200"
                  >
                    {t('wikitreeCorsProxyNoticePrefix')}{' '}
                    <a
                      href={WIKITREE_STUDIO_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 rounded font-semibold text-amber-950 underline decoration-amber-600/60 underline-offset-2 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-amber-100 dark:decoration-amber-400/60 dark:hover:text-blue-300"
                    >
                      {t('wikitreeCorsProxyLinkLabel')}
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </a>
                    .
                  </p>
                </form>
              </div>
            </div>
          </section>
        )}

        {/* Recent & Sample Datasets below */}
        <div className="flex flex-col items-center gap-3.5">
          {!onWtHost && recentDatasetsBlock}

          <section data-testid="launcher-samples-panel" className="w-full space-y-2">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>{t('launcherSamplesHeading')}</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PREDEFINED_DATASETS.map((ds) => {
                const spec: SourceSpec =
                  ds.id === 'demo' ? { kind: 'demo' } : { kind: 'preset', presetId: ds.id };
                const specKey = sourceSpecKey(spec);
                const isPending = loading && pendingKey === specKey;
                return (
                  <button
                    key={ds.id}
                    type="button"
                    disabled={busy}
                    data-testid={`preset-dataset-${ds.id}`}
                    title={t(ds.subtitleKey)}
                    onClick={() => openSource(spec)}
                    className="group flex items-start justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left shadow-2xs transition hover:border-blue-400 hover:bg-blue-50/50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500 dark:hover:bg-blue-950/30"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 group-hover:text-blue-700 dark:text-slate-100 dark:group-hover:text-blue-300">
                          {t(ds.titleKey)}
                        </span>
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.25 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {t(ds.tagKey)}
                        </span>
                        <span className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                          ({ds.personCount})
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {t(ds.subtitleKey)}
                      </p>
                    </div>
                    {isPending ? (
                      <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-blue-600" />
                    ) : (
                      <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-600 dark:group-hover:text-blue-400" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <div className="pt-1">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="launcher-github-link"
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-200/60 hover:text-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                fill="currentColor"
                className="h-3.5 w-3.5 shrink-0"
              >
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
              <span>{t('githubLinkLabel')}</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
