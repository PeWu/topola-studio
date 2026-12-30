import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import type { ExportFormat, ExportOptions } from '@oaksjs/plugin/types';
import type { PaneSessionState } from '@oaksjs/shell';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Code2,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPaneBadgeStyle, type PaneId } from '../lib/layout.js';
import { pluginEntryKey, type RegistryPluginEntry } from '../lib/registry.js';
import { ExportMenuItems } from './ExportMenuItems.js';

const BOOTING_OVERLAY_DELAY_MS = 180;

interface Props {
  paneId: PaneId;
  slotNumber: number;
  showHeader: boolean;
  canClose?: boolean;
  isFocused: boolean;
  isMaximized: boolean;
  pluginParam: string;
  pluginTitle?: string;
  plugins: RegistryPluginEntry[];
  devModeUrl: string | null;
  paneState: PaneSessionState;
  paneError: string | null;
  pendingManifestFetchUrl?: string | null;
  supportedExports: ExportFormat[];
  exportingFormat: ExportFormat | null;
  onRegisterContainer: (paneId: PaneId, el: HTMLDivElement | null) => void;
  onFocus: (paneId: PaneId) => void;
  onSelectPlugin: (paneId: PaneId, entry: RegistryPluginEntry) => void;
  onOpenCatalog?: () => void;
  onExport: (paneId: PaneId, format: ExportFormat, options?: ExportOptions) => void;
  onToggleMaximize: (paneId: PaneId) => void;
  onClose?: (paneId: PaneId) => void;
  onReload: (paneId: PaneId) => void;
  onConfirmManifestFetch?: (paneId: PaneId) => void;
  onCancelManifestFetch?: (paneId: PaneId) => void;
}

/**
 * Self-contained workspace pane wrapping an OAKS plugin iframe container, optional multi-pane
 * header (slot badge, plugin switcher, export, maximize/restore, close), delayed booting spinner, and error UI.
 */
export const VisualizationPane = memo(function VisualizationPane({
  paneId,
  slotNumber,
  showHeader,
  canClose = false,
  isFocused,
  isMaximized,
  pluginParam,
  pluginTitle,
  plugins,
  devModeUrl,
  paneState,
  paneError,
  pendingManifestFetchUrl = null,
  supportedExports,
  exportingFormat,
  onRegisterContainer,
  onFocus,
  onSelectPlugin,
  onOpenCatalog,
  onExport,
  onToggleMaximize,
  onClose,
  onReload,
  onConfirmManifestFetch,
  onCancelManifestFetch,
}: Props) {
  const { t, i18n } = useTranslation();
  const [showBootingOverlay, setShowBootingOverlay] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherFilter, setSwitcherFilter] = useState('');

  const filteredSwitcherPlugins = useMemo(() => {
    const q = switcherFilter.trim().toLowerCase();
    if (!q) return plugins;
    return plugins.filter((entry) => {
      const entryTitle = resolveLocalizedManifestMetadata(entry, i18n.language).title;
      return (
        entryTitle.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q) ||
        entry.author.toLowerCase().includes(q)
      );
    });
  }, [plugins, switcherFilter, i18n.language]);

  useEffect(() => {
    if (paneState !== 'booting') {
      setShowBootingOverlay(false);
      return;
    }
    const timer = window.setTimeout(() => setShowBootingOverlay(true), BOOTING_OVERLAY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [paneState]);

  const setContainerRef = useCallback(
    (el: HTMLDivElement | null) => {
      onRegisterContainer(paneId, el);
    },
    [onRegisterContainer, paneId],
  );

  const badge = getPaneBadgeStyle(slotNumber);
  const currentPlugin = plugins.find((p) => pluginEntryKey(p) === pluginParam);
  const title = devModeUrl
    ? `${t('devModeShort')} (${devModeUrl})`
    : (pluginTitle ??
      (currentPlugin
        ? resolveLocalizedManifestMetadata(currentPlugin, i18n.language).title
        : pluginParam));

  return (
    <section
      tabIndex={-1}
      aria-label={t('paneAriaLabel', { number: slotNumber, title })}
      data-testid={`workspace-pane-${paneId}`}
      data-focused={isFocused ? 'true' : 'false'}
      onPointerDownCapture={() => {
        if (!isFocused) onFocus(paneId);
      }}
      onFocusCapture={() => {
        if (!isFocused) onFocus(paneId);
      }}
      className={`relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-white transition-shadow focus:outline-none dark:bg-slate-900 ${
        showHeader && isFocused
          ? `border-t-2 ${badge.focusBorderTop}`
          : showHeader
            ? 'border-t-2 border-t-transparent'
            : ''
      }`}
    >
      {showHeader && (
        <div
          data-testid={`pane-header-${paneId}`}
          className={`flex h-8 shrink-0 items-center justify-between gap-2 border-b px-2 transition-colors ${
            isFocused
              ? `${badge.focusHeaderBorder} ${badge.focusHeaderBg}`
              : 'border-slate-200 bg-slate-50/90 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-900/90 dark:hover:bg-slate-800/80'
          }`}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={`inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded px-1 text-[10px] font-bold ${badge.badgeBg} ${badge.badgeText}`}
            >
              {slotNumber}
            </span>

            <DropdownMenu.Root
              open={switcherOpen}
              onOpenChange={(open) => {
                setSwitcherOpen(open);
                if (!open) setSwitcherFilter('');
              }}
            >
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-testid={`pane-switcher-${paneId}`}
                  title={t('paneSwitchTooltip', { number: slotNumber })}
                  className={`inline-flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 text-xs font-semibold transition hover:border-slate-200/90 hover:bg-white hover:text-slate-950 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${
                    isFocused
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {devModeUrl && (
                    <Code2 className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                  )}
                  <span className="truncate">{title}</span>
                  <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={4}
                  className="z-50 max-h-80 min-w-[220px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/50"
                >
                  {plugins.length > 6 && (
                    <div
                      className="sticky top-0 z-10 mb-1.5 bg-white pb-1 dark:bg-slate-900"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <div className="relative flex items-center">
                        <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" />
                        <input
                          type="text"
                          data-testid={`pane-switcher-filter-${paneId}`}
                          value={switcherFilter}
                          onChange={(e) => setSwitcherFilter(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key !== 'Escape') e.stopPropagation();
                          }}
                          placeholder={t('catalogFilterPlaceholder')}
                          aria-label={t('catalogFilterPlaceholder')}
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1 pr-6 pl-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                        {switcherFilter && (
                          <button
                            type="button"
                            onClick={() => setSwitcherFilter('')}
                            aria-label={t('clearSearchLabel')}
                            className="absolute right-1 flex h-4.5 w-4.5 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {filteredSwitcherPlugins.map((entry) => {
                    const key = pluginEntryKey(entry);
                    const isSelected = !devModeUrl && key === pluginParam;
                    const entryTitle = resolveLocalizedManifestMetadata(entry, i18n.language).title;
                    return (
                      <DropdownMenu.Item
                        key={key}
                        data-testid={`pane-switch-opt-${paneId}-${entry.id}`}
                        onSelect={() => onSelectPlugin(paneId, entry)}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 dark:text-slate-200 dark:data-[highlighted]:bg-blue-950/60 dark:data-[highlighted]:text-blue-300"
                      >
                        <span className="truncate">{entryTitle}</span>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                        )}
                      </DropdownMenu.Item>
                    );
                  })}
                  {filteredSwitcherPlugins.length === 0 && switcherFilter.trim() && (
                    <div className="px-2.5 py-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
                      {t('catalogNoMatches')}
                    </div>
                  )}
                  {onOpenCatalog && (
                    <>
                      <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100 dark:bg-slate-800" />
                      <DropdownMenu.Item
                        data-testid={`pane-switcher-catalog-${paneId}`}
                        onSelect={() => {
                          onFocus(paneId);
                          onOpenCatalog();
                        }}
                        className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-blue-700 outline-none data-[highlighted]:bg-blue-50 dark:text-blue-400 dark:data-[highlighted]:bg-blue-950/60"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{t('railBrowseCatalog')}</span>
                      </DropdownMenu.Item>
                    </>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {supportedExports.length > 0 && (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    data-testid={`pane-export-${paneId}`}
                    title={t('exportPaneTooltip', { number: slotNumber })}
                    aria-label={t('exportPaneTooltip', { number: slotNumber })}
                    aria-busy={Boolean(exportingFormat) || undefined}
                    disabled={paneState !== 'ready' || Boolean(exportingFormat)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    {exportingFormat ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={4}
                    className="z-50 min-w-[172px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/50"
                  >
                    <ExportMenuItems
                      paneId={paneId}
                      supportedExports={supportedExports}
                      exportingFormat={exportingFormat}
                      onExport={onExport}
                    />
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}

            <button
              type="button"
              data-testid={`pane-maximize-${paneId}`}
              title={isMaximized ? t('paneRestoreBtn') : t('paneMaximizeBtn')}
              aria-label={isMaximized ? t('paneRestoreBtn') : t('paneMaximizeBtn')}
              aria-pressed={isMaximized}
              onClick={() => onToggleMaximize(paneId)}
              className={
                isMaximized
                  ? 'inline-flex h-6 items-center gap-1 rounded-md border border-blue-300 bg-white px-2 text-[11px] font-semibold text-blue-700 shadow-2xs transition hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-blue-800 dark:bg-slate-800 dark:text-blue-300 dark:hover:bg-blue-950/60'
                  : 'inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }
            >
              {isMaximized ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>{t('paneRestoreShort')}</span>
                </>
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>

            {canClose && onClose && (
              <button
                type="button"
                data-testid={`pane-close-${paneId}`}
                title={t('paneCloseBtn')}
                aria-label={`${t('paneCloseBtn')}: ${title}`}
                onClick={() => onClose(paneId)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-red-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-red-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="relative min-h-0 min-w-0 flex-1">
        <div ref={setContainerRef} className="h-full w-full" />

        {showBootingOverlay && (
          <div
            data-testid={`pane-loading-overlay-${paneId}`}
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-50/80 dark:bg-slate-950/80"
          >
            <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
              {t('bootingPlugin')}
            </div>
          </div>
        )}

        {pendingManifestFetchUrl && paneState !== 'error' && (
          <div
            role="region"
            aria-label={t('manifestFetchTitle')}
            data-testid="manifest-fetch-prompt"
            data-pane-id={paneId}
            className="absolute inset-0 z-20 flex items-center justify-center bg-slate-50/95 p-4 dark:bg-slate-950/95"
          >
            <div className="w-full max-w-md rounded-2xl border border-amber-300 bg-white p-5 shadow-lg dark:border-amber-800 dark:bg-slate-900">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-amber-100 p-2 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {t('manifestFetchTitle')}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {t('manifestFetchDesc')}
                  </p>
                </div>
              </div>
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs break-all dark:border-slate-700 dark:bg-slate-800/70">
                <code
                  data-testid="manifest-fetch-url"
                  className="font-mono text-slate-800 dark:text-slate-200"
                >
                  {pendingManifestFetchUrl}
                </code>
              </div>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                {onCancelManifestFetch && (
                  <button
                    type="button"
                    data-testid="btn-cancel-manifest-fetch"
                    onClick={() => onCancelManifestFetch(paneId)}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {t('gateCancelBtn')}
                  </button>
                )}
                {onConfirmManifestFetch && (
                  <button
                    type="button"
                    data-testid="btn-confirm-manifest-fetch"
                    onClick={() => onConfirmManifestFetch(paneId)}
                    className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none"
                  >
                    {t('manifestFetchConfirmBtn')}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {paneState === 'error' && paneError && (
          <div
            role="alert"
            data-testid="pane-error-boundary"
            data-pane-id={paneId}
            className="absolute inset-0 z-20 flex items-center justify-center bg-slate-50/95 p-4 dark:bg-slate-950/95"
          >
            <div className="max-w-md rounded-2xl border border-red-200 bg-white p-5 text-center shadow-lg dark:border-red-800 dark:bg-slate-900">
              <AlertCircle className="mx-auto h-8 w-8 text-red-500 dark:text-red-400" />
              <h2 className="mt-2.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                {t('paneErrorTitle')}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {paneError}
              </p>
              <button
                type="button"
                onClick={() => onReload(paneId)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t('reloadPane')}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
});
