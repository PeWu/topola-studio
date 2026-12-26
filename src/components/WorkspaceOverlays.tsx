import { AlertCircle, ExternalLink, Loader2, Lock, Upload, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SourceSpec } from '../lib/url-state.js';

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

interface StaticErrorProps {
  sourceError: string;
  sourceSpec: SourceSpec;
  corsRetrySpec: SourceSpec | null;
  onRetry: (spec: SourceSpec) => void;
}

/** Error card shown in single-tree (`VITE_STATIC_URL`) mode when the fixed GEDCOM/GEDZIP fails to load. */
export function StaticSourceErrorOverlay({
  sourceError,
  sourceSpec,
  corsRetrySpec,
  onRetry,
}: StaticErrorProps) {
  const { t } = useTranslation();
  return (
    <div
      data-testid="static-source-error"
      className="absolute inset-0 z-10 flex items-center justify-center p-6"
    >
      <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-sm dark:border-red-900/70 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('staticSourceErrorTitle')}
            </h2>
            <p className="mt-1 text-xs break-words text-slate-600 dark:text-slate-300">
              {sourceError}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="btn-static-source-retry"
                onClick={() => onRetry(sourceSpec)}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              >
                {t('retryLoadBtn')}
              </button>
              {corsRetrySpec && (
                <button
                  type="button"
                  data-testid="btn-static-source-cors-retry"
                  onClick={() => onRetry(corsRetrySpec)}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
                >
                  {t('corsProxyRetryBtn')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Translucent loading indicator rendered over the workspace while switching datasets. */
export function WorkspaceLoadingOverlay() {
  const { t } = useTranslation();
  return (
    <div
      data-testid="workspace-loading-overlay"
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-50/80 dark:bg-slate-950/80"
    >
      <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
        {t('loadingDataset')}
      </div>
    </div>
  );
}

interface WorkspaceOverlaysProps {
  draggingFile: boolean;
  onDragLeaveBackdrop: () => void;
  onDropFile: (file: File) => void;
  workspaceToastError: string | null;
  onDismissToastError: () => void;
  workspaceToastInfo: string | null;
  onDismissToastInfo: () => void;
  popupToast: { personId: string; url: string } | null;
  onDismissPopupToast: () => void;
}

/** Full-window drag-and-drop overlay, stacked workspace toasts, and popup-blocker fallback toast. */
export function WorkspaceOverlays({
  draggingFile,
  onDragLeaveBackdrop,
  onDropFile,
  workspaceToastError,
  onDismissToastError,
  workspaceToastInfo,
  onDismissToastInfo,
  popupToast,
  onDismissPopupToast,
}: WorkspaceOverlaysProps) {
  const { t } = useTranslation();

  return (
    <>
      {draggingFile && (
        <div
          data-testid="global-drop-overlay"
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) {
              onDragLeaveBackdrop();
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDragLeaveBackdrop();
            const file = e.dataTransfer.files?.[0];
            if (file) onDropFile(file);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] dark:bg-slate-950/70"
        >
          <div className="pointer-events-none w-[min(520px,90vw)] rounded-2xl border-3 border-dashed border-blue-500 bg-white p-10 text-center shadow-2xl dark:border-blue-400 dark:bg-slate-900">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <Upload className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-lg font-extrabold text-slate-900 dark:text-slate-100">
              {t('globalDropTitle')}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
              {t('globalDropSub')}
            </p>
          </div>
        </div>
      )}

      {(workspaceToastInfo ||
        workspaceToastError ||
        (popupToast && isSafeExternalHttpUrl(popupToast.url))) && (
        <div className="pointer-events-none fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 flex flex-col gap-2 sm:inset-x-4 sm:flex-row sm:items-end sm:justify-between">
          {(workspaceToastInfo || workspaceToastError) && (
            <div className="flex min-w-0 flex-col gap-2 sm:w-full sm:max-w-md">
              {workspaceToastError && (
                <div
                  data-testid="workspace-error-toast"
                  role="alert"
                  className="pointer-events-auto flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 shadow-xl sm:px-4 sm:py-3 dark:border-red-900/70 dark:bg-red-950 dark:text-red-100"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {workspaceToastError}
                  </span>
                  <button
                    type="button"
                    onClick={onDismissToastError}
                    aria-label={t('dismiss')}
                    className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded text-red-500 hover:bg-red-100 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none sm:mr-0 sm:h-7 sm:w-7 dark:text-red-300 dark:hover:bg-red-900/50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {workspaceToastInfo && (
                <div
                  data-testid="workspace-info-toast"
                  role="status"
                  className="pointer-events-auto flex items-center gap-3 rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 shadow-xl sm:px-4 sm:py-3 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <Lock className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {workspaceToastInfo}
                  </span>
                  <button
                    type="button"
                    onClick={onDismissToastInfo}
                    aria-label={t('dismiss')}
                    className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:mr-0 sm:h-7 sm:w-7 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {popupToast && isSafeExternalHttpUrl(popupToast.url) && (
            <div
              data-testid="popup-blocked-toast"
              role="status"
              aria-live="polite"
              className="pointer-events-auto flex items-center gap-3 rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 text-xs shadow-xl sm:ml-auto sm:max-w-sm sm:px-4 sm:py-3 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {t('popupBlockedTitle')}
                </div>
                <a
                  href={popupToast.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onDismissPopupToast}
                  className="mt-0.5 inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  {t('popupBlockedOpen')}
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              </div>
              <button
                type="button"
                onClick={onDismissPopupToast}
                aria-label={t('dismiss')}
                className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:mr-0 sm:h-7 sm:w-7 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
