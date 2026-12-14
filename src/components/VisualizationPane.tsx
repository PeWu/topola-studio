import type { ExportFormat } from '@oaksjs/plugin/types';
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
  Printer,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPaneBadgeStyle, type PaneId } from '../lib/layout.js';
import { pluginEntryKey, type RegistryPluginEntry } from '../lib/registry.js';

const BOOTING_OVERLAY_DELAY_MS = 180;

interface Props {
  paneId: PaneId;
  slotNumber: number;
  showHeader: boolean;
  isFocused: boolean;
  isMaximized: boolean;
  pluginParam: string;
  plugins: RegistryPluginEntry[];
  devModeUrl: string | null;
  paneState: PaneSessionState;
  paneError: string | null;
  supportedExports: ExportFormat[];
  exportingFormat: ExportFormat | null;
  onRegisterContainer: (paneId: PaneId, el: HTMLDivElement | null) => void;
  onFocus: (paneId: PaneId) => void;
  onSelectPlugin: (paneId: PaneId, entry: RegistryPluginEntry) => void;
  onExport: (paneId: PaneId, format: ExportFormat) => void;
  onToggleMaximize: (paneId: PaneId) => void;
  onReload: (paneId: PaneId) => void;
}

/**
 * Self-contained workspace pane wrapping an OAKS plugin iframe container, optional multi-pane
 * header (slot badge, plugin switcher, export, maximize), delayed booting spinner, and error UI.
 */
export function VisualizationPane({
  paneId,
  slotNumber,
  showHeader,
  isFocused,
  isMaximized,
  pluginParam,
  plugins,
  devModeUrl,
  paneState,
  paneError,
  supportedExports,
  exportingFormat,
  onRegisterContainer,
  onFocus,
  onSelectPlugin,
  onExport,
  onToggleMaximize,
  onReload,
}: Props) {
  const { t } = useTranslation();
  const [showBootingOverlay, setShowBootingOverlay] = useState(false);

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
    : (currentPlugin?.title ?? pluginParam);

  return (
    <section
      aria-label={t('paneAriaLabel', { number: slotNumber, title })}
      data-testid={`workspace-pane-${paneId}`}
      data-focused={isFocused ? 'true' : 'false'}
      onClickCapture={() => onFocus(paneId)}
      className={`relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-white ${
        showHeader && isFocused
          ? 'border-t-2 border-t-blue-600'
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
              ? 'border-blue-200/80 bg-blue-50/70'
              : 'border-slate-200 bg-slate-50/90 hover:bg-slate-100/70'
          }`}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={`inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded px-1 text-[10px] font-bold ${badge.badgeBg} ${badge.badgeText}`}
            >
              {slotNumber}
            </span>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-testid={`pane-switcher-${paneId}`}
                  className="inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-slate-800 transition hover:bg-white/80 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
                >
                  {devModeUrl && <Code2 className="h-3 w-3 shrink-0 text-amber-600" />}
                  <span className="truncate">{title}</span>
                  <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={4}
                  className="z-50 max-h-72 min-w-[196px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                >
                  {plugins.map((entry) => {
                    const key = pluginEntryKey(entry);
                    const isSelected = !devModeUrl && key === pluginParam;
                    return (
                      <DropdownMenu.Item
                        key={key}
                        data-testid={`pane-switch-opt-${paneId}-${entry.id}`}
                        onSelect={() => onSelectPlugin(paneId, entry)}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
                      >
                        <span className="truncate">{entry.title}</span>
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                      </DropdownMenu.Item>
                    );
                  })}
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
                    title={t('exportTooltip')}
                    aria-label={t('exportTooltip')}
                    disabled={paneState !== 'ready' || Boolean(exportingFormat)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40"
                  >
                    {exportingFormat ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={4}
                    className="z-50 min-w-[160px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                  >
                    {supportedExports.map((fmt) => (
                      <DropdownMenu.Item
                        key={fmt}
                        disabled={Boolean(exportingFormat)}
                        onSelect={() => onExport(paneId, fmt)}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
                      >
                        {fmt === 'print-html' ? (
                          <Printer className="h-3.5 w-3.5" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        {fmt === 'svg'
                          ? t('exportSvg')
                          : fmt === 'png'
                            ? t('exportPng')
                            : fmt === 'pdf'
                              ? t('exportPdf')
                              : t('exportPrint')}
                      </DropdownMenu.Item>
                    ))}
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
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
            >
              {isMaximized ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      <div className="relative min-h-0 min-w-0 flex-1">
        <div ref={setContainerRef} className="h-full w-full" />

        {showBootingOverlay && (
          <div
            data-testid={`pane-loading-overlay-${paneId}`}
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-50/80"
          >
            <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              {t('bootingPlugin')}
            </div>
          </div>
        )}

        {paneState === 'error' && paneError && (
          <div
            data-testid="pane-error-boundary"
            className="absolute inset-0 z-20 flex items-center justify-center bg-slate-50/95 p-4"
          >
            <div className="max-w-md rounded-2xl border border-red-200 bg-white p-5 text-center shadow-lg">
              <AlertCircle className="mx-auto h-8 w-8 text-red-500" />
              <h2 className="mt-2.5 text-sm font-bold text-slate-900">{t('paneErrorTitle')}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{paneError}</p>
              <button
                type="button"
                onClick={() => onReload(paneId)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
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
}
