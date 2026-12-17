import { isValidWikiTreeId, type StoredTreeMetadata } from '@oaksjs/datasource';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Database,
  ExternalLink,
  Globe,
  HardDrive,
  Loader2,
  LogIn,
  Sparkles,
  Trash2,
  TreePine,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale } from '../i18n.js';
import { WIKITREE_STUDIO_URL } from '../lib/links.js';
import type { SourceSpec } from '../lib/url-state.js';
import {
  isWikiTreeAuthHost,
  type WikiTreeUser,
  type WikiTreeWatchlistItem,
} from '../lib/wikitree-auth.js';
import { PREDEFINED_DATASETS } from '../predefined-datasets.js';

interface Props {
  open: boolean;
  initialFocus?: 'file' | 'url';
  onOpenChange: (open: boolean) => void;
  storedTrees: StoredTreeMetadata[];
  corsProxyUrl?: string;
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
  onClearError?: () => void;
  onSwitchSample: (spec: SourceSpec) => void;
  onUploadFile: (file: File) => void;
  onOpenStoredTree: (treeId: string) => void;
  onDeleteStoredTree: (treeId: string) => void;
  onLoadUrl: (url: string) => void;
  onLoadWikiTree: (wikitreeId: string) => void;
}

function formatBytes(bytes: number, locale: string): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const val = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(bytes / 1024);
    return `${val} KB`;
  }
  const val = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(bytes / (1024 * 1024));
  return `${val} MB`;
}

/** Modal dialog for opening local GEDCOM/GEDZIP files, saved browser trees, remote URLs, WikiTree profiles, or samples. */
export function SourceModal({
  open,
  initialFocus = 'file',
  onOpenChange,
  storedTrees,
  corsProxyUrl = 'https://topolaproxy.bieda.it/',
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
  onClearError,
  onSwitchSample,
  onUploadFile,
  onOpenStoredTree,
  onDeleteStoredTree,
  onLoadUrl,
  onLoadWikiTree,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = toStudioLocale(i18n.language);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const [urlInput, setUrlInput] = useState('');
  const [wtId, setWtId] = useState('');
  const [watchlistFilter, setWatchlistFilter] = useState('');
  const [pendingAction, setPendingAction] = useState<'file' | 'url' | 'wikitree' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const onWtHost = isWikiTreeAuthHost();

  const filteredWatchlist = useMemo(() => {
    const q = watchlistFilter.trim().toLowerCase();
    if (!q) return wtWatchlist;
    return wtWatchlist.filter(
      (item) => item.displayName.toLowerCase().includes(q) || item.name.toLowerCase().includes(q),
    );
  }, [wtWatchlist, watchlistFilter]);

  useEffect(() => {
    if (!open) {
      setLocalError(null);
      setPendingAction(null);
      setConfirmDeleteId(null);
      setWatchlistFilter('');
    }
  }, [open]);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setPendingAction('file');
      onUploadFile(file);
    }
  };

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setLocalError(t('errInvalidUrl'));
      return;
    }
    setLocalError(null);
    onClearError?.();
    setPendingAction('url');
    onLoadUrl(trimmed);
  };

  const handleSubmitWikiTree = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = wtId.trim();
    if (!isValidWikiTreeId(trimmed)) {
      setLocalError(t('errInvalidWikiTreeId', { id: trimmed }));
      return;
    }
    setLocalError(null);
    onClearError?.();
    setPendingAction('wikitree');
    onLoadWikiTree(trimmed);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setLocalError(null);
          onClearError?.();
        }
        onOpenChange(nextOpen);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px]" />
        <Dialog.Content
          data-testid="source-modal"
          onOpenAutoFocus={(e) => {
            if (initialFocus === 'url' && urlInputRef.current) {
              e.preventDefault();
              urlInputRef.current.focus();
            }
          }}
          className="fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[min(760px,95vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-lg font-bold text-slate-900">
                {t('sourceModalTitle')}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-sm text-slate-600">
                {t('sourceModalDesc')}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={t('closeLabel')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </Dialog.Close>
          </div>

          {(error || localError) && (
            <div
              data-testid="source-modal-error"
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              <div>{localError ?? error}</div>
              {canRetryWithCorsProxy && !localError && onRetryWithCorsProxy && (
                <div
                  data-testid="cors-proxy-offer"
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-red-200/80 pt-2.5 text-xs text-slate-700"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{t('corsProxyOfferTitle')}</span>{' '}
                    <span>{t('corsProxyOfferDesc')}</span>{' '}
                    <code className="font-mono text-[11px] text-slate-800">{corsProxyUrl}</code>
                  </div>
                  <button
                    type="button"
                    data-testid="btn-retry-cors-proxy"
                    disabled={loading}
                    onClick={onRetryWithCorsProxy}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-amber-700 disabled:opacity-50"
                  >
                    {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t('corsProxyRetryBtn')}
                  </button>
                </div>
              )}
              {canSignInWikiTree && !localError && onWikiTreeLogin && (
                <div
                  data-testid="source-modal-wikitree-signin-offer"
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-red-200/80 pt-2.5 text-xs text-slate-700"
                >
                  <span>{t('wikitreePrivateSignInHint')}</span>
                  <button
                    type="button"
                    data-testid="btn-source-modal-error-signin"
                    disabled={loading || wtAuthChecking}
                    onClick={onWikiTreeLogin}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    {t('wikitreeSignInBtn')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Primary Own-Data Row: Local File AND GEDCOM URL visible simultaneously (0 tab switches!) */}
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Local File Upload */}
            <section className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-slate-700 uppercase">
                <HardDrive className="h-3.5 w-3.5 text-blue-600" />
                {t('tabLocal')}
              </div>
              <button
                type="button"
                data-testid="local-file-dropzone"
                disabled={loading}
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className="mt-2.5 flex flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-300 bg-white px-4 py-6 text-center transition hover:border-blue-500 hover:bg-blue-50/40 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 focus:outline-none disabled:opacity-50"
              >
                {loading && pendingAction === 'file' ? (
                  <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                ) : (
                  <Upload className="h-6 w-6 text-blue-600" />
                )}
                <span className="mt-2 text-xs font-semibold text-slate-800">
                  {t('dropzoneText')}
                </span>
                <span className="mt-1 text-[11px] text-slate-500">{t('dropzoneHint')}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                data-testid="local-file-input"
                accept=".ged,.gdz,.zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setPendingAction('file');
                    onUploadFile(f);
                  }
                  e.target.value = '';
                }}
              />
            </section>

            {/* Load from GEDCOM URL */}
            <section className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-slate-700 uppercase">
                <Globe className="h-3.5 w-3.5 text-blue-600" />
                {t('tabUrl')}
              </div>
              <form onSubmit={handleSubmitUrl} className="mt-2.5 flex flex-1 flex-col gap-2.5">
                <label htmlFor="source-modal-url-input" className="text-xs text-slate-600">
                  {t('gedcomUrlHint')}
                </label>
                <div className="flex gap-2">
                  <input
                    id="source-modal-url-input"
                    ref={urlInputRef}
                    type="url"
                    data-testid="gedcom-url-input"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      setLocalError(null);
                      onClearError?.();
                    }}
                    placeholder={t('gedcomUrlPlaceholder')}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="btn-load-url"
                    disabled={loading || !urlInput.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {loading && pendingAction === 'url' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {t('loadUrlBtn')}
                  </button>
                </div>
              </form>
            </section>
          </div>

          {/* Saved in Browser Trees (when present) */}
          {storedTrees.length > 0 && (
            <section className="mt-4">
              <h3 className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                {t('savedTreesTitle')}
              </h3>
              <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {storedTrees.map((tree) => (
                  <li
                    key={tree.id}
                    data-testid={`stored-tree-${tree.id}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenStoredTree(tree.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-sm font-semibold text-slate-900 hover:text-blue-700">
                        {tree.filename}
                      </div>
                      <div className="text-xs text-slate-500">
                        {t('peopleCount', { count: tree.individualCount })} ·{' '}
                        {formatBytes(tree.byteSize, i18n.language)} ·{' '}
                        {new Date(tree.updatedAt).toLocaleString(locale)}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenStoredTree(tree.id)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {t('loadTreeBtn')}
                      </button>
                      <button
                        type="button"
                        data-testid={`delete-tree-${tree.id}`}
                        onClick={() => {
                          if (confirmDeleteId === tree.id) {
                            setConfirmDeleteId(null);
                            onDeleteStoredTree(tree.id);
                          } else {
                            setConfirmDeleteId(tree.id);
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                          confirmDeleteId === tree.id
                            ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                            : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {confirmDeleteId === tree.id ? t('deleteTreeConfirm') : t('deleteTreeBtn')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* All 4 Sample Trees (1-click) */}
          <section className="mt-4 border-t border-slate-100 pt-4">
            <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              {t('quickDemoTitle')}
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PREDEFINED_DATASETS.map((ds) => {
                const spec: SourceSpec =
                  ds.id === 'demo' ? { kind: 'demo' } : { kind: 'preset', presetId: ds.id };
                return (
                  <button
                    key={ds.id}
                    type="button"
                    data-testid={
                      ds.id === 'demo' ? 'btn-load-demo' : `source-modal-preset-${ds.id}`
                    }
                    disabled={loading}
                    onClick={() => onSwitchSample(spec)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-blue-400 hover:bg-blue-50/50 disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-900">
                        {ds.title[locale]}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {t('peopleCount', { count: ds.personCount })} · {ds.generations}{' '}
                        {t('generationsShort')}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {ds.tag[locale]}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* WikiTree */}
          <section className="mt-4 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">
                <Database className="h-3.5 w-3.5 text-blue-600" />
                {t('tabWikiTree')}
              </div>
              {onWtHost && !wtUser && onWikiTreeLogin ? (
                <button
                  type="button"
                  data-testid="source-modal-wikitree-login"
                  disabled={loading || wtAuthChecking}
                  onClick={onWikiTreeLogin}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 transition hover:border-emerald-400 hover:bg-emerald-100 disabled:opacity-50"
                >
                  {wtAuthChecking ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <LogIn className="h-3 w-3" />
                  )}
                  {t('wikitreeSignInBtn')}
                </button>
              ) : onWtHost ? (
                <span className="text-[11px] text-slate-500">{t('wikitreeHostNative')}</span>
              ) : null}
            </div>

            {onWtHost && wtUser && (
              <div
                data-testid="source-modal-wikitree-personal"
                className="mt-2.5 space-y-2 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="source-modal-wikitree-my-tree"
                    disabled={loading}
                    onClick={() => {
                      setWtId(wtUser.userName);
                      setLocalError(null);
                      onClearError?.();
                      setPendingAction('wikitree');
                      onLoadWikiTree(wtUser.userName);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <TreePine className="h-3.5 w-3.5" />
                    <span>{t('wikitreeOpenMyTree')}</span>
                    <span className="rounded bg-emerald-700/80 px-1.5 py-0.5 font-mono text-[10.5px]">
                      {wtUser.userName}
                    </span>
                  </button>

                  {wtWatchlist.length > 5 && (
                    <input
                      type="text"
                      data-testid="source-modal-watchlist-filter"
                      value={watchlistFilter}
                      onChange={(e) => setWatchlistFilter(e.target.value)}
                      placeholder={t('wikitreeWatchlistFilterPlaceholder')}
                      className="w-44 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
                    />
                  )}
                </div>

                {wtWatchlistLoading && wtWatchlist.length === 0 ? (
                  <div className="flex items-center gap-1.5 text-xs text-emerald-800/80">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{t('wikitreeWatchlistLoading')}</span>
                  </div>
                ) : wtWatchlist.length > 0 ? (
                  <div data-testid="source-modal-wikitree-watchlist" className="space-y-1.5">
                    <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-900/80">
                      <Users className="h-3 w-3" />
                      <span>{t('wikitreeWatchlistRecentTitle')}</span>
                      {wtWatchlistTotal > 0 && (
                        <span className="text-emerald-700/70">({wtWatchlistTotal})</span>
                      )}
                    </div>
                    <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                      {filteredWatchlist.map((item) => (
                        <button
                          key={item.name}
                          type="button"
                          data-testid={`source-modal-watchlist-${item.name}`}
                          disabled={loading}
                          title={`${item.displayName} (${item.name})`}
                          onClick={() => {
                            setWtId(item.name);
                            setLocalError(null);
                            onClearError?.();
                            setPendingAction('wikitree');
                            onLoadWikiTree(item.name);
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-900 disabled:opacity-50"
                        >
                          <span className="max-w-[150px] truncate">{item.displayName}</span>
                          <span className="font-mono text-[10px] text-slate-400">{item.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
            <form
              onSubmit={handleSubmitWikiTree}
              className="mt-2 flex flex-wrap items-center gap-2"
            >
              <label htmlFor="source-modal-wt-input" className="sr-only">
                {t('wikitreeIdLabel')}
              </label>
              <input
                id="source-modal-wt-input"
                type="text"
                data-testid="wikitree-id-input"
                value={wtId}
                onChange={(e) => {
                  setWtId(e.target.value);
                  setLocalError(null);
                  onClearError?.();
                }}
                placeholder={t('wikitreeIdPlaceholder')}
                className="w-44 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="btn-load-wikitree"
                disabled={loading || !wtId.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {loading && pendingAction === 'wikitree' && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                {t('loadWikiTreeBtn')}
              </button>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <span>{t('wikitreeExamples')}</span>
                {['Windsor-1', 'Skłodowska-2', 'Lincoln-1'].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setWtId(ex);
                      setLocalError(null);
                      onClearError?.();
                      setPendingAction('wikitree');
                      onLoadWikiTree(ex);
                    }}
                    className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:border-blue-300 hover:text-blue-700"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </form>
            {!onWtHost && (
              <p
                data-testid="source-modal-wikitree-proxy-info"
                className="mt-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900"
              >
                {t('wikitreeCorsProxyNoticePrefix')}{' '}
                <a
                  href={WIKITREE_STUDIO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-amber-950 underline decoration-amber-600/60 underline-offset-2 hover:text-blue-700"
                >
                  {t('wikitreeCorsProxyLinkLabel')}
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                .
              </p>
            )}
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
