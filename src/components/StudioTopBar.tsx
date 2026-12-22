import type { ExportFormat, ExportOptions } from '@oaksjs/plugin/types';
import type { DataSource } from '@oaksjs/shell';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Check,
  Code2,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  Pencil,
  Printer,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { GrampsBridgeStatus } from '../hooks/useGrampsBridge.js';
import type { StudioLocale } from '../i18n.js';
import type { PluginApprovalRecord } from '../lib/approvals.js';
import { isLoopbackUrl } from '../lib/gramps-bridge.js';
import { getPaneBadgeStyle, type PaneId, type PresetLayoutId } from '../lib/layout.js';
import { buildWikiTreeStudioHref } from '../lib/links.js';
import type { PersonSearchEngine } from '../lib/person-search.js';
import type { RecentDatasetEntry } from '../lib/recent-datasets.js';
import type { StudioTheme } from '../lib/theme.js';
import type { SourceSpec } from '../lib/url-state.js';
import type { WikiTreeUser, WikiTreeWatchlistItem } from '../lib/wikitree-auth.js';
import { BrandIcon } from './BrandIcon.js';
import { DatasetSwitcherMenu } from './DatasetSwitcherMenu.js';
import { ExportMenuItems } from './ExportMenuItems.js';
import { LayoutPicker } from './LayoutPicker.js';
import { PersonSearch } from './PersonSearch.js';
import { StudioSettingsMenu } from './StudioSettingsMenu.js';
import { WikiTreeAccountMenu } from './WikiTreeAccountMenu.js';

interface StudioTopBarProps {
  embed: boolean;
  isStaticMode: boolean;
  hasData: boolean;
  isMultiPane: boolean;
  sourceSpec: SourceSpec;
  sourceLabel: string;
  usedCorsProxy?: boolean;
  sourceLoading: boolean;
  recentDatasets: RecentDatasetEntry[];
  searchEngine: PersonSearchEngine;
  dataSource: DataSource | null;
  rootPersonId: string | null;
  layoutPreset: PresetLayoutId;
  maximized: boolean;
  shareCopied: boolean;
  focusedPaneId: PaneId;
  focusedSlotNumber: number;
  focusedPaneTitle: string;
  focusedPaneReady: boolean;
  focusedSupportedExports: ExportFormat[];
  focusedExportingFormat: ExportFormat | null;
  onWikiTreeAuthHost: boolean;
  wtUser: WikiTreeUser | null;
  wtAuthChecking: boolean;
  wtWatchlist: WikiTreeWatchlistItem[];
  wtWatchlistTotal: number;
  wtWatchlistLoading: boolean;
  wtWatchlistError: string | null;
  theme: StudioTheme;
  approvals: PluginApprovalRecord[];
  activeDevPane: { paneId: PaneId; slotNumber: number; url: string } | null;
  showWikiTreeProxyBanner: boolean;
  onDisconnectDevPane: (paneId: PaneId) => void;
  onBrandHomeClick: () => void;
  onSwitchSource: (spec: SourceSpec) => void;
  onOpenDataLoader: () => void;
  onSetRootPerson: (personId: string) => void;
  onSelectPreset: (preset: PresetLayoutId) => void;
  onShareLink: () => void;
  onExport: (paneId: PaneId, format: ExportFormat, options?: ExportOptions) => void;
  onWikiTreeLogin: () => void;
  onWikiTreeLogout: () => void;
  onRefreshWatchlist: () => void;
  onLocaleChange: (locale: StudioLocale) => void;
  onThemeChange: (theme: StudioTheme) => void;
  onOpenCatalog: () => void;
  onRevokeApproval: (approvalKey: string) => void;
  onClearApprovals: () => void;
  onDismissWikiTreeProxyBanner: () => void;
  isLocalGramps?: boolean;
  grampsBridgeStatus?: GrampsBridgeStatus;
  grampsSyncEnabled?: boolean;
  selectedPersonId?: string | null;
  onToggleGrampsSync?: () => void;
  onEditInGramps?: () => void;
}

/** Unified Studio top navigation bar, Developer Mode banner, and WikiTree CORS proxy info banner. */
export const StudioTopBar = memo(function StudioTopBar({
  embed,
  isStaticMode,
  hasData,
  isMultiPane,
  sourceSpec,
  sourceLabel,
  usedCorsProxy,
  sourceLoading,
  recentDatasets,
  searchEngine,
  dataSource,
  rootPersonId,
  layoutPreset,
  maximized,
  shareCopied,
  focusedPaneId,
  focusedSlotNumber,
  focusedPaneTitle,
  focusedPaneReady,
  focusedSupportedExports,
  focusedExportingFormat,
  onWikiTreeAuthHost,
  wtUser,
  wtAuthChecking,
  wtWatchlist,
  wtWatchlistTotal,
  wtWatchlistLoading,
  wtWatchlistError,
  theme,
  approvals,
  activeDevPane,
  showWikiTreeProxyBanner,
  onDisconnectDevPane,
  onBrandHomeClick,
  onSwitchSource,
  onOpenDataLoader,
  onSetRootPerson,
  onSelectPreset,
  onShareLink,
  onExport,
  onWikiTreeLogin,
  onWikiTreeLogout,
  onRefreshWatchlist,
  onLocaleChange,
  onThemeChange,
  onOpenCatalog,
  onRevokeApproval,
  onClearApprovals,
  onDismissWikiTreeProxyBanner,
  isLocalGramps = false,
  grampsBridgeStatus = 'idle',
  grampsSyncEnabled = true,
  selectedPersonId = null,
  onToggleGrampsSync,
  onEditInGramps,
}: StudioTopBarProps) {
  const { t } = useTranslation();
  const isUnshareableLocal =
    sourceSpec.kind === 'local' ||
    isLocalGramps ||
    (sourceSpec.kind === 'url' && isLoopbackUrl(sourceSpec.url));
  const activeGrampsPersonId = selectedPersonId ?? rootPersonId;

  return (
    <>
      {/* Developer Mode Banner */}
      {activeDevPane && (
        <div
          data-testid="dev-mode-banner"
          className="flex items-center justify-between gap-3 bg-amber-500 px-4 py-1.5 text-xs font-semibold text-amber-950"
        >
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4" />
            <span>
              {isMultiPane && `${t('devModeBannerPane', { number: activeDevPane.slotNumber })} · `}
              {t('devModeBanner')} ({activeDevPane.url})
            </span>
          </div>
          <button
            type="button"
            onClick={() => onDisconnectDevPane(activeDevPane.paneId)}
            className="rounded bg-amber-950 px-2.5 py-0.5 text-amber-50 hover:bg-amber-900 focus-visible:ring-2 focus-visible:ring-amber-950 focus-visible:outline-none"
          >
            {t('devModeDisconnectBtn')}
          </button>
        </div>
      )}

      {/* Unified Top Navigation Bar (hidden in Minimal / Embed Mode) */}
      {!embed && (
        <header
          data-testid="studio-topbar"
          className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 shadow-2xs sm:h-14 sm:flex-nowrap sm:gap-3 sm:px-4 sm:py-0 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-initial sm:gap-3">
            {isStaticMode ? (
              <div
                data-testid="brand-home-static"
                className="flex shrink-0 items-center gap-2 rounded-lg font-bold tracking-tight text-slate-900 dark:text-slate-100"
              >
                <BrandIcon className="h-8 w-8 shrink-0 rounded-lg shadow-xs" />
                <span className={hasData ? 'hidden lg:inline' : 'inline'}>{t('appTitle')}</span>
              </div>
            ) : (
              <button
                type="button"
                data-testid="btn-brand-home"
                onClick={onBrandHomeClick}
                title={t('backToStartScreen')}
                aria-label={`${t('appTitle')} — ${t('backToStartScreen')}`}
                className="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg font-bold tracking-tight text-slate-900 hover:opacity-85 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-slate-100"
              >
                <BrandIcon className="h-8 w-8 shrink-0 rounded-lg shadow-xs" />
                <span className={hasData ? 'hidden lg:inline' : 'inline'}>{t('appTitle')}</span>
              </button>
            )}

            {hasData && !isStaticMode && (
              <DatasetSwitcherMenu
                currentSpec={sourceSpec}
                currentLabel={sourceLabel}
                usedCorsProxy={usedCorsProxy}
                loading={sourceLoading}
                recentDatasets={recentDatasets}
                onSwitchSource={onSwitchSource}
                onOpenDataLoader={onOpenDataLoader}
              />
            )}
          </div>

          {hasData && (
            <PersonSearch
              searchEngine={searchEngine}
              dataSource={dataSource}
              rootPersonId={rootPersonId}
              onSelectPerson={onSetRootPerson}
            />
          )}

          {/* Right: Gramps Bridge Controls, Layout Picker, Share, Export, Gear Menu */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {hasData && isLocalGramps && (onToggleGrampsSync || onEditInGramps) && (
              <div
                data-testid="gramps-bridge-controls"
                className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800/80"
              >
                {grampsBridgeStatus !== 'idle' && (
                  <span
                    data-testid="gramps-bridge-status"
                    title={
                      grampsBridgeStatus === 'connected'
                        ? t('grampsStatusConnected')
                        : grampsBridgeStatus === 'connecting'
                          ? t('grampsStatusConnecting')
                          : t('grampsStatusDisconnected')
                    }
                    className="inline-flex items-center gap-1.5 px-1 font-medium text-slate-700 dark:text-slate-200"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        grampsBridgeStatus === 'connected'
                          ? 'bg-emerald-500'
                          : grampsBridgeStatus === 'connecting'
                            ? 'animate-pulse bg-amber-500'
                            : 'bg-rose-500'
                      }`}
                    />
                    <span className="hidden xl:inline">Gramps</span>
                  </span>
                )}
                {onToggleGrampsSync && (
                  <button
                    type="button"
                    data-testid="btn-gramps-sync"
                    onClick={onToggleGrampsSync}
                    aria-pressed={grampsSyncEnabled}
                    title={grampsSyncEnabled ? t('grampsSyncOnTooltip') : t('grampsSyncOffTooltip')}
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                      grampsSyncEnabled
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200'
                        : 'text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-700'
                    }`}
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span className="hidden lg:inline">{t('grampsSyncBtn')}</span>
                  </button>
                )}
                {onEditInGramps && activeGrampsPersonId && (
                  <button
                    type="button"
                    data-testid="btn-edit-in-gramps"
                    onClick={onEditInGramps}
                    title={t('grampsEditTooltip')}
                    className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700 shadow-2xs hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Pencil className="h-3 w-3" />
                    <span className="hidden lg:inline">{t('grampsEditBtn')}</span>
                  </button>
                )}
              </div>
            )}

            {hasData && (
              <LayoutPicker value={layoutPreset} maximized={maximized} onChange={onSelectPreset} />
            )}

            {hasData && (
              <button
                type="button"
                data-testid="btn-share-link"
                onClick={onShareLink}
                title={
                  shareCopied
                    ? t('shareCopied')
                    : isUnshareableLocal
                      ? t('shareLocalNotice')
                      : t('shareTooltip')
                }
                aria-label={
                  shareCopied
                    ? t('shareCopied')
                    : `${t('shareBtn')} — ${isUnshareableLocal ? t('shareLocalNotice') : t('shareTooltip')}`
                }
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                  shareCopied
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : isUnshareableLocal
                      ? 'border-slate-200 bg-slate-50/70 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400 dark:hover:bg-slate-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {shareCopied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : isUnshareableLocal ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Share2 className="h-3.5 w-3.5" />
                )}
                <span className="hidden lg:inline">
                  {shareCopied ? t('shareCopied') : t('shareBtn')}
                </span>
              </button>
            )}

            {hasData && (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    data-testid="btn-export-menu"
                    title={
                      isMultiPane && focusedSupportedExports.length === 0
                        ? t('exportNoFormatsForPane', { number: focusedSlotNumber })
                        : isMultiPane
                          ? t('exportPaneTooltip', { number: focusedSlotNumber })
                          : t('exportTooltip')
                    }
                    aria-label={
                      isMultiPane
                        ? t('exportPaneTooltip', { number: focusedSlotNumber })
                        : t('exportTooltip')
                    }
                    aria-busy={Boolean(focusedExportingFormat) || undefined}
                    disabled={
                      !focusedPaneReady ||
                      focusedSupportedExports.length === 0 ||
                      Boolean(focusedExportingFormat)
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {focusedExportingFormat ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden md:inline">
                      {focusedExportingFormat ? t('exportingBtn') : t('exportBtn')}
                    </span>
                    {isMultiPane && (
                      <span
                        className={`hidden h-4 min-w-4 items-center justify-center rounded px-1 text-[9.5px] font-bold md:inline-flex ${getPaneBadgeStyle(focusedSlotNumber).badgeBg} ${getPaneBadgeStyle(focusedSlotNumber).badgeText}`}
                      >
                        {focusedSlotNumber}
                      </span>
                    )}
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    className="z-50 min-w-[180px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/50"
                  >
                    {isMultiPane && (
                      <div className="mb-1 border-b border-slate-100 px-2.5 py-1 text-[10.5px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        {t('exportPaneHeader', {
                          number: focusedSlotNumber,
                          title: focusedPaneTitle,
                        })}
                      </div>
                    )}
                    <ExportMenuItems
                      paneId={focusedPaneId}
                      supportedExports={focusedSupportedExports}
                      exportingFormat={focusedExportingFormat}
                      onExport={onExport}
                      includeTestIds
                    />
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}

            {onWikiTreeAuthHost && !isStaticMode && (
              <WikiTreeAccountMenu
                user={wtUser}
                authChecking={wtAuthChecking}
                watchlist={wtWatchlist}
                watchlistTotal={wtWatchlistTotal}
                watchlistLoading={wtWatchlistLoading}
                watchlistError={wtWatchlistError}
                loadingSource={sourceLoading}
                onLogin={onWikiTreeLogin}
                onLogout={onWikiTreeLogout}
                onOpenProfile={(wikitreeId) => onSwitchSource({ kind: 'wikitree', wikitreeId })}
                onRefreshWatchlist={onRefreshWatchlist}
              />
            )}

            <StudioSettingsMenu
              onLocaleChange={onLocaleChange}
              theme={theme}
              onThemeChange={onThemeChange}
              hasData={hasData}
              layoutPreset={layoutPreset}
              onSelectPreset={onSelectPreset}
              onOpenCatalog={onOpenCatalog}
              approvals={approvals}
              onRevokeApproval={onRevokeApproval}
              onClearApprovals={onClearApprovals}
            />
          </div>
        </header>
      )}

      {/* WikiTree CORS Proxy Info Banner (shown when viewing WikiTree via proxy off apps.wikitree.com) */}
      {showWikiTreeProxyBanner && sourceSpec.kind === 'wikitree' && (
        <div
          data-testid="wikitree-proxy-banner"
          role="status"
          className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200"
        >
          <p className="leading-snug">
            {t('wikitreeCorsProxyBannerPrefix')}{' '}
            <a
              href={buildWikiTreeStudioHref(sourceSpec.wikitreeId)}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="wikitree-proxy-banner-link"
              className="inline-flex items-center gap-1 rounded font-semibold text-amber-950 underline decoration-amber-600/60 underline-offset-2 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-amber-100 dark:decoration-amber-400/60 dark:hover:text-blue-300"
            >
              {t('wikitreeCorsProxyLinkLabel')}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            .
          </p>
          <button
            type="button"
            onClick={onDismissWikiTreeProxyBanner}
            aria-label={t('dismiss')}
            className="shrink-0 rounded p-0.5 text-amber-700 hover:bg-amber-100 hover:text-amber-950 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-amber-300 dark:hover:bg-amber-900/50 dark:hover:text-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
});

interface EmbedOverlayProps {
  searchEngine: PersonSearchEngine;
  dataSource: DataSource | null;
  rootPersonId: string | null;
  focusedPaneId: PaneId;
  focusedPaneReady: boolean;
  focusedSupportedExports: ExportFormat[];
  focusedExportingFormat: ExportFormat | null;
  fullStudioHref: string;
  onSelectPerson: (personId: string) => void;
  onExport: (paneId: PaneId, format: ExportFormat, options?: ExportOptions) => void;
}

/** Compact floating toolbar rendered in `?embed=1` mode. */
export const EmbedModeOverlay = memo(function EmbedModeOverlay({
  searchEngine,
  dataSource,
  rootPersonId,
  focusedPaneId,
  focusedPaneReady,
  focusedSupportedExports,
  focusedExportingFormat,
  fullStudioHref,
  onSelectPerson,
  onExport,
}: EmbedOverlayProps) {
  const { t } = useTranslation();
  const singleExportFormat =
    focusedSupportedExports.length === 1 ? focusedSupportedExports[0]! : null;
  const singleExportLabel =
    singleExportFormat === 'svg'
      ? t('exportSvg')
      : singleExportFormat === 'png'
        ? t('exportPng')
        : singleExportFormat === 'pdf'
          ? t('exportPdf')
          : singleExportFormat === 'print-html'
            ? t('exportPrint')
            : t('exportTooltip');

  return (
    <div
      data-testid="embed-overlay"
      className="absolute top-3 right-3 z-30 flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 p-1.5 shadow-md backdrop-blur-xs dark:border-slate-700/90 dark:bg-slate-900/95"
    >
      <PersonSearch
        compact
        searchEngine={searchEngine}
        dataSource={dataSource}
        rootPersonId={rootPersonId}
        onSelectPerson={onSelectPerson}
      />
      {singleExportFormat ? (
        <button
          type="button"
          data-testid="embed-export-btn"
          aria-busy={Boolean(focusedExportingFormat) || undefined}
          disabled={!focusedPaneReady || Boolean(focusedExportingFormat)}
          onClick={() =>
            onExport(
              focusedPaneId,
              singleExportFormat,
              singleExportFormat === 'png' ? { scale: 2 } : undefined,
            )
          }
          title={singleExportLabel}
          aria-label={singleExportLabel}
          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {focusedExportingFormat ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
          ) : singleExportFormat === 'print-html' ? (
            <Printer className="h-4 w-4" />
          ) : (
            <Download className="h-4 w-4" />
          )}
        </button>
      ) : focusedSupportedExports.length > 1 ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              data-testid="embed-export-menu"
              aria-busy={Boolean(focusedExportingFormat) || undefined}
              disabled={!focusedPaneReady || Boolean(focusedExportingFormat)}
              title={t('exportTooltip')}
              aria-label={t('exportTooltip')}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {focusedExportingFormat ? (
                <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
              ) : (
                <Download className="h-4 w-4" />
              )}
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={6}
              className="z-50 min-w-[180px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/50"
            >
              <ExportMenuItems
                paneId={focusedPaneId}
                supportedExports={focusedSupportedExports}
                exportingFormat={focusedExportingFormat}
                onExport={onExport}
                includeTestIds
              />
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : null}
      <a
        href={fullStudioHref}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="embed-open-full"
        title={t('embedOpenFull')}
        aria-label={t('embedOpenFull')}
        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-300"
      >
        <ExternalLink className="h-4 w-4" />
      </a>
    </div>
  );
});
