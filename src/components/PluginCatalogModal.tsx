import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Code2,
  Columns2,
  ExternalLink,
  Globe,
  Info,
  Search,
  ShieldCheck,
  Star,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPaneBadgeStyle } from '../lib/layout.js';
import {
  getPluginCategory,
  getPluginQueryHints,
  PLUGIN_CATEGORIES,
  type PluginCategory,
  type PluginQueryHint,
} from '../lib/plugin-categories.js';
import {
  pluginEntryKey,
  resolvePluginPreviewUrl,
  type RegistryPluginEntry,
} from '../lib/registry.js';
import { InlineMarkdown } from './SafeMarkdown.js';

const CATEGORY_LABEL_KEYS = {
  trees: 'catalogCategoryTrees',
  fans: 'catalogCategoryFans',
  timelines: 'catalogCategoryTimelines',
  details: 'catalogCategoryDetails',
  analysis: 'catalogCategoryAnalysis',
} as const satisfies Record<PluginCategory, string>;

const QUERY_HINT_LABEL_KEYS = {
  ancestors: 'catalogHintAncestors',
  descendants: 'catalogHintDescendants',
  fullTree: 'catalogHintFullTree',
} as const satisfies Record<PluginQueryHint, string>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plugins: RegistryPluginEntry[];
  activePluginKey: string;
  activePaneSlots?: Record<string, number[]>;
  focusedSlotNumber?: number;
  targetSlotNumber?: number | null;
  effectiveTheme?: 'light' | 'dark';
  devModeUrl: string | null;
  canOpenInSplit?: boolean;
  filter?: string;
  onFilterChange?: (filter: string) => void;
  category?: PluginCategory | 'all';
  onCategoryChange?: (category: PluginCategory | 'all') => void;
  onSelectRegistryPlugin: (entry: RegistryPluginEntry) => void;
  onOpenInSplit?: (entry: RegistryPluginEntry) => void;
  onShowPluginInfo?: (entry: RegistryPluginEntry) => void;
  onRemoveCustomPlugin?: (manifestUrl: string) => void;
  onLoadCustomManifest: (manifestUrl: string) => void;
  onConnectDevMode: (localhostUrl: string) => void;
  onDisconnectDevMode: () => void;
  strictFrameSrc?: boolean;
}

const DEFAULT_STRICT_FRAME_SRC =
  typeof __OAKS_STRICT_FRAME_SRC__ !== 'undefined'
    ? __OAKS_STRICT_FRAME_SRC__
    : import.meta.env.VITE_STRICT_FRAME_SRC === '1';

/** Dialog for browsing registry plugins, loading custom OAKS manifest URLs, and connecting localhost dev mode. */
export function PluginCatalogModal({
  open,
  onOpenChange,
  plugins,
  activePluginKey,
  activePaneSlots,
  focusedSlotNumber = 1,
  targetSlotNumber = null,
  effectiveTheme = 'light',
  devModeUrl,
  canOpenInSplit = false,
  filter: controlledFilter,
  onFilterChange,
  category: controlledCategory,
  onCategoryChange,
  onSelectRegistryPlugin,
  onOpenInSplit,
  onShowPluginInfo,
  onRemoveCustomPlugin,
  onLoadCustomManifest,
  onConnectDevMode,
  onDisconnectDevMode,
  strictFrameSrc = DEFAULT_STRICT_FRAME_SRC,
}: Props) {
  const { t, i18n } = useTranslation();
  const [customUrl, setCustomUrl] = useState('');
  const [devUrl, setDevUrl] = useState(devModeUrl ?? 'http://localhost:5174');
  const [uncontrolledFilter, setUncontrolledFilter] = useState('');
  const [uncontrolledCategory, setUncontrolledCategory] = useState<PluginCategory | 'all'>('all');

  const isFilterControlled = controlledFilter !== undefined;
  const isCategoryControlled = controlledCategory !== undefined;
  const filter = isFilterControlled ? controlledFilter : uncontrolledFilter;
  const category = isCategoryControlled ? controlledCategory : uncontrolledCategory;

  const setFilter = (next: string) => {
    if (onFilterChange) onFilterChange(next);
    if (!isFilterControlled) setUncontrolledFilter(next);
  };
  const setCategory = (next: PluginCategory | 'all') => {
    if (onCategoryChange) onCategoryChange(next);
    if (!isCategoryControlled) setUncontrolledCategory(next);
  };

  useEffect(() => {
    if (devModeUrl) {
      setDevUrl(devModeUrl);
    }
  }, [devModeUrl]);

  useEffect(() => {
    if (!open && !isFilterControlled) setUncontrolledFilter('');
    if (!open && !isCategoryControlled) setUncontrolledCategory('all');
  }, [open, isFilterControlled, isCategoryControlled]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<PluginCategory, number>();
    for (const plugin of plugins) {
      const cat = getPluginCategory(plugin);
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return counts;
  }, [plugins]);

  const presentCategories = useMemo(
    () => PLUGIN_CATEGORIES.filter((cat) => (categoryCounts.get(cat) ?? 0) > 0),
    [categoryCounts],
  );

  const filteredPlugins = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return plugins.filter((plugin) => {
      if (category !== 'all' && getPluginCategory(plugin) !== category) {
        return false;
      }
      if (!q) return true;
      const localized = resolveLocalizedManifestMetadata(plugin, i18n.language);
      return (
        localized.title.toLowerCase().includes(q) ||
        localized.description.toLowerCase().includes(q) ||
        plugin.id.toLowerCase().includes(q) ||
        plugin.author.toLowerCase().includes(q)
      );
    });
  }, [plugins, filter, category, i18n.language]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px]" />
        <Dialog.Content
          data-testid="plugin-catalog-modal"
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[88dvh] w-[min(860px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="shrink-0 border-b border-slate-200 px-4 pt-4 pb-3 sm:px-6 sm:pt-6 sm:pb-4 dark:border-slate-800">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Dialog.Title className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {t('catalogTitle')}
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {t('catalogDesc')}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label={t('closeLabel')}
                  className="-mt-1 -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-8 sm:w-8 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-5 w-5" />
                </button>
              </Dialog.Close>
            </div>

            {plugins.length > 3 && (
              <div className="mt-3 space-y-2.5 sm:mt-4">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    data-testid="catalog-filter-input"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder={t('catalogFilterPlaceholder')}
                    aria-label={t('catalogFilterPlaceholder')}
                    className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  {filter && (
                    <button
                      type="button"
                      onClick={() => setFilter('')}
                      aria-label={t('clearSearchLabel')}
                      className="absolute right-2 flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:hover:bg-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {presentCategories.length > 1 && (
                  <div
                    role="group"
                    aria-label={t('catalogTitle')}
                    data-testid="catalog-category-chips"
                    className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
                  >
                    <button
                      type="button"
                      data-testid="catalog-category-all"
                      aria-pressed={category === 'all'}
                      onClick={() => setCategory('all')}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                        category === 'all'
                          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-slate-100'
                      }`}
                    >
                      <span>{t('catalogCategoryAll')}</span>
                      <span className="text-[10.5px] opacity-75">{plugins.length}</span>
                    </button>
                    {presentCategories.map((cat) => {
                      const active = category === cat;
                      const count = categoryCounts.get(cat) ?? 0;
                      return (
                        <button
                          key={cat}
                          type="button"
                          data-testid={`catalog-category-${cat}`}
                          aria-pressed={active}
                          onClick={() => setCategory(cat)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                            active
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-slate-100'
                          }`}
                        >
                          <span>{t(CATEGORY_LABEL_KEYS[cat])}</span>
                          <span className="text-[10.5px] opacity-75">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {/* Curated & Custom Catalog Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {filteredPlugins.map((plugin) => {
                const key = pluginEntryKey(plugin);
                const isActive = !devModeUrl && key === activePluginKey;
                const otherSlots = (activePaneSlots?.[key] ?? []).filter(
                  (slot) => slot !== focusedSlotNumber,
                );
                const isOffline = plugin.networkAccess.length === 0;
                const preview = resolvePluginPreviewUrl(plugin, effectiveTheme, 'card');
                const localized = resolveLocalizedManifestMetadata(plugin, i18n.language);
                const queryHints = getPluginQueryHints(plugin);
                return (
                  <div
                    key={key}
                    data-testid={`plugin-card-${plugin.id}`}
                    className={`flex flex-col overflow-hidden rounded-xl border bg-white transition dark:bg-slate-900 ${
                      isActive
                        ? 'border-blue-500 ring-2 ring-blue-500/20 dark:border-blue-400 dark:ring-blue-400/25'
                        : 'border-slate-200 hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600'
                    }`}
                  >
                    {preview.url ? (
                      <img
                        src={preview.url}
                        alt={localized.title}
                        loading="lazy"
                        decoding="async"
                        className={`h-28 w-full border-b border-slate-100 bg-slate-50 object-cover dark:border-slate-800 dark:bg-slate-800 ${
                          effectiveTheme === 'dark' && !preview.isDarkAsset
                            ? 'dark:brightness-90'
                            : ''
                        }`}
                      />
                    ) : (
                      <div className="flex h-28 items-center justify-center border-b border-slate-100 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400">
                        {plugin.id}
                      </div>
                    )}

                    <div className="flex flex-1 flex-col p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {localized.title}
                        </h3>
                        {plugin.githubStars !== undefined && (
                          <span
                            title={t('catalogStarsTitle')}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                            {plugin.githubStars}
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 flex-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        <InlineMarkdown text={localized.description} />
                      </p>

                      {/* Factual & Capability Badges */}
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {isOffline ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                            <WifiOff className="h-3 w-3" />
                            {t('badgeOffline')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                            <Globe className="h-3 w-3" />
                            {t('badgeNetwork')}
                          </span>
                        )}

                        {plugin.curated ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                            <ShieldCheck className="h-3 w-3" />
                            {t('badgeCurated')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-800 dark:bg-purple-950/50 dark:text-purple-300">
                            {t('badgeCustom')}
                          </span>
                        )}

                        {queryHints.map((hint) => (
                          <span
                            key={hint}
                            data-testid={`catalog-hint-${plugin.id}-${hint}`}
                            className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {t(QUERY_HINT_LABEL_KEYS[hint])}
                          </span>
                        ))}

                        {otherSlots.map((slot) => {
                          const slotStyle = getPaneBadgeStyle(slot);
                          return (
                            <span
                              key={slot}
                              data-testid={`catalog-open-slot-${plugin.id}-${slot}`}
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${slotStyle.focusCardBg} ${slotStyle.focusTabText}`}
                            >
                              {t('catalogOpenInPane', { number: slot })}
                            </span>
                          );
                        })}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span title={plugin.author} className="truncate">
                            {plugin.author}
                          </span>
                          {plugin.repositoryUrl && (
                            <a
                              href={plugin.repositoryUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 rounded text-slate-400 hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:hover:text-blue-400"
                              title={t('catalogRepoTitle')}
                              aria-label={`${t('catalogRepoTitle')}: ${localized.title}`}
                            >
                              <ExternalLink aria-hidden="true" className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <div className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5">
                          {canOpenInSplit && onOpenInSplit && (
                            <button
                              type="button"
                              data-testid={`catalog-split-${plugin.id}`}
                              title={`${t('railOpenInSplitBtn')}: ${localized.title}`}
                              aria-label={`${t('railOpenInSplitBtn')}: ${localized.title}`}
                              onClick={() => onOpenInSplit(plugin)}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-blue-50 hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-7 sm:w-7 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
                            >
                              <Columns2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                            </button>
                          )}
                          {onShowPluginInfo && (
                            <button
                              type="button"
                              data-testid={`catalog-info-${plugin.id}`}
                              title={`${t('railAboutBtn')}: ${localized.title}`}
                              aria-label={`${t('railAboutBtn')}: ${localized.title}`}
                              onClick={() => onShowPluginInfo(plugin)}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-blue-50 hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-7 sm:w-7 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
                            >
                              <Info className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                            </button>
                          )}
                          {plugin.customManifestUrl && onRemoveCustomPlugin && (
                            <button
                              type="button"
                              data-testid={`catalog-remove-${plugin.id}`}
                              title={t('removeCustomPlugin')}
                              aria-label={`${t('removeCustomPlugin')}: ${localized.title}`}
                              onClick={() => onRemoveCustomPlugin(plugin.customManifestUrl!)}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-7 sm:w-7 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                            >
                              <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid={`select-plugin-${plugin.id}`}
                            onClick={() => onSelectRegistryPlugin(plugin)}
                            className={`max-w-full rounded-lg px-3 py-2 text-center text-xs leading-tight font-semibold focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:py-1 ${
                              isActive
                                ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                                : 'bg-blue-600 text-white hover:bg-blue-700'
                            }`}
                          >
                            {isActive
                              ? t('catalogActiveBtn')
                              : targetSlotNumber
                                ? t('vizInfoUseInPaneBtn', { number: targetSlotNumber })
                                : t('catalogUseBtn')}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
              {filteredPlugins.length === 0 && (filter.trim() || category !== 'all') && (
                <p
                  data-testid="catalog-no-matches"
                  className="col-span-full rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400"
                >
                  {t('catalogNoMatches')}
                </p>
              )}
            </div>

            {/* Custom Manifest URL */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (customUrl.trim()) onLoadCustomManifest(customUrl.trim());
              }}
              className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/70"
            >
              <label
                htmlFor="custom-manifest-url-input"
                className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                {t('customManifestTitle')}
              </label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="custom-manifest-url-input"
                  type="url"
                  data-testid="custom-manifest-input"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder={t('customManifestPlaceholder')}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  data-testid="btn-load-custom-manifest"
                  disabled={!customUrl.trim()}
                  className="shrink-0 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 sm:py-1.5 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  {t('customManifestBtn')}
                </button>
              </div>
            </form>

            {/* Developer Mode */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!strictFrameSrc && !devModeUrl && devUrl.trim()) {
                  onConnectDevMode(devUrl.trim());
                }
              }}
              className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-800/70 dark:bg-amber-950/35"
            >
              <label
                htmlFor="dev-mode-url-input"
                className="flex items-center gap-2 text-sm font-semibold text-amber-950 dark:text-amber-200"
              >
                <Code2 className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                {t('devModeTitle')}
              </label>
              <p className="mt-1 text-xs text-amber-900 dark:text-amber-300/90">
                {strictFrameSrc ? t('devModeDisabledStrictCsp') : t('devModeDesc')}
              </p>
              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <input
                  id="dev-mode-url-input"
                  type="url"
                  data-testid="dev-mode-url-input"
                  value={devUrl}
                  disabled={Boolean(devModeUrl) || strictFrameSrc}
                  onChange={(e) => setDevUrl(e.target.value)}
                  placeholder={t('devModeUrlPlaceholder')}
                  className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-base text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-amber-50 disabled:text-amber-900/80 sm:text-xs dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:disabled:bg-amber-950/50 dark:disabled:text-amber-200/80"
                />
                {devModeUrl ? (
                  <button
                    type="button"
                    onClick={onDisconnectDevMode}
                    className="shrink-0 rounded-lg bg-amber-700 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-800 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none sm:py-1.5"
                  >
                    {t('devModeDisconnectBtn')}
                  </button>
                ) : (
                  <button
                    type="submit"
                    data-testid="btn-connect-dev-mode"
                    disabled={strictFrameSrc}
                    className="shrink-0 rounded-lg bg-amber-700 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-800 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                  >
                    {t('devModeConnectBtn')}
                  </button>
                )}
              </div>
            </form>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
