import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Clock, Database, FolderOpen, Loader2, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale } from '../i18n.js';
import { sourceSpecKey, type RecentDatasetEntry } from '../lib/recent-datasets.js';
import type { SourceSpec } from '../lib/url-state.js';
import { getLocalizedSourceLabel, PREDEFINED_DATASETS } from '../predefined-datasets.js';

interface Props {
  currentSpec: SourceSpec;
  currentLabel: string;
  rootPersonId?: string | null;
  usedCorsProxy?: boolean;
  loading?: boolean;
  recentDatasets: RecentDatasetEntry[];
  onSwitchSource: (spec: SourceSpec) => void;
  onOpenDataLoader: () => void;
}

/** Top-bar dropdown menu for switching between recent datasets, built-in sample trees, or opening the data loader. */
export function DatasetSwitcherMenu({
  currentSpec,
  currentLabel,
  rootPersonId = null,
  usedCorsProxy,
  loading = false,
  recentDatasets,
  onSwitchSource,
  onOpenDataLoader,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = toStudioLocale(i18n.language);
  const currentKey = sourceSpecKey(currentSpec);
  const displaySpec: SourceSpec =
    currentSpec.kind === 'wikitree' && rootPersonId
      ? { kind: 'wikitree', wikitreeId: rootPersonId }
      : currentSpec;
  const displayLabel = getLocalizedSourceLabel(displaySpec, currentLabel, locale);

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            data-testid="btn-dataset-switcher"
            aria-busy={loading || undefined}
            title={t('datasetSwitcherTooltip')}
            className="flex h-9 min-w-0 max-w-[240px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/60 px-2 text-xs font-semibold text-slate-900 transition hover:border-blue-400 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-8 sm:max-w-[280px] sm:px-2.5 dark:border-blue-800 dark:bg-blue-950/50 dark:text-slate-100 dark:hover:border-blue-700 dark:hover:bg-blue-950/80"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600 dark:text-blue-400" />
            ) : (
              <Database className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            )}
            <span className="truncate">{displayLabel}</span>
            {currentSpec.kind === 'local' && (
              <span className="hidden rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 lg:inline dark:bg-emerald-950/70 dark:text-emerald-300">
                {t('localBadge')}
              </span>
            )}
            {usedCorsProxy && (
              <span
                data-testid="cors-proxy-badge"
                className="hidden shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 sm:inline dark:bg-amber-950/70 dark:text-amber-300"
              >
                {t('proxyBadge')}
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={6}
            data-testid="dataset-switcher-menu"
            className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/50"
          >
            {/* Recently Used */}
            {recentDatasets.length > 0 && (
              <>
                <DropdownMenu.Label className="flex items-center gap-1.5 px-2.5 py-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  <Clock className="h-3 w-3" />
                  {t('datasetMenuRecent')}
                </DropdownMenu.Label>
                {recentDatasets.map((entry) => {
                  const isCurrent = entry.key === currentKey;
                  const entryLabel = getLocalizedSourceLabel(entry.spec, entry.label, locale);
                  return (
                    <DropdownMenu.Item
                      key={entry.key}
                      data-testid={`switcher-recent-${entry.key}`}
                      disabled={loading}
                      onSelect={() => onSwitchSource(entry.spec)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 dark:text-slate-200 dark:data-[highlighted]:bg-blue-950/60 dark:data-[highlighted]:text-blue-300"
                    >
                      <span className="truncate">{entryLabel}</span>
                      {isCurrent && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                      )}
                    </DropdownMenu.Item>
                  );
                })}
                <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100 dark:bg-slate-800" />
              </>
            )}

            {/* Built-in Sample Trees */}
            <DropdownMenu.Label className="flex items-center gap-1.5 px-2.5 py-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              <Sparkles className="h-3 w-3" />
              {t('datasetMenuSamples')}
            </DropdownMenu.Label>
            {PREDEFINED_DATASETS.map((ds) => {
              const spec: SourceSpec =
                ds.id === 'demo' ? { kind: 'demo' } : { kind: 'preset', presetId: ds.id };
              const isCurrent = sourceSpecKey(spec) === currentKey;
              return (
                <DropdownMenu.Item
                  key={ds.id}
                  data-testid={`switcher-sample-${ds.id}`}
                  disabled={loading}
                  onSelect={() => onSwitchSource(spec)}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 dark:text-slate-200 dark:data-[highlighted]:bg-blue-950/60 dark:data-[highlighted]:text-blue-300"
                >
                  <span className="truncate">{t(ds.titleKey)}</span>
                  {isCurrent && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                  )}
                </DropdownMenu.Item>
              );
            })}
            <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100 dark:bg-slate-800" />

            {/* Non-destructive data loader view */}
            <DropdownMenu.Item
              data-testid="switcher-open-data-loader"
              onSelect={onOpenDataLoader}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-blue-700 outline-none data-[highlighted]:bg-blue-50 dark:text-blue-400 dark:data-[highlighted]:bg-blue-950/60"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              {t('datasetMenuLoadNew')}
            </DropdownMenu.Item>

            <div className="hidden [@media(hover:hover)]:block">
              <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100 dark:bg-slate-800" />
              <div className="px-2.5 py-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('datasetMenuDropTip')}
              </div>
            </div>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
