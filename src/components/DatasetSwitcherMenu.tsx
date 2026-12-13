import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Clock, Database, Home } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale } from '../i18n.js';
import { sourceSpecKey, type RecentDatasetEntry } from '../lib/recent-datasets.js';
import type { SourceSpec } from '../lib/url-state.js';
import { getLocalizedSourceLabel } from '../predefined-datasets.js';

interface Props {
  currentSpec: SourceSpec;
  currentLabel: string;
  usedCorsProxy?: boolean;
  recentDatasets: RecentDatasetEntry[];
  onSwitchSource: (spec: SourceSpec) => void;
  onBackToLauncher: () => void;
}

/** Top-bar dropdown menu for switching between recent datasets or returning to the data loader. */
export function DatasetSwitcherMenu({
  currentSpec,
  currentLabel,
  usedCorsProxy,
  recentDatasets,
  onSwitchSource,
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
            title={t('datasetSwitcherTooltip')}
            className="flex min-w-0 max-w-[240px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/60 px-2.5 py-1.5 text-xs font-semibold text-slate-900 transition hover:border-blue-400 hover:bg-blue-50 sm:max-w-[280px]"
          >
            <Database className="h-3.5 w-3.5 shrink-0 text-blue-600" />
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
                      onSelect={() => onSwitchSource(entry.spec)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none hover:bg-blue-50 hover:text-blue-700"
                    >
                      <span className="truncate">{entryLabel}</span>
                      {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                    </DropdownMenu.Item>
                  );
                })}
                <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100" />
              </>
            )}

            {/* Home screen link to load / switch data */}
            <DropdownMenu.Item
              data-testid="switcher-back-launcher"
              onSelect={onBackToLauncher}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-blue-700 outline-none hover:bg-blue-50"
            >
              <Home className="h-3.5 w-3.5" />
              {t('datasetMenuBackLauncher')}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
