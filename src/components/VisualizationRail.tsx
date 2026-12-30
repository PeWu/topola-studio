import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Globe,
  Info,
  Layers,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPaneBadgeStyle } from '../lib/layout.js';
import {
  pluginEntryKey,
  resolvePluginPreviewUrl,
  type RegistryPluginEntry,
} from '../lib/registry.js';
import { stripInlineMarkdown } from './SafeMarkdown.js';

interface Props {
  plugins: RegistryPluginEntry[];
  activePluginKey: string;
  /** Map of plugin key -> 1-based visible pane slot numbers when >1 pane is open. */
  activePaneSlots?: Record<string, number[]>;
  /** 1-based slot number of the currently focused pane when >1 pane is open. */
  focusedSlotNumber?: number;
  /** Effective Studio color theme used to pick light/dark preview thumbnails. */
  effectiveTheme?: 'light' | 'dark';
  /** Whether a dataset is currently loaded (affects rail click hints and slot badges). */
  hasData?: boolean;
  /** Whether the workspace can open another split pane from the rail. */
  canOpenInSplit?: boolean;
  devModeActive: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectPlugin: (entry: RegistryPluginEntry) => void;
  onOpenInSplit?: (entry: RegistryPluginEntry) => void;
  onShowPluginInfo: (entry: RegistryPluginEntry) => void;
  onOpenCatalog?: () => void;
  onRemoveCustomPlugin?: (manifestUrl: string) => void;
}

/**
 * Compact horizontal visualization switcher shown on narrow/mobile viewports (< 768px)
 * so switching visualizations stays 1-click and obvious without crushing the canvas.
 */
export const MobileVisualizationBar = memo(function MobileVisualizationBar({
  plugins,
  activePluginKey,
  activePaneSlots,
  focusedSlotNumber = 1,
  effectiveTheme = 'light',
  hasData = false,
  isMultiPane = false,
  devModeActive,
  onSelectPlugin,
  onShowPluginInfo,
  onOpenCatalog,
}: Omit<
  Props,
  'collapsed' | 'onToggleCollapse' | 'onRemoveCustomPlugin' | 'onOpenInSplit' | 'canOpenInSplit'
> & { isMultiPane?: boolean }) {
  const { t, i18n } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const compactMulti = hasData && isMultiPane;
  const activePlugin = !devModeActive
    ? (plugins.find((p) => pluginEntryKey(p) === activePluginKey) ?? plugins[0])
    : undefined;
  const activePluginTitle = activePlugin
    ? resolveLocalizedManifestMetadata(activePlugin, i18n.language).title
    : '';
  const focusedStyle = getPaneBadgeStyle(focusedSlotNumber);

  const updateScrollCues = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateScrollCues();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateScrollCues);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateScrollCues, plugins.length, compactMulti]);

  useEffect(() => {
    const activeEl = scrollRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
    }
  }, [activePluginKey, plugins.length]);

  return (
    <nav
      aria-label={t('railTitle')}
      data-testid="mobile-visualization-bar"
      className={`flex shrink-0 items-center border-b border-slate-200 bg-white pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] md:hidden dark:border-slate-800 dark:bg-slate-900 ${
        compactMulti ? 'py-0.5' : 'py-1'
      }`}
    >
      <div className="relative min-w-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={updateScrollCues}
          className="no-scrollbar flex items-center gap-1 overflow-x-auto"
        >
          {plugins.map((plugin) => {
            const key = pluginEntryKey(plugin);
            const isActive = !devModeActive && key === activePluginKey;
            const slots = hasData ? (activePaneSlots?.[key] ?? []) : [];
            const preview = resolvePluginPreviewUrl(plugin, effectiveTheme, 'icon');
            const localized = resolveLocalizedManifestMetadata(plugin, i18n.language);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={isActive}
                data-testid={`mobile-rail-plugin-${plugin.id}`}
                onClick={() => onSelectPlugin(plugin)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border font-semibold whitespace-nowrap transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                  compactMulti
                    ? 'px-2 py-1 text-[11px] [@media(max-height:500px)]:py-0.5'
                    : 'gap-1.5 px-2.5 py-1.5 text-xs [@media(max-height:500px)]:py-1'
                } ${
                  isActive
                    ? `${focusedStyle.focusCardBorder} ${focusedStyle.focusCardBg} ${focusedStyle.focusTabText} shadow-2xs`
                    : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500'
                }`}
              >
                {preview.url && !compactMulti && (
                  <img
                    src={preview.url}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    className={`h-4 w-5 rounded border border-slate-200 object-cover dark:border-slate-700 ${
                      effectiveTheme === 'dark' && !preview.isDarkAsset ? 'dark:brightness-90' : ''
                    }`}
                  />
                )}
                <span>{localized.title}</span>
                {slots.length > 0 && (
                  <span className="inline-flex items-center gap-0.5">
                    {slots.map((slot) => {
                      const style = getPaneBadgeStyle(slot);
                      return (
                        <span
                          key={slot}
                          className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[9px] font-bold ${style.badgeBg} ${style.badgeText}`}
                        >
                          {slot}
                        </span>
                      );
                    })}
                  </span>
                )}
                {!plugin.curated && (
                  <span
                    data-testid={`mobile-rail-custom-badge-${plugin.id}`}
                    className="rounded bg-purple-100 px-1 py-0.5 text-[9px] font-semibold text-purple-800 dark:bg-purple-900/60 dark:text-purple-200"
                  >
                    {t('badgeCustomShort')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {canScrollLeft && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-white to-transparent dark:from-slate-900"
          />
        )}
        {canScrollRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-white to-transparent dark:from-slate-900"
          />
        )}
      </div>
      {(activePlugin || onOpenCatalog) && (
        <div className="ml-1 flex shrink-0 items-center gap-1 border-l border-slate-200 pl-1.5 dark:border-slate-700">
          {activePlugin && (
            <button
              type="button"
              data-testid={`mobile-rail-info-${activePlugin.id}`}
              title={`${t('railAboutBtn')}: ${activePluginTitle}`}
              aria-label={`${t('railAboutBtn')}: ${activePluginTitle}`}
              onClick={() => onShowPluginInfo(activePlugin)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-300"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          )}
          {onOpenCatalog && (
            <button
              type="button"
              data-testid="mobile-rail-catalog"
              title={t('railBrowseCatalog')}
              aria-label={t('railBrowseCatalog')}
              onClick={onOpenCatalog}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-slate-500 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-300"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </nav>
  );
});

/** Collapsible left sidebar listing available visualization plugins with preview thumbnails and info triggers. */
export const VisualizationRail = memo(function VisualizationRail({
  plugins,
  activePluginKey,
  activePaneSlots,
  focusedSlotNumber = 1,
  effectiveTheme = 'light',
  hasData = false,
  canOpenInSplit = false,
  devModeActive,
  collapsed,
  onToggleCollapse,
  onSelectPlugin,
  onOpenInSplit,
  onShowPluginInfo,
  onOpenCatalog,
  onRemoveCustomPlugin,
}: Props) {
  const { t, i18n } = useTranslation();
  const [railFilter, setRailFilter] = useState('');
  const hasMultiPaneSlots = Boolean(
    hasData && activePaneSlots && Object.keys(activePaneSlots).length > 0,
  );
  const focusedStyle = getPaneBadgeStyle(focusedSlotNumber);

  const filteredPlugins = useMemo(() => {
    const q = railFilter.trim().toLowerCase();
    if (!q) return plugins;
    return plugins.filter((plugin) => {
      const localized = resolveLocalizedManifestMetadata(plugin, i18n.language);
      return (
        localized.title.toLowerCase().includes(q) ||
        localized.description.toLowerCase().includes(q) ||
        plugin.id.toLowerCase().includes(q) ||
        plugin.author.toLowerCase().includes(q)
      );
    });
  }, [plugins, railFilter, i18n.language]);

  const getCardActionHint = (plugin: RegistryPluginEntry): string => {
    const localized = resolveLocalizedManifestMetadata(plugin, i18n.language);
    if (!hasMultiPaneSlots) return stripInlineMarkdown(localized.description);
    return t('railClickReplaceHint', { title: localized.title, number: focusedSlotNumber });
  };

  if (collapsed) {
    return (
      <aside
        aria-label={t('railTitle')}
        data-testid="visualization-rail"
        data-collapsed="true"
        className="hidden h-full w-14 shrink-0 flex-col items-center gap-2 border-r border-slate-200 bg-white py-3 md:flex dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          data-testid="btn-toggle-rail"
          onClick={onToggleCollapse}
          title={t('railExpand')}
          aria-label={t('railExpand')}
          aria-expanded={false}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronRight className="h-4 w-4" />
        </button>

        <div className="my-1 h-px w-8 shrink-0 bg-slate-200 dark:bg-slate-800" />

        <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-0.5">
          {plugins.map((plugin) => {
            const key = pluginEntryKey(plugin);
            const isActive = !devModeActive && key === activePluginKey;
            const slots = hasMultiPaneSlots ? (activePaneSlots?.[key] ?? []) : [];
            const preview = resolvePluginPreviewUrl(plugin, effectiveTheme, 'icon');
            const localized = resolveLocalizedManifestMetadata(plugin, i18n.language);
            return (
              <div key={key} className="group relative shrink-0">
                <button
                  type="button"
                  data-testid={`rail-plugin-${plugin.id}`}
                  title={getCardActionHint(plugin)}
                  aria-label={localized.title}
                  aria-pressed={isActive}
                  onClick={() => onSelectPlugin(plugin)}
                  className={`relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                    isActive
                      ? `${focusedStyle.focusCardBorder} ring-2 ${focusedStyle.ringColor}`
                      : slots.length > 0
                        ? 'border-slate-300 ring-1 ring-slate-300/60 dark:border-slate-600 dark:ring-slate-600/60'
                        : 'border-slate-200 hover:border-blue-300 dark:border-slate-700 dark:hover:border-blue-500'
                  }`}
                >
                  {preview.url ? (
                    <img
                      src={preview.url}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      decoding="async"
                      className={`h-full w-full object-cover ${
                        effectiveTheme === 'dark' && !preview.isDarkAsset
                          ? 'dark:brightness-90'
                          : ''
                      }`}
                    />
                  ) : (
                    <Layers className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  )}
                  {slots.length > 0 && (
                    <span
                      className={`absolute right-0.5 bottom-0.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded px-0.5 text-[8.5px] font-bold shadow-xs ${getPaneBadgeStyle(slots.includes(focusedSlotNumber) ? focusedSlotNumber : slots[0]!).badgeBg} ${getPaneBadgeStyle(slots.includes(focusedSlotNumber) ? focusedSlotNumber : slots[0]!).badgeText}`}
                    >
                      {slots.join('·')}
                    </span>
                  )}
                </button>
                {hasData && canOpenInSplit && onOpenInSplit && (
                  <button
                    type="button"
                    data-testid={`rail-collapsed-split-${plugin.id}`}
                    title={`${t('railOpenInSplitBtn')}: ${localized.title}`}
                    aria-label={`${t('railOpenInSplitBtn')}: ${localized.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenInSplit(plugin);
                    }}
                    className="absolute -top-1 -right-1 inline-flex h-4.5 w-4.5 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-xs transition group-focus-within:opacity-100 group-hover:opacity-100 hover:border-blue-600 hover:bg-blue-600 hover:text-white focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none [@media(hover:hover)]:opacity-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <Columns2 className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {onOpenCatalog && (
          <>
            <div className="my-0.5 h-px w-8 shrink-0 bg-slate-200 dark:bg-slate-800" />
            <button
              type="button"
              data-testid="btn-rail-catalog"
              onClick={onOpenCatalog}
              title={t('railBrowseCatalog')}
              aria-label={t('railBrowseCatalog')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 text-slate-500 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
            >
              <Plus className="h-4 w-4" />
            </button>
          </>
        )}
      </aside>
    );
  }

  return (
    <aside
      aria-label={t('railTitle')}
      data-testid="visualization-rail"
      data-collapsed="false"
      className="hidden h-full w-56 shrink-0 flex-col border-r border-slate-200 bg-white p-3 md:flex dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="mb-2 flex shrink-0 items-center justify-between px-1">
        <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
          {t('railTitle')}
        </span>
        <button
          type="button"
          data-testid="btn-toggle-rail"
          onClick={onToggleCollapse}
          title={t('railCollapse')}
          aria-label={t('railCollapse')}
          aria-expanded={true}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>

      {hasMultiPaneSlots && (
        <div
          data-testid="rail-target-pane-hint"
          className="mb-2 flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >
          <span
            className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[9.5px] font-bold ${focusedStyle.badgeBg} ${focusedStyle.badgeText}`}
          >
            {focusedSlotNumber}
          </span>
          <span className="truncate">{t('railTargetPane', { number: focusedSlotNumber })}</span>
        </div>
      )}

      {plugins.length > 6 && (
        <div className="relative mb-2 flex shrink-0 items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            data-testid="rail-filter-input"
            value={railFilter}
            onChange={(e) => setRailFilter(e.target.value)}
            placeholder={t('catalogFilterPlaceholder')}
            aria-label={t('catalogFilterPlaceholder')}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1 pr-7 pl-7.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:focus:bg-slate-800"
          />
          {railFilter && (
            <button
              type="button"
              onClick={() => setRailFilter('')}
              aria-label={t('clearSearchLabel')}
              className="absolute right-1.5 flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:hover:bg-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      <div
        data-testid="visualization-rail-list"
        className="rail-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1"
      >
        {filteredPlugins.map((plugin) => {
          const key = pluginEntryKey(plugin);
          const isActive = !devModeActive && key === activePluginKey;
          const slots = hasMultiPaneSlots ? (activePaneSlots?.[key] ?? []) : [];
          const isOffline = plugin.networkAccess.length === 0;
          const isCustomUrl = Boolean(plugin.customManifestUrl);
          const preview = resolvePluginPreviewUrl(plugin, effectiveTheme, 'card');
          const localized = resolveLocalizedManifestMetadata(plugin, i18n.language);
          return (
            <div
              key={key}
              className={`group relative shrink-0 overflow-hidden rounded-xl border transition ${
                isActive
                  ? `${focusedStyle.focusCardBorder} ${focusedStyle.focusCardBg} shadow-xs ring-2 ${focusedStyle.ringColor}`
                  : slots.length > 0
                    ? 'border-slate-300 bg-slate-50/60 dark:border-slate-600 dark:bg-slate-800/70'
                    : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500 dark:hover:bg-slate-800/70'
              }`}
            >
              <button
                type="button"
                data-testid={`rail-plugin-${plugin.id}`}
                aria-pressed={isActive}
                title={getCardActionHint(plugin)}
                onClick={() => onSelectPlugin(plugin)}
                className="flex w-full flex-col text-left focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none focus-visible:ring-inset"
              >
                <div className="relative aspect-[2/1] w-full shrink-0 overflow-hidden border-b border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/60">
                  {preview.url ? (
                    <img
                      src={preview.url}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      decoding="async"
                      className={`h-full w-full object-cover transition duration-200 group-hover:scale-[1.03] ${
                        effectiveTheme === 'dark' && !preview.isDarkAsset
                          ? 'dark:brightness-90'
                          : ''
                      }`}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center gap-1.5 px-2 text-[10px] font-medium text-slate-400">
                      <Layers className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{plugin.id}</span>
                    </div>
                  )}
                  <div className="absolute top-1.5 left-1.5 flex max-w-[calc(100%-5.5rem)] items-center gap-1">
                    {!plugin.curated && (
                      <span
                        data-testid={`rail-custom-badge-${plugin.id}`}
                        title={t('badgeCustomShort')}
                        className="min-w-0 truncate rounded-full bg-purple-100/95 px-1.5 py-0.5 text-[9px] font-semibold text-purple-800 shadow-2xs"
                      >
                        {t('badgeCustomShort')}
                      </span>
                    )}
                    {!isOffline && (
                      <span
                        title={t('badgeNetwork')}
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-50/95 text-amber-800 shadow-2xs"
                      >
                        <Globe className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center justify-between gap-1.5 px-2.5 py-2">
                  <span
                    title={localized.title}
                    className="min-w-0 flex-1 text-xs leading-snug font-bold text-slate-900 dark:text-slate-100"
                  >
                    {localized.title}
                  </span>
                  {hasMultiPaneSlots
                    ? slots.length > 0 && (
                        <span className="flex shrink-0 items-center gap-1">
                          {slots.map((slot) => {
                            const style = getPaneBadgeStyle(slot);
                            return (
                              <span
                                key={slot}
                                data-testid={`rail-slot-badge-${plugin.id}-${slot}`}
                                className={`inline-flex h-4.5 min-w-4.5 items-center justify-center rounded px-1 text-[10px] font-bold ${style.badgeBg} ${style.badgeText}`}
                              >
                                {slot}
                              </span>
                            );
                          })}
                        </span>
                      )
                    : isActive && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400" />
                      )}
                </div>
              </button>

              <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                {hasData && canOpenInSplit && onOpenInSplit && (
                  <button
                    type="button"
                    data-testid={`rail-split-${plugin.id}`}
                    title={`${t('railOpenInSplitBtn')}: ${localized.title}`}
                    aria-label={`${t('railOpenInSplitBtn')}: ${localized.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenInSplit(plugin);
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200/90 bg-white/92 text-slate-500 shadow-2xs backdrop-blur-[1px] transition group-focus-within:opacity-100 group-hover:opacity-100 hover:border-blue-600 hover:bg-blue-600 hover:text-white focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none [@media(hover:hover)]:opacity-0 dark:border-slate-700/90 dark:bg-slate-900/90 dark:text-slate-300"
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                  </button>
                )}
                {isCustomUrl && onRemoveCustomPlugin && (
                  <button
                    type="button"
                    data-testid={`rail-remove-${plugin.id}`}
                    title={`${t('removeCustomPlugin')}: ${localized.title}`}
                    aria-label={`${t('removeCustomPlugin')}: ${localized.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveCustomPlugin(plugin.customManifestUrl!);
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200/90 bg-white/92 text-slate-500 shadow-2xs backdrop-blur-[1px] transition hover:border-red-500 hover:bg-red-500 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700/90 dark:bg-slate-900/90 dark:text-slate-300"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  data-testid={`rail-info-${plugin.id}`}
                  title={`${t('railAboutBtn')}: ${localized.title}`}
                  aria-label={`${t('railAboutBtn')}: ${localized.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowPluginInfo(plugin);
                  }}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200/90 bg-white/92 text-slate-500 shadow-2xs backdrop-blur-[1px] transition hover:border-blue-600 hover:bg-blue-600 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700/90 dark:bg-slate-900/90 dark:text-slate-300"
                >
                  <Info className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
        {filteredPlugins.length === 0 && railFilter.trim() && (
          <p
            data-testid="rail-no-matches"
            className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400"
          >
            {t('catalogNoMatches')}
          </p>
        )}
      </div>

      {onOpenCatalog && (
        <div className="mt-2.5 shrink-0 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <button
            type="button"
            data-testid="btn-rail-catalog"
            onClick={onOpenCatalog}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-blue-500 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('railBrowseCatalog')}</span>
          </button>
        </div>
      )}
    </aside>
  );
});
