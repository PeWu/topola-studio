import { isValidWikiTreeId, type StoredTreeMetadata } from '@oaksjs/datasource';
import {
  ArrowRight,
  Clock,
  Database,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Lock,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale } from '../i18n.js';
import type { RecentDatasetEntry } from '../lib/recent-datasets.js';
import type { SourceSpec } from '../lib/url-state.js';
import { getLocalizedSourceLabel, PREDEFINED_DATASETS } from '../predefined-datasets.js';

interface Props {
  recentDatasets: RecentDatasetEntry[];
  storedTrees: StoredTreeMetadata[];
  selectedPluginTitle?: string | null;
  corsProxyUrl: string;
  canRetryWithCorsProxy?: boolean;
  onRetryWithCorsProxy?: () => void;
  loading?: boolean;
  error?: string | null;
  onClearError?: () => void;
  onUploadFile: (file: File) => Promise<void>;
  onSelectSource: (source: SourceSpec) => void;
  onDeleteStoredTree?: (treeId: string) => void;
}

/**
 * Centered data-loading view rendered inside the main workspace canvas when no dataset
 * is loaded yet (while the VisualizationRail stays visible on the left).
 */
export function DataLoaderPanel({
  recentDatasets,
  storedTrees,
  selectedPluginTitle = null,
  corsProxyUrl,
  canRetryWithCorsProxy = false,
  onRetryWithCorsProxy,
  loading = false,
  error = null,
  onClearError,
  onUploadFile,
  onSelectSource,
  onDeleteStoredTree,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = toStudioLocale(i18n.language);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [urlInput, setUrlInput] = useState('');
  const [wtId, setWtId] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);
  const [pendingAction, setPendingAction] = useState<'sample' | 'url' | 'wikitree' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  const busy = loading || uploadingFile;

  const openSource = (source: SourceSpec, kind: 'sample' | 'url' | 'wikitree' = 'sample') => {
    setLocalError(null);
    onClearError?.();
    setPendingAction(kind);
    onSelectSource(source);
  };

  const handleFileChosen = async (file: File) => {
    setUploadingFile(true);
    setPendingAction(null);
    setLocalError(null);
    onClearError?.();
    try {
      await onUploadFile(file);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setLocalError(t('errInvalidUrl'));
      return;
    }
    openSource({ kind: 'url', url: trimmed }, 'url');
  };

  const handleSubmitWikiTree = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = wtId.trim();
    if (!isValidWikiTreeId(trimmed)) {
      setLocalError(`${t('errInvalidWikiTreeId')} ("${trimmed}")`);
      return;
    }
    openSource({ kind: 'wikitree', wikitreeId: trimmed }, 'wikitree');
  };

  return (
    <div
      data-testid="data-loader-panel"
      className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-slate-50 bg-gradient-to-b from-slate-50 via-slate-50 to-blue-50/40 p-4 sm:p-6"
    >
      <div className="my-auto flex w-full max-w-3xl flex-col gap-5">
        {/* Concise Heading */}
        <div className="text-center">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            {t('launcherHeadline')}
          </h1>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200/70">
              <Lock className="h-3 w-3" />
              {t('privacyPill')}
            </span>
            {selectedPluginTitle && (
              <span
                data-testid="launcher-selected-plugin"
                className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-blue-200/70"
              >
                <Layers className="h-3 w-3" />
                {t('launcherOpeningIn', { title: selectedPluginTitle })}
              </span>
            )}
          </div>
        </div>

        {(error || localError) && (
          <div
            data-testid="launcher-error"
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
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
                  disabled={busy}
                  onClick={onRetryWithCorsProxy}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-amber-700 disabled:opacity-50"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t('corsProxyRetryBtn')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Your Data: Compact 2-Column Card (Local File | URL & WikiTree) */}
        <section
          data-testid="launcher-own-data-panel"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <h2 className="mb-3.5 flex items-center gap-2 text-sm font-bold text-slate-900">
            <HardDrive className="h-4 w-4 text-blue-600" />
            {t('launcherOwnDataHeading')}
          </h2>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Left: Local File + Saved Browser Trees */}
            <div className="flex flex-col gap-3">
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
                className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/30 px-4 py-6 text-sm font-semibold text-slate-800 transition hover:border-blue-500 hover:bg-blue-50/60 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 focus:outline-none disabled:opacity-50"
              >
                {uploadingFile ? (
                  <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                ) : (
                  <Upload className="h-5 w-5 text-blue-600" />
                )}
                <span>{uploadingFile ? t('launcherUploading') : t('launcherDropShort')}</span>
              </button>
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

              {storedTrees.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {storedTrees.map((tree) => (
                    <div
                      key={tree.id}
                      data-testid={`stored-tree-${tree.id}`}
                      className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                    >
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`launcher-stored-${tree.id}`}
                        title={`${tree.filename} (${t('peopleCount', { count: tree.individualCount })})`}
                        onClick={() => openSource({ kind: 'local', treeId: tree.id })}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"
                      >
                        <HardDrive className="h-3 w-3 text-slate-400" />
                        <span className="max-w-[160px] truncate">{tree.filename}</span>
                        <span className="text-[10px] font-medium text-slate-400">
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
                          className={`inline-flex items-center gap-1 border-l border-slate-200 px-2 py-1 text-[11px] font-semibold transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 ${
                            confirmDeleteId === tree.id
                              ? 'bg-red-600 text-white hover:bg-red-700'
                              : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                          {confirmDeleteId === tree.id && <span>{t('deleteTreeConfirm')}</span>}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right: GEDCOM URL + WikiTree */}
            <div className="flex flex-col justify-center gap-3.5">
              {/* GEDCOM URL */}
              <form onSubmit={handleSubmitUrl} className="space-y-1.5">
                <label
                  htmlFor="launcher-url-input"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"
                >
                  <Globe className="h-3.5 w-3.5 text-blue-600" />
                  {t('launcherUrlLabel')}
                </label>
                <div className="flex gap-2">
                  <input
                    id="launcher-url-input"
                    type="url"
                    data-testid="launcher-url-input"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      setLocalError(null);
                      onClearError?.();
                    }}
                    placeholder={t('gedcomUrlPlaceholder')}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="launcher-url-submit"
                    disabled={busy || !urlInput.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-blue-700 disabled:opacity-50"
                  >
                    {loading && pendingAction === 'url' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>{t('launcherOpenAction')}</span>
                  </button>
                </div>
              </form>

              {/* Public WikiTree */}
              <form onSubmit={handleSubmitWikiTree} className="space-y-1.5">
                <label
                  htmlFor="launcher-wikitree-input"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"
                >
                  <Database className="h-3.5 w-3.5 text-blue-600" />
                  {t('wikitreeBadge')}
                </label>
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
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="launcher-wikitree-submit"
                    disabled={busy || !wtId.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-50"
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
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] text-slate-600 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </form>
            </div>
          </div>
        </section>

        {/* Recent & Sample Datasets below */}
        <div className="flex flex-col items-center gap-2.5">
          {recentDatasets.length > 0 && (
            <div
              data-testid="launcher-recent-datasets"
              className="flex flex-wrap items-center justify-center gap-2"
            >
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400">
                <Clock className="h-3.5 w-3.5" />
                {t('launcherRecentTitle')}:
              </span>
              {recentDatasets.map((entry) => {
                const label = getLocalizedSourceLabel(entry.spec, entry.label, locale);
                return (
                  <button
                    key={entry.key}
                    type="button"
                    disabled={busy}
                    data-testid={`launcher-recent-${entry.key}`}
                    onClick={() => openSource(entry.spec)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"
                  >
                    <span className="max-w-[180px] truncate">{label}</span>
                    <ArrowRight className="h-3 w-3 text-slate-400" />
                  </button>
                );
              })}
            </div>
          )}

          <section
            data-testid="launcher-samples-panel"
            className="flex flex-wrap items-center justify-center gap-2"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              {t('launcherSamplesHeading')}:
            </span>
            {PREDEFINED_DATASETS.map((ds) => {
              const spec: SourceSpec =
                ds.id === 'demo' ? { kind: 'demo' } : { kind: 'preset', presetId: ds.id };
              return (
                <button
                  key={ds.id}
                  type="button"
                  disabled={busy}
                  data-testid={`preset-dataset-${ds.id}`}
                  title={ds.subtitle[locale]}
                  onClick={() => openSource(spec)}
                  className="group inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:border-blue-500 hover:bg-blue-50 hover:text-blue-800 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 focus:outline-none disabled:opacity-50"
                >
                  <span>{ds.title[locale]}</span>
                  <span className="text-[10.5px] font-medium text-slate-400">
                    ({ds.personCount})
                  </span>
                  <ArrowRight className="h-3 w-3 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-600" />
                </button>
              );
            })}
          </section>
        </div>
      </div>
    </div>
  );
}
