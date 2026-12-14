import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Clock, Database, FolderOpen, Home, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale } from '../i18n.js';
import { sourceSpecKey, type RecentDatasetEntry } from '../lib/recent-datasets.js';
import type { SourceSpec } from '../lib/url-state.js';
import { getLocalizedSourceLabel } from '../predefined-datasets.js';

interface Props {
  currentSpec: SourceSpec;
  currentLabel: string;
  usedCorsProxy?: boolean;
  loading?: boolean;
  recentDatasets: RecentDatasetEntry[];
  onSwitchSource: (spec: SourceSpec) => void;
  onOpenSourceModal: () => void;
  onBackToLauncher: () => void;
}

/** Top-bar dropdown menu for switching between recent datasets, opening the source dialog, or returning to the data loader. */
export function DatasetSwitcherMenu({
  currentSpec,
  currentLabel,
  usedCorsProxy,
  loading = false,
  recentDatasets,
  onSwitchSource,
  onOpenSourceModal,
  onBackToLauncher,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = toStudioLocale(i18n.language);
  const currentKey = sourceSpecKey(currentSpec);
  const displayLabel = getLocalizedSourceLabel(currentSpec, currentLabel, locale);

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            data-testid="btn-dataset-switcher"
            aria-busy={loading || undefined}
            title={t('datasetSwitcherTooltip')}
            className="flex min-w-0 max-w-[240px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/60 px-2.5 py-1.5 text-xs font-semibold text-slate-900 transition hover:border-blue-400 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:max-w-[280px]"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600" />
            ) : (
              <Database className="h-3.5 w-3.5 shrink-0 text-blue-600" />
            )}
            <span className="truncate">{displayLabel}</span>
            {currentSpec.kind === 'local' && (
              <span className="hidden rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 lg:inline">
                {t('localBadge')}
              </span>
            )}
            {usedCorsProxy && (
              <span
                data-testid="cors-proxy-badge"
                className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900"
              >
                {t('proxyBadge')}
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={6}
            data-testid="dataset-switcher-menu"
            className="z-50 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
          >
            {/* Recently Used */}
            {recentDatasets.length > 0 && (
              <>
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase">
                  <Clock className="h-3 w-3" />
                  {t('datasetMenuRecent')}
                </div>
                {recentDatasets.map((entry) => {
                  const isCurrent = entry.key === currentKey;
                  const entryLabel = getLocalizedSourceLabel(entry.spec, entry.label, locale);
                  return (
                    <DropdownMenu.Item
                      key={entry.key}
                      data-testid={`switcher-recent-${entry.key}`}
                      disabled={loading}
                      onSelect={() => onSwitchSource(entry.spec)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
                    >
                      <span className="truncate">{entryLabel}</span>
                      {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                    </DropdownMenu.Item>
                  );
                })}
                <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100" />
              </>
            )}

            {/* Non-destructive source switcher modal */}
            <DropdownMenu.Item
              data-testid="switcher-open-source-modal"
              onSelect={onOpenSourceModal}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-blue-700 outline-none data-[highlighted]:bg-blue-50"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              {t('datasetMenuLoadNew')}
            </DropdownMenu.Item>

            {/* Home screen link to load / switch data */}
            <DropdownMenu.Item
              data-testid="switcher-back-launcher"
              onSelect={onBackToLauncher}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
            >
              <Home className="h-3.5 w-3.5 shrink-0" />
              {t('datasetMenuBackLauncher')}
            </DropdownMenu.Item>

            <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100" />
            <div className="px-2.5 py-1 text-[11px] text-slate-400">{t('datasetMenuDropTip')}</div>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
