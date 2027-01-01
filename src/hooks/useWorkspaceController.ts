import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import type { HostShortcutEvent, PluginState, SettingsValues } from '@oaksjs/plugin/types';
import type { DataSource } from '@oaksjs/shell';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { extractSchemaDefaults } from '../components/QuickSettingsBar.js';
import { i18n, type StudioLocale } from '../i18n.js';
import { trackLocaleChange } from '../lib/analytics.js';
import { getApprovalDatasetScope, hasPluginApproval } from '../lib/approvals.js';
import { extractGrampsEditPersonId, isLoopbackUrl } from '../lib/gramps-bridge.js';
import {
  createWorkspaceLayout,
  DEFAULT_SLOT_PLUGINS,
  getLeafPaneIds,
  getSplitRatios,
  isMobileViewport,
  pickDefaultPluginForSlot,
  PRESET_PANE_IDS,
  presetForPaneCount,
  resetSplitRatio,
  savePresetRatios,
  switchWorkspacePreset,
  updateSplitRatio,
  type PaneId,
  type PresetLayoutId,
  type WorkspaceLayout,
} from '../lib/layout.js';
import type { PluginCategory } from '../lib/plugin-categories.js';
import { isSameOriginUrl } from '../lib/plugin-fetch.js';
import {
  clearSavedPluginSettings,
  loadSavedPluginSettings,
  savePluginSettings,
} from '../lib/plugin-settings-storage.js';
import { rememberDatasetRootPerson } from '../lib/recent-datasets.js';
import {
  extractPluginManifest,
  getCustomRegistryDisplayUrl,
  isAllowedPluginUrl,
  isRegistryOverrideAllowed,
  loadPluginRegistry,
  loadSavedCustomPlugins,
  pluginApprovalIdentity,
  pluginEntryKey,
  pluginRegistrySourceUrl,
  RegistryFetchError,
  RegistryTooLargeError,
  RegistryUrlProtocolError,
  saveCustomPlugins,
  type RegistryPluginEntry,
} from '../lib/registry.js';
import { getConfiguredStaticUrl } from '../lib/static-url.js';
import {
  isCustomManifestUrl,
  parseStudioUrl,
  savePreferredLocale,
  serializeStudioUrl,
  type SourceSpec,
  type StudioUrlState,
} from '../lib/url-state.js';
import { useDatasetLoader } from './useDatasetLoader.js';
import { useGrampsBridge } from './useGrampsBridge.js';
import {
  buildInitialPanesMap,
  createPaneRecord,
  paneHasConfigurableSettings,
  usePanePool,
  type PaneRecord,
} from './usePanePool.js';
import { usePluginLifecycle } from './usePluginLifecycle.js';
import { usePopStateSync } from './usePopStateSync.js';
import { useStudioSingletons } from './useStudioSingletons.js';
import {
  useGlobalFileDrop,
  useIframeFocusSync,
  useStudioTheme,
  useWorkspaceShortcuts,
} from './useStudioUtilities.js';
import { useWikiTreeAuth } from './useWikiTreeAuth.js';

const ALLOW_LOCAL_HTTP_NET =
  import.meta.env.DEV ||
  (typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'));

const RAIL_STORAGE_KEY = 'topola-studio:rail-collapsed:v1';
const RAIL_AUTO_COLLAPSE_BREAKPOINT_PX = 1024;

function loadSavedRailCollapsed(): boolean | null {
  try {
    const raw = window.localStorage.getItem(RAIL_STORAGE_KEY);
    if (raw === '1') return true;
    if (raw === '0') return false;
    return null;
  } catch {
    return null;
  }
}

function loadInitialRailCollapsed(): boolean {
  const saved = loadSavedRailCollapsed();
  if (saved !== null) return saved;
  return typeof window !== 'undefined' && window.innerWidth < RAIL_AUTO_COLLAPSE_BREAKPOINT_PX;
}

function safeHistoryUpdate(push: boolean, url: string): void {
  try {
    if (push) {
      window.history.pushState(null, '', url);
    } else {
      window.history.replaceState(null, '', url);
    }
  } catch {
    // Guard against browser history rate limits (e.g. WebKit SecurityError)
  }
}

/**
 * Top-level workspace controller coordinating dataset loading, multi-pane OAKS plugin lifecycle,
 * layout presets, settings/URL synchronization, WikiTree auth, and UI overlay state.
 */
export function useWorkspaceController() {
  const staticGedcomUrl = useMemo(() => getConfiguredStaticUrl(), []);
  const isStaticMode = Boolean(staticGedcomUrl);
  const initialUrl = useMemo(
    () => parseStudioUrl(window.location.search, { staticUrl: staticGedcomUrl }),
    [staticGedcomUrl],
  );

  // Auto-load data when a fixed static GEDCOM URL, explicit ?source=, ?embed=1, or custom ?plugin= URL is present;
  // otherwise start in the unified shell with VisualizationRail on the left and DataLoaderPanel in the center.
  const autoLoadOnBoot =
    isStaticMode ||
    initialUrl.embed ||
    initialUrl.hasExplicitSource ||
    initialUrl.panes.some((p) => isCustomManifestUrl(p));

  const [initialBooting, setInitialBooting] = useState<boolean>(autoLoadOnBoot);
  const [railCollapsed, setRailCollapsed] = useState<boolean>(() => loadInitialRailCollapsed());
  const [lastConfigurablePaneId, setLastConfigurablePaneId] = useState<PaneId | null>(null);
  const [lastExportablePaneId, setLastExportablePaneId] = useState<PaneId | null>(null);

  const [embed] = useState(initialUrl.embed);
  const [locale, setLocale] = useState<StudioLocale>(initialUrl.locale);
  const [sourceSpec, setSourceSpec] = useState<SourceSpec>(initialUrl.source);
  const [layout, setLayout] = useState<WorkspaceLayout>(() =>
    createWorkspaceLayout(initialUrl.layout, { ratios: initialUrl.ratios }),
  );
  const [panesById, setPanesById] = useState<Record<PaneId, PaneRecord>>(() =>
    buildInitialPanesMap(initialUrl),
  );
  const [rootPersonId, setRootPersonId] = useState<string | null>(initialUrl.rootPersonId);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(
    initialUrl.selectedPersonId,
  );
  const allowRegistryOverride = useMemo(
    () => isRegistryOverrideAllowed({ isStaticMode }),
    [isStaticMode],
  );
  const [registryUrlParam] = useState<string | undefined>(() =>
    allowRegistryOverride ? initialUrl.registryUrl : undefined,
  );
  const activeCustomRegistryUrl = useMemo(
    () => getCustomRegistryDisplayUrl(registryUrlParam),
    [registryUrlParam],
  );
  const confirmedRegistryUrlRef = useRef<string | null>(null);
  const [pendingRegistryConfirmUrl, setPendingRegistryConfirmUrl] = useState<string | null>(() => {
    if (!registryUrlParam || !activeCustomRegistryUrl) return null;
    if (isSameOriginUrl(activeCustomRegistryUrl)) return null;
    if (!isAllowedPluginUrl(registryUrlParam, { allowLocalHttp: ALLOW_LOCAL_HTTP_NET })) {
      return null;
    }
    return activeCustomRegistryUrl;
  });

  const [registryPlugins, setRegistryPlugins] = useState<RegistryPluginEntry[]>([]);
  const [customPlugins, setCustomPlugins] = useState<RegistryPluginEntry[]>(() =>
    loadSavedCustomPlugins({ allowLocalHttpNetworkAccess: ALLOW_LOCAL_HTTP_NET }),
  );
  const allPlugins = useMemo(
    () => [...registryPlugins, ...customPlugins],
    [registryPlugins, customPlugins],
  );

  const [dataSource, setDataSource] = useState<DataSource | null>(null);
  const [dismissedWikiTreeProxyBanner, setDismissedWikiTreeProxyBanner] = useState(false);
  const [workspaceToastError, setWorkspaceToastError] = useState<string | null>(null);
  const [workspaceToastInfo, setWorkspaceToastInfo] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const [dataLoaderOpen, setDataLoaderOpen] = useState(false);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [catalogFilter, setCatalogFilter] = useState('');
  const [catalogCategory, setCatalogCategory] = useState<PluginCategory | 'all'>('all');
  const [infoModalPlugin, setInfoModalPlugin] = useState<RegistryPluginEntry | null>(null);
  const [infoModalFromCatalog, setInfoModalFromCatalog] = useState(false);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [popupToast, setPopupToast] = useState<{ personId: string; url: string } | null>(null);

  // Refs for synchronous access in async callbacks
  const lastPluginTargetByPaneRef = useRef<
    Map<PaneId, { pluginParam: string; pluginsList: RegistryPluginEntry[] }>
  >(new Map());
  const layoutRef = useRef<WorkspaceLayout>(layout);
  const panesByIdRef = useRef<Record<PaneId, PaneRecord>>(panesById);
  const dataSourceRef = useRef<DataSource | null>(dataSource);
  const sourceSpecRef = useRef<SourceSpec>(initialUrl.source);
  const localeRef = useRef<StudioLocale>(initialUrl.locale);
  const rootPersonIdRef = useRef<string | null>(initialUrl.rootPersonId);
  const selectedPersonIdRef = useRef<string | null>(initialUrl.selectedPersonId);
  const registryPluginsRef = useRef<RegistryPluginEntry[]>(registryPlugins);
  const allPluginsRef = useRef<RegistryPluginEntry[]>(allPlugins);

  // Per-(paneId, pluginParam) settings memory across switches
  const settingsByPanePluginRef = useRef<Record<string, SettingsValues>>(
    (() => {
      const init: Record<string, SettingsValues> = {};
      for (const [paneId, vals] of Object.entries(initialUrl.paneSettings)) {
        const idx = PRESET_PANE_IDS[initialUrl.layout].indexOf(paneId);
        const pluginParam = idx >= 0 ? initialUrl.panes[idx] : undefined;
        if (pluginParam && Object.keys(vals).length > 0) {
          init[`${paneId}::${pluginParam}`] = vals;
        }
      }
      return init;
    })(),
  );

  const sourceSeqRef = useRef(0);
  const navigationRevisionRef = useRef(0);
  const popStateSeqRef = useRef(0);
  const resolveSeqByPaneRef = useRef<Map<PaneId, number>>(new Map());
  const skipHistoryPushRef = useRef(false);
  const pendingHistoryPushRef = useRef(false);
  const shareTimerRef = useRef<number | null>(null);
  const infoToastTimerRef = useRef<number | null>(null);
  const registryLoadPromiseRef = useRef<Promise<RegistryPluginEntry[]> | null>(null);
  const bootstrapRetryRef = useRef<() => void>(() => {});
  const backToDataLoaderRef = useRef<() => void>(() => {});
  const hostShortcutRef = useRef<(shortcut: HostShortcutEvent) => void>(() => {});
  const grampsNotifySelectRef = useRef<(pid: string | null) => void>(() => {});
  const grampsEditPersonRef = useRef<(pid: string | null) => Promise<boolean>>(async () => false);
  const grampsBaseUrlRef = useRef<string | null>(null);
  const grampsReloadRef = useRef<() => void>(() => {});

  const singletons = useStudioSingletons(ALLOW_LOCAL_HTTP_NET);

  // Keep refs in sync with latest state
  layoutRef.current = layout;
  panesByIdRef.current = panesById;
  dataSourceRef.current = dataSource;
  sourceSpecRef.current = sourceSpec;
  localeRef.current = locale;
  rootPersonIdRef.current = rootPersonId;
  selectedPersonIdRef.current = selectedPersonId;
  registryPluginsRef.current = registryPlugins;
  allPluginsRef.current = allPlugins;

  const {
    paneContainersRef,
    panePoolRef,
    activePaneKeysRef,
    devSessionsRef,
    mountSeqByPaneRef,
    getActiveSessionForPane,
    getAllActivePaneSessions,
    destroyDevPane,
    evictWarmPane,
    evictWarmPanesForPane,
    clearWarmPool,
    evictUnapprovedPanes,
    setVisiblePaneWrapperForPane,
    enforceWarmPoolLimit,
    registerPaneContainer,
    waitForPaneContainer,
    transferWarmPaneSlot,
  } = usePanePool(layoutRef);

  const { theme, effectiveTheme, effectiveThemeRef, handleThemeChange } =
    useStudioTheme(getAllActivePaneSessions);

  const globalDropRef = useRef<(file: File) => void>(() => {});
  const { draggingFile, resetDrag } = useGlobalFileDrop(embed || isStaticMode, (file) =>
    globalDropRef.current(file),
  );

  const setWtAuthPromptRef = useRef<(val: boolean) => void>(() => {});
  const {
    onWikiTreeAuthHost,
    wtUser,
    wtUserRef,
    wtAuthChecking,
    wtWatchlist,
    wtWatchlistRef,
    wtWatchlistTotal,
    wtWatchlistLoading,
    wtWatchlistError,
    loadWikiTreeWatchlist,
    handleWikiTreeLogin,
    handleWikiTreeLogout,
  } = useWikiTreeAuth({
    isStaticMode,
    localeRef,
    sourceSpecRef,
    searchEngine: singletons.searchEngine,
    setWorkspaceToastError,
    onAuthConfirmed: () => setWtAuthPromptRef.current(false),
  });

  const {
    storedTrees,
    grampsCapabilities,
    recentDatasets,
    sourceLoading,
    sourceError,
    failedSource,
    corsRetrySpec,
    wtAuthPromptForError,
    setWtAuthPromptForError,
    clearSourceErrors,
    cancelSourceLoad,
    refreshStoredTrees,
    activateSourceSpec,
    createUploadHandler,
    handleDeleteStoredTree,
  } = useDatasetLoader({
    isStaticMode,
    embed,
    onWikiTreeAuthHost,
    singletons,
    sourceSeqRef,
    dataSourceRef,
    setDataSource,
    sourceSpecRef,
    setSourceSpec,
    localeRef,
    rootPersonIdRef,
    setRootPersonId,
    selectedPersonIdRef,
    setSelectedPersonId,
    panesByIdRef,
    setPanesById,
    pendingHistoryPushRef,
    wtUserRef,
    wtWatchlistRef,
    setDataLoaderOpen,
    setDismissedWikiTreeProxyBanner,
    setWorkspaceToastError,
    resetDrag,
  });
  setWtAuthPromptRef.current = setWtAuthPromptForError;

  const { t } = useTranslation();

  const updatePaneRecord = useCallback(
    (paneId: PaneId, updater: (prev: PaneRecord) => PaneRecord) => {
      setPanesById((prev) => {
        const existing =
          prev[paneId] ?? createPaneRecord(paneId, DEFAULT_SLOT_PLUGINS[0] ?? 'topola-oaks');
        const nextRecord = updater(existing);
        const nextMap = { ...prev, [paneId]: nextRecord };
        panesByIdRef.current = nextMap;
        return nextMap;
      });
    },
    [],
  );

  const focusPane = useCallback((paneId: PaneId) => {
    setLayout((prev) => {
      if (prev.focusedPaneId === paneId) return prev;
      const next = { ...prev, focusedPaneId: paneId };
      layoutRef.current = next;
      return next;
    });
  }, []);

  // Sync URL permalinks + browser history (only while a dataset is loaded)
  const syncUrl = useCallback(
    (push: boolean, overrides?: Partial<StudioUrlState>) => {
      if (skipHistoryPushRef.current) return;
      const currentLayout = layoutRef.current;
      const slotIds = PRESET_PANE_IDS[currentLayout.preset];
      const currentPanes = panesByIdRef.current;

      const panesList = slotIds.map(
        (paneId, idx) =>
          currentPanes[paneId]?.pluginParam ?? DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks',
      );
      const paneSettings: Record<PaneId, SettingsValues> = {};
      const paneStates: Record<PaneId, PluginState> = {};
      const defaultSettingsByPane: Record<PaneId, SettingsValues> = {};

      for (const paneId of slotIds) {
        const rec = currentPanes[paneId];
        if (!rec) continue;
        paneSettings[paneId] = rec.settings;
        paneStates[paneId] = rec.pluginState;
        defaultSettingsByPane[paneId] = extractSchemaDefaults(rec.settingsSchema);
      }

      const next: StudioUrlState = {
        embed,
        hasExplicitSource: true,
        hasExplicitLayoutOrPlugin: true,
        locale: localeRef.current,
        source: sourceSpecRef.current,
        layout: currentLayout.preset,
        panes: panesList,
        ratios: getSplitRatios(currentLayout.root),
        plugin: panesList[0] ?? 'topola-oaks',
        rootPersonId: rootPersonIdRef.current,
        selectedPersonId: selectedPersonIdRef.current,
        paneSettings,
        paneStates,
        settings: paneSettings['pane-1'] ?? {},
        pluginState: paneStates['pane-1'] ?? null,
        registryUrl: registryUrlParam,
        ...overrides,
      };
      const nextUrl = serializeStudioUrl(next, defaultSettingsByPane, { omitSource: isStaticMode });
      if (
        window.location.search === nextUrl ||
        `?${window.location.search.replace(/^\?/, '')}` === nextUrl
      ) {
        return;
      }
      safeHistoryUpdate(push, nextUrl);
    },
    [embed, isStaticMode, registryUrlParam],
  );

  // Broadcast selection/root changes across all mounted panes
  const broadcastSelectedPerson = useCallback(
    (pid: string | null, originPaneId?: PaneId) => {
      navigationRevisionRef.current++;
      setSelectedPersonId(pid);
      selectedPersonIdRef.current = pid;
      grampsNotifySelectRef.current(pid);
      for (const active of getAllActivePaneSessions()) {
        if (active.paneId === originPaneId) {
          if (active.entry) active.entry.selectedPersonId = pid;
          continue;
        }
        if (active.entry) active.entry.selectedPersonId = pid;
        active.session.setSelectedPerson(pid);
      }
    },
    [getAllActivePaneSessions],
  );

  const broadcastRootPerson = useCallback(
    (pid: string | null, pushHistory: boolean) => {
      navigationRevisionRef.current++;
      setRootPersonId(pid);
      rootPersonIdRef.current = pid;
      setSelectedPersonId(pid);
      selectedPersonIdRef.current = pid;
      grampsNotifySelectRef.current(pid);
      if (!isStaticMode && !embed) {
        rememberDatasetRootPerson(sourceSpecRef.current, pid);
      }
      syncUrl(pushHistory, { rootPersonId: pid, selectedPersonId: pid });
      for (const active of getAllActivePaneSessions()) {
        if (active.entry) {
          active.entry.rootPersonId = pid;
          active.entry.selectedPersonId = pid;
        }
        active.session.setRootPerson(pid);
        active.session.setSelectedPerson(pid);
      }
    },
    [embed, getAllActivePaneSessions, isStaticMode, syncUrl],
  );

  const grampsBridge = useGrampsBridge({
    sourceSpec,
    capabilities: dataSource ? grampsCapabilities : undefined,
    onActivePersonFromGramps: (pid) => {
      broadcastRootPerson(pid, false);
    },
    onDatabaseChangedFromGramps: () => {
      grampsReloadRef.current();
    },
    onActionFailed: () => {
      setWorkspaceToastError(i18n.t('grampsActionFailed', { lng: localeRef.current }));
    },
  });
  grampsNotifySelectRef.current = grampsBridge.notifySelectPerson;
  grampsEditPersonRef.current = grampsBridge.editPersonInGramps;
  grampsBaseUrlRef.current = grampsBridge.canEdit ? grampsBridge.grampsBaseUrl : null;

  const grampsWindowOpener = useCallback((url: string) => {
    const base = grampsBaseUrlRef.current;
    if (base) {
      const editPid = extractGrampsEditPersonId(url, base);
      if (editPid) {
        void grampsEditPersonRef.current(editPid);
        return {};
      }
    }
    // A noopener window handle is intentionally null even after successful dispatch.
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }, []);

  const {
    pendingGateCtx,
    setPendingGateQueue,
    approvals,
    exportingByPane,
    cancelPaneExport,
    mountDevServerForPane,
    requestPluginActivationForPane,
    resolveAndRequestPluginForPane,
    mountVisiblePanes,
    handleApproveGate,
    handleCancelGate,
    handleConfirmManifestFetch,
    handleCancelManifestFetch,
    handleRevokeApproval,
    handleClearApprovals,
    handleExport,
    handleReloadPane,
  } = usePluginLifecycle({
    navigationRevisionRef,
    allowLocalHttpNet: ALLOW_LOCAL_HTTP_NET,
    embed,
    isStaticMode,
    hasExplicitLayoutOrPlugin: initialUrl.hasExplicitLayoutOrPlugin,
    singletons,
    layoutRef,
    panesByIdRef,
    dataSourceRef,
    sourceSpecRef,
    localeRef,
    effectiveThemeRef,
    rootPersonIdRef,
    selectedPersonIdRef,
    registryPluginsRef,
    allPluginsRef,
    registryLoadPromiseRef,
    settingsByPanePluginRef,
    lastPluginTargetByPaneRef,
    resolveSeqByPaneRef,
    pendingHistoryPushRef,
    paneContainersRef,
    panePoolRef,
    activePaneKeysRef,
    devSessionsRef,
    mountSeqByPaneRef,
    getActiveSessionForPane,
    getAllActivePaneSessions,
    destroyDevPane,
    evictWarmPane,
    evictUnapprovedPanes,
    setVisiblePaneWrapperForPane,
    enforceWarmPoolLimit,
    waitForPaneContainer,
    updatePaneRecord,
    focusPane,
    broadcastSelectedPerson,
    broadcastRootPerson,
    setCustomPlugins,
    setPopupToast,
    setWorkspaceToastError,
    onBackToDataLoader: () => backToDataLoaderRef.current(),
    onBootstrapRetry: () => bootstrapRetryRef.current(),
    onHostShortcut: (shortcut) => hostShortcutRef.current(shortcut),
    windowOpener: grampsWindowOpener,
  });

  // Document language/title sync
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = i18n.t('appPageTitle', { lng: locale });
  }, [locale]);

  // Auto-collapse left rail on tablet (< 1024px) unless the user has explicitly toggled it
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${RAIL_AUTO_COLLAPSE_BREAKPOINT_PX - 1}px)`);
    const onChange = () => {
      if (loadSavedRailCollapsed() !== null) return;
      setRailCollapsed(mq.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const visiblePaneIds = useMemo(() => getLeafPaneIds(layout.root), [layout.root]);
  useIframeFocusSync(visiblePaneIds.length, paneContainersRef, layoutRef, setLayout);
  hostShortcutRef.current = useWorkspaceShortcuts({
    layoutRef,
    setLayout,
    dataSourceRef,
    modalOpen: Boolean(
      dataLoaderOpen ||
      catalogModalOpen ||
      infoModalPlugin ||
      pendingGateCtx ||
      pendingRegistryConfirmUrl,
    ),
    settingsDrawerOpen,
    onCloseSettingsDrawer: () => setSettingsDrawerOpen(false),
  });

  const bootstrapApp = useCallback(async () => {
    try {
      await refreshStoredTrees();
      if (
        registryUrlParam &&
        activeCustomRegistryUrl &&
        !isSameOriginUrl(activeCustomRegistryUrl) &&
        isAllowedPluginUrl(registryUrlParam, { allowLocalHttp: ALLOW_LOCAL_HTTP_NET }) &&
        confirmedRegistryUrlRef.current !== registryUrlParam
      ) {
        setPendingRegistryConfirmUrl(activeCustomRegistryUrl);
        return;
      }
      let loadedPlugins: RegistryPluginEntry[] = [];
      try {
        const loadPromise = loadPluginRegistry(registryUrlParam, {
          allowLocalHttpNetworkAccess: ALLOW_LOCAL_HTTP_NET,
          allowRegistryOverride,
        }).then((reg) => reg.plugins);
        registryLoadPromiseRef.current = loadPromise;
        loadedPlugins = await loadPromise;
        setRegistryPlugins(loadedPlugins);
        registryPluginsRef.current = loadedPlugins;
      } catch (err) {
        const msg =
          err instanceof RegistryFetchError
            ? i18n.t('errRegistryFetchFailed', {
                lng: localeRef.current,
                status: err.status,
                url: err.url,
              })
            : err instanceof RegistryUrlProtocolError
              ? i18n.t('errUnsupportedRegistryProtocol', {
                  lng: localeRef.current,
                  protocol: err.protocol,
                })
              : err instanceof RegistryTooLargeError
                ? i18n.t('errRegistryTooLarge', {
                    lng: localeRef.current,
                    maxMb: (err.maxBytes / (1024 * 1024)).toFixed(0),
                  })
                : err instanceof Error
                  ? err.message
                  : String(err);
        updatePaneRecord(layoutRef.current.focusedPaneId, (rec) => ({
          ...rec,
          paneState: 'error',
          paneError: msg,
        }));
        return;
      }

      if (!initialUrl.hasExplicitLayoutOrPlugin && loadedPlugins.length > 0) {
        const visibleIds = getLeafPaneIds(layoutRef.current.root);
        const used: string[] = [];
        setPanesById((prev) => {
          const next = { ...prev };
          visibleIds.forEach((paneId, idx) => {
            const currentParam = next[paneId]?.pluginParam;
            const exists = currentParam && loadedPlugins.some((p) => p.id === currentParam);
            const resolved = exists
              ? currentParam
              : pickDefaultPluginForSlot(idx, loadedPlugins, used);
            used.push(resolved);
            next[paneId] = next[paneId]
              ? { ...next[paneId]!, pluginParam: resolved }
              : createPaneRecord(paneId, resolved);
          });
          panesByIdRef.current = next;
          return next;
        });
      }

      if (!autoLoadOnBoot && !dataSourceRef.current) {
        return;
      }

      if (dataSourceRef.current) {
        await mountVisiblePanes(
          dataSourceRef.current,
          rootPersonIdRef.current,
          selectedPersonIdRef.current,
          loadedPlugins,
        );
        return;
      }

      const src = await activateSourceSpec(
        initialUrl.source,
        initialUrl.rootPersonId,
        initialUrl.selectedPersonId,
        { openLoaderOnError: false },
      );
      if (src) {
        const explicit: Record<
          PaneId,
          { pluginParam: string; settings?: SettingsValues; pluginState?: PluginState }
        > = {};
        PRESET_PANE_IDS[initialUrl.layout].forEach((paneId, idx) => {
          const pluginParam = initialUrl.panes[idx] ?? DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks';
          const urlSettings = initialUrl.paneSettings[paneId] ?? {};
          const initialSettings =
            Object.keys(urlSettings).length > 0
              ? urlSettings
              : embed
                ? {}
                : loadSavedPluginSettings(pluginParam);
          explicit[paneId] = {
            pluginParam,
            settings: initialSettings,
            pluginState: initialUrl.paneStates[paneId] ?? null,
          };
        });
        await mountVisiblePanes(src.ds, src.nextRoot, src.nextSelected, loadedPlugins, explicit, {
          requireFetchConfirm: true,
          fromUrl: true,
        });
      }
    } finally {
      setInitialBooting(false);
    }
  }, [
    activateSourceSpec,
    activeCustomRegistryUrl,
    allowRegistryOverride,
    autoLoadOnBoot,
    initialUrl,
    mountVisiblePanes,
    refreshStoredTrees,
    registryUrlParam,
    updatePaneRecord,
  ]);
  bootstrapRetryRef.current = () => void bootstrapApp();

  const bootedRef = useRef(false);
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    void bootstrapApp();
  }, [bootstrapApp]);

  // Preload curated offline plugin bundles in the background after registry loads
  // (skipped in embed mode, on Data Saver / slow cellular connections, and bounded on mobile)
  useEffect(() => {
    if (embed || registryPlugins.length === 0) return;
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    if (conn?.saveData) return;
    if (conn?.effectiveType && ['slow-2g', '2g', '3g'].includes(conn.effectiveType)) return;
    const mobile = isMobileViewport();
    const curatedOffline = registryPlugins.filter(
      (p) =>
        p.curated &&
        p.networkAccess.length === 0 &&
        (!mobile || DEFAULT_SLOT_PLUGINS.includes(p.id)),
    );
    if (curatedOffline.length === 0) return;

    let cancelled = false;
    const runPreload = async () => {
      const queue = [...curatedOffline];
      const concurrency = mobile ? 1 : 2;
      const worker = async () => {
        while (!cancelled && queue.length > 0) {
          const entry = queue.shift()!;
          let resolvedUrl: string;
          try {
            resolvedUrl = new URL(entry.bundleUrl, entry.manifestBaseUrl).href;
          } catch {
            continue;
          }
          if (singletons.bundleLoader.hasCached(resolvedUrl, entry.sha256)) continue;
          try {
            await singletons.bundleLoader.loadVerifiedBundle(
              extractPluginManifest(entry),
              entry.manifestBaseUrl,
            );
          } catch {
            // ignore background preload errors; foreground mount surfaces real errors
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
    };

    const ric = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    const cic = (
      window as Window & {
        cancelIdleCallback?: (id: number) => void;
      }
    ).cancelIdleCallback;

    let timer: number | null = null;
    let idleId: number | null = null;
    timer = window.setTimeout(() => {
      if (cancelled) return;
      if (typeof ric === 'function') {
        idleId = ric(() => void runPreload(), { timeout: 1500 });
      } else {
        void runPreload();
      }
    }, 600);

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      if (idleId !== null && typeof cic === 'function') cic(idleId);
    };
  }, [embed, registryPlugins, singletons]);

  // Keep URL updated while a dataset is loaded (only when URL-relevant fields change)
  const paneUrlSignature = useMemo(() => {
    const slotIds = PRESET_PANE_IDS[layout.preset];
    return JSON.stringify(
      slotIds.map((paneId) => {
        const rec = panesById[paneId];
        return rec
          ? [
              rec.pluginParam,
              rec.settings,
              rec.pluginState,
              extractSchemaDefaults(rec.settingsSchema),
            ]
          : null;
      }),
    );
  }, [layout.preset, panesById]);

  useEffect(() => {
    if (!dataSource) return;
    const push = pendingHistoryPushRef.current;
    pendingHistoryPushRef.current = false;
    syncUrl(push);
  }, [
    dataSource,
    locale,
    rootPersonId,
    selectedPersonId,
    layout,
    paneUrlSignature,
    sourceSpec,
    syncUrl,
  ]);

  // Shared teardown for returning to empty start screen (used by both brand/delete reset and popstate)
  const resetWorkspaceForEmpty = useCallback(
    (nextPanesOverride?: Record<PaneId, PaneRecord>) => {
      cancelSourceLoad();
      pendingHistoryPushRef.current = false;
      for (const paneId of Array.from(mountSeqByPaneRef.current.keys())) {
        mountSeqByPaneRef.current.set(paneId, (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1);
      }
      for (const paneId of Array.from(resolveSeqByPaneRef.current.keys())) {
        resolveSeqByPaneRef.current.set(paneId, (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1);
      }
      clearWarmPool();
      destroyDevPane();
      activePaneKeysRef.current.clear();
      const prevDs = dataSourceRef.current;
      dataSourceRef.current = null;
      setDataSource(null);
      prevDs?.dispose();
      singletons.mediaProxy.clear();
      singletons.searchEngine.clear();
      singletons.resetQueryCache();
      if (nextPanesOverride) {
        panesByIdRef.current = nextPanesOverride;
        setPanesById(nextPanesOverride);
      } else {
        setPanesById((prev) => {
          const next: Record<PaneId, PaneRecord> = {};
          for (const [paneId, rec] of Object.entries(prev)) {
            next[paneId] = {
              ...rec,
              manifest: null,
              devModeUrl: null,
              paneState: 'idle',
              paneError: null,
              settingsSchema: null,
              supportedExports: [],
            };
          }
          panesByIdRef.current = next;
          return next;
        });
      }
      setSettingsDrawerOpen(false);
      setDataLoaderOpen(false);
      clearSourceErrors();
      setWorkspaceToastError(null);
      setPendingGateQueue([]);
    },
    [
      activePaneKeysRef,
      cancelSourceLoad,
      clearSourceErrors,
      clearWarmPool,
      destroyDevPane,
      mountSeqByPaneRef,
      setPendingGateQueue,
      singletons,
    ],
  );

  const handleBackToDataLoader = useCallback(() => {
    if (isStaticMode) return;
    ++popStateSeqRef.current;
    skipHistoryPushRef.current = false;
    resetWorkspaceForEmpty();
    const params = new URLSearchParams();
    if (localeRef.current !== 'en') params.set('locale', localeRef.current);
    if (registryUrlParam) params.set('registry', registryUrlParam);
    const qs = params.toString();
    safeHistoryUpdate(true, qs ? `?${qs}` : window.location.pathname);
  }, [isStaticMode, registryUrlParam, resetWorkspaceForEmpty]);
  backToDataLoaderRef.current = handleBackToDataLoader;

  usePopStateSync({
    navigationRevisionRef,
    cancelSourceLoad,
    pendingHistoryPushRef,
    syncUrl,
    isStaticMode,
    staticGedcomUrl,
    popStateSeqRef,
    skipHistoryPushRef,
    localeRef,
    setLocale,
    layoutRef,
    setLayout,
    dataSourceRef,
    sourceSpecRef,
    rootPersonIdRef,
    setRootPersonId,
    selectedPersonIdRef,
    setSelectedPersonId,
    panesByIdRef,
    registryPluginsRef,
    settingsByPanePluginRef,
    activePaneKeysRef,
    panePoolRef,
    mountSeqByPaneRef,
    resolveSeqByPaneRef,
    getActiveSessionForPane,
    getAllActivePaneSessions,
    clearWarmPool,
    evictWarmPane,
    evictWarmPanesForPane,
    destroyDevPane,
    resetWorkspaceForEmpty,
    activateSourceSpec,
    mountVisiblePanes,
    resolveAndRequestPluginForPane,
    updatePaneRecord,
  });

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      ++sourceSeqRef.current;
      ++popStateSeqRef.current;
      clearWarmPool();
      destroyDevPane();
      dataSourceRef.current?.dispose();
      singletons.mediaProxy.clear();
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
      if (infoToastTimerRef.current) window.clearTimeout(infoToastTimerRef.current);
    };
  }, [clearWarmPool, destroyDevPane, singletons]);

  // Handlers
  const handleToggleRail = useCallback(() => {
    setRailCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(RAIL_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleSwitchSource = useCallback(
    async (
      spec: SourceSpec,
      options?: {
        openLoaderOnError?: boolean;
        fromUpload?: boolean;
        preloadedDataSource?: DataSource;
        allowLinkedImages?: boolean;
        preserveSelection?: boolean;
        pushHistory?: boolean;
      },
    ) => {
      ++popStateSeqRef.current;
      skipHistoryPushRef.current = false;
      const preserve = Boolean(options?.preserveSelection);
      const res = await activateSourceSpec(
        spec,
        preserve ? rootPersonIdRef.current : null,
        preserve ? selectedPersonIdRef.current : null,
        {
          ...options,
          pushHistory: options?.pushHistory ?? true,
          resetPluginState: !preserve,
          deferPrevDispose: true,
        },
      );
      if (!res) return;

      const visibleIds = getLeafPaneIds(layoutRef.current.root);
      const pinnedKeys = new Set<string>();
      for (const paneId of visibleIds) {
        const k = activePaneKeysRef.current.get(paneId);
        if (k) pinnedKeys.add(k);
      }
      clearWarmPool(pinnedKeys);

      try {
        await Promise.all(
          visibleIds.map(async (paneId, idx) => {
            const liveSession = getActiveSessionForPane(paneId);
            const rec = panesByIdRef.current[paneId];
            const pluginParam =
              rec?.pluginParam ?? pickDefaultPluginForSlot(idx, allPluginsRef.current, []);
            const activeKey = activePaneKeysRef.current.get(paneId);
            const liveEntry = activeKey ? panePoolRef.current.get(activeKey) : undefined;
            const nextDatasetScope = getApprovalDatasetScope(spec);
            const isApprovedIfManaged =
              Boolean(rec?.devModeUrl) ||
              (Boolean(liveEntry) &&
                hasPluginApproval(liveEntry!.manifest, {
                  identity: liveEntry!.identity,
                  isCustom: liveEntry!.isCustom,
                  datasetScope: nextDatasetScope,
                }));

            if (
              liveSession &&
              liveSession.currentState === 'ready' &&
              (rec?.manifest || rec?.devModeUrl) &&
              isApprovedIfManaged
            ) {
              updatePaneRecord(paneId, (prev) => ({
                ...prev,
                paneState: 'booting',
                paneError: null,
              }));
              try {
                cancelPaneExport(paneId);
                await liveSession.switchDataSource(res.ds, {
                  rootPersonId: res.nextRoot,
                  selectedPersonId: res.nextSelected,
                  pluginState: null,
                  queryCache: singletons.queryCache,
                });
                if (
                  dataSourceRef.current !== res.ds ||
                  getActiveSessionForPane(paneId) !== liveSession
                ) {
                  return;
                }
                if (liveEntry) {
                  liveEntry.dataSource = res.ds;
                  liveEntry.rootPersonId = res.nextRoot;
                  liveEntry.selectedPersonId = res.nextSelected;
                  liveEntry.pluginState = null;
                }
              } catch (err) {
                if (
                  dataSourceRef.current !== res.ds ||
                  getActiveSessionForPane(paneId) !== liveSession
                ) {
                  return;
                }
                updatePaneRecord(paneId, (prev) => ({
                  ...prev,
                  paneState: 'error',
                  paneError: err instanceof Error ? err.message : String(err),
                }));
              }
            } else if (rec?.devModeUrl) {
              destroyDevPane(paneId);
              await mountDevServerForPane(
                paneId,
                rec.devModeUrl,
                res.ds,
                res.nextRoot,
                res.nextSelected,
              );
            } else {
              // Evict booting or unapproved session before mounting cleanly with the new DataSource
              if (liveEntry && activeKey) {
                evictWarmPane(activeKey);
              }
              await resolveAndRequestPluginForPane(
                paneId,
                pluginParam,
                registryPluginsRef.current,
                {
                  overrideSource: {
                    ds: res.ds,
                    rootId: res.nextRoot,
                    selId: res.nextSelected,
                  },
                  settings:
                    settingsByPanePluginRef.current[`${paneId}::${pluginParam}`] ??
                    (rec && Object.keys(rec.settings).length > 0
                      ? rec.settings
                      : embed
                        ? {}
                        : loadSavedPluginSettings(pluginParam)),
                  pluginState: null,
                  fromUrl:
                    isCustomManifestUrl(pluginParam) &&
                    !allPluginsRef.current.some((p) => p.customManifestUrl === pluginParam),
                },
              );
            }
          }),
        );
      } finally {
        if (res.prevDs && res.prevDs !== res.ds) {
          res.prevDs.dispose();
        }
      }
    },
    [
      activateSourceSpec,
      cancelPaneExport,
      activePaneKeysRef,
      clearWarmPool,
      destroyDevPane,
      evictWarmPane,
      getActiveSessionForPane,
      mountDevServerForPane,
      panePoolRef,
      resolveAndRequestPluginForPane,
      singletons,
      updatePaneRecord,
    ],
  );

  const handleUploadFile = useMemo(
    () => createUploadHandler(handleSwitchSource),
    [createUploadHandler, handleSwitchSource],
  );
  globalDropRef.current = (file: File) => {
    void handleUploadFile(file, { fromGlobalDrop: true });
  };

  const closeCatalogAndReset = useCallback(() => {
    setCatalogModalOpen(false);
    setCatalogFilter('');
    setCatalogCategory('all');
  }, []);

  const handleSelectPanePlugin = useCallback(
    (paneId: PaneId, entry: RegistryPluginEntry) => {
      resolveSeqByPaneRef.current.set(paneId, (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1);
      closeCatalogAndReset();
      focusPane(paneId);
      const param = pluginEntryKey(entry);
      const remembered =
        settingsByPanePluginRef.current[`${paneId}::${param}`] ??
        (embed ? {} : loadSavedPluginSettings(param));
      void requestPluginActivationForPane(paneId, extractPluginManifest(entry), {
        manifestBaseUrl: entry.manifestBaseUrl,
        identity: pluginApprovalIdentity(entry),
        isCustom: !entry.curated,
        registryUrl: pluginRegistrySourceUrl(entry),
        pluginParam: param,
        settings: remembered,
        pluginState: null,
        pushHistory: true,
      });
    },
    [closeCatalogAndReset, embed, focusPane, requestPluginActivationForPane],
  );

  const handleSelectRegistryPlugin = useCallback(
    (entry: RegistryPluginEntry) => {
      closeCatalogAndReset();
      if (dataSourceRef.current) {
        setDataLoaderOpen(false);
      } else {
        const title = resolveLocalizedManifestMetadata(entry, localeRef.current).title;
        setWorkspaceToastInfo(
          i18n.t('railSelectNeedsDataToast', { lng: localeRef.current, title }),
        );
        if (infoToastTimerRef.current) window.clearTimeout(infoToastTimerRef.current);
        infoToastTimerRef.current = window.setTimeout(() => setWorkspaceToastInfo(null), 4000);
      }
      const param = pluginEntryKey(entry);
      const visibleIds = getLeafPaneIds(layoutRef.current.root);
      const targetPaneId = layoutRef.current.focusedPaneId;
      const targetRec = panesByIdRef.current[targetPaneId];
      if (dataSourceRef.current) {
        if (targetRec && !targetRec.devModeUrl && targetRec.pluginParam === param) {
          return;
        }
      } else if (visibleIds.length > 1) {
        // Before a dataset is loaded, panes are not visible yet; swap with an already-assigned
        // slot so pre-selecting a starting view does not launch two duplicate panes.
        const existingPaneId = visibleIds.find((id) => {
          const rec = panesByIdRef.current[id];
          return rec && !rec.devModeUrl && rec.pluginParam === param;
        });
        if (existingPaneId && existingPaneId !== targetPaneId) {
          const targetPrevParam =
            targetRec?.pluginParam ?? DEFAULT_SLOT_PLUGINS[0] ?? 'topola-oaks';
          setPanesById((prev) => {
            const currentTarget =
              prev[targetPaneId] ?? createPaneRecord(targetPaneId, targetPrevParam);
            const currentExisting = prev[existingPaneId] ?? createPaneRecord(existingPaneId, param);
            const next: Record<PaneId, PaneRecord> = {
              ...prev,
              [targetPaneId]: { ...currentTarget, pluginParam: param },
              [existingPaneId]: { ...currentExisting, pluginParam: targetPrevParam },
            };
            panesByIdRef.current = next;
            return next;
          });
          return;
        }
      }

      const remembered =
        settingsByPanePluginRef.current[`${targetPaneId}::${param}`] ??
        (embed ? {} : loadSavedPluginSettings(param));
      void requestPluginActivationForPane(targetPaneId, extractPluginManifest(entry), {
        manifestBaseUrl: entry.manifestBaseUrl,
        identity: pluginApprovalIdentity(entry),
        isCustom: !entry.curated,
        registryUrl: pluginRegistrySourceUrl(entry),
        pluginParam: param,
        settings: remembered,
        pluginState: null,
        pushHistory: true,
      });
    },
    [closeCatalogAndReset, embed, requestPluginActivationForPane],
  );

  const handleSelectPreset = useCallback(
    (
      nextPreset: PresetLayoutId,
      options?: {
        overrideSlotPlugins?: Partial<Record<PaneId, RegistryPluginEntry>>;
        focusPaneId?: PaneId;
      },
    ) => {
      const current = layoutRef.current;
      const hasOverride = Boolean(
        options?.overrideSlotPlugins && Object.keys(options.overrideSlotPlugins).length > 0,
      );
      if (current.preset === nextPreset && !current.maximizedPaneId && !hasOverride) return;

      const prevLeafIds = getLeafPaneIds(current.root);
      const prevLeafSet = new Set(prevLeafIds);
      const rawNextLayout = switchWorkspacePreset(current, nextPreset);
      const nextLeafIds = getLeafPaneIds(rawNextLayout.root);
      const nextLayout: WorkspaceLayout =
        options?.focusPaneId && nextLeafIds.includes(options.focusPaneId)
          ? { ...rawNextLayout, focusedPaneId: options.focusPaneId }
          : rawNextLayout;
      const nextLeafSet = new Set(nextLeafIds);

      // Evict sessions and cancel in-flight mounts/resolves/gates for removed panes
      const removedPanes = new Set<PaneId>();
      for (const paneId of prevLeafIds) {
        if (!nextLeafSet.has(paneId)) {
          removedPanes.add(paneId);
          mountSeqByPaneRef.current.set(paneId, (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1);
          resolveSeqByPaneRef.current.set(
            paneId,
            (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1,
          );
          evictWarmPanesForPane(paneId);
          destroyDevPane(paneId);
        }
      }
      if (removedPanes.size > 0) {
        setPendingGateQueue((prev) => prev.filter((item) => !removedPanes.has(item.targetPaneId)));
      }

      const usedPlugins: string[] = [];
      const newlyVisibleToMount: Array<{
        paneId: PaneId;
        pluginParam: string;
        overrideEntry?: RegistryPluginEntry;
      }> = [];

      const nextPanesMap: Record<PaneId, PaneRecord> = { ...panesByIdRef.current };
      nextLeafIds.forEach((paneId, idx) => {
        const overrideEntry = options?.overrideSlotPlugins?.[paneId];
        if (overrideEntry) {
          const overrideParam = pluginEntryKey(overrideEntry);
          const remembered =
            settingsByPanePluginRef.current[`${paneId}::${overrideParam}`] ??
            (embed ? {} : loadSavedPluginSettings(overrideParam));
          usedPlugins.push(overrideParam);
          nextPanesMap[paneId] = createPaneRecord(paneId, overrideParam, remembered, null);
          newlyVisibleToMount.push({
            paneId,
            pluginParam: overrideParam,
            overrideEntry,
          });
          return;
        }
        const existing = nextPanesMap[paneId];
        const wasVisible = prevLeafSet.has(paneId);
        if (existing && (wasVisible || !usedPlugins.includes(existing.pluginParam))) {
          usedPlugins.push(existing.pluginParam);
          newlyVisibleToMount.push({ paneId, pluginParam: existing.pluginParam });
        } else {
          const picked = pickDefaultPluginForSlot(idx, allPluginsRef.current, usedPlugins);
          const remembered =
            settingsByPanePluginRef.current[`${paneId}::${picked}`] ??
            (embed ? {} : loadSavedPluginSettings(picked));
          usedPlugins.push(picked);
          nextPanesMap[paneId] = createPaneRecord(paneId, picked, remembered, null);
          newlyVisibleToMount.push({ paneId, pluginParam: picked });
        }
      });

      pendingHistoryPushRef.current = true;
      setPanesById(nextPanesMap);
      panesByIdRef.current = nextPanesMap;
      setLayout(nextLayout);
      layoutRef.current = nextLayout;

      const ds = dataSourceRef.current;
      if (ds) {
        void Promise.all(
          newlyVisibleToMount.map(({ paneId, pluginParam, overrideEntry }) => {
            if (overrideEntry) {
              resolveSeqByPaneRef.current.set(
                paneId,
                (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1,
              );
              const remembered =
                settingsByPanePluginRef.current[`${paneId}::${pluginParam}`] ??
                (embed ? {} : loadSavedPluginSettings(pluginParam));
              return requestPluginActivationForPane(
                paneId,
                extractPluginManifest(overrideEntry),
                {
                  manifestBaseUrl: overrideEntry.manifestBaseUrl,
                  identity: pluginApprovalIdentity(overrideEntry),
                  isCustom: !overrideEntry.curated,
                  registryUrl: pluginRegistrySourceUrl(overrideEntry),
                  pluginParam,
                  settings: remembered,
                  pluginState: null,
                  pushHistory: true,
                },
                {
                  ds,
                  rootId: rootPersonIdRef.current,
                  selId: selectedPersonIdRef.current,
                },
              );
            }
            const dev = devSessionsRef.current.get(paneId);
            if (dev && dev.wrapperEl.isConnected) {
              dev.wrapperEl.style.display = 'block';
              return Promise.resolve();
            }
            const activeKey = activePaneKeysRef.current.get(paneId);
            const warm = activeKey ? panePoolRef.current.get(activeKey) : undefined;
            if (
              warm &&
              warm.pluginParam === pluginParam &&
              warm.dataSource === ds &&
              warm.session.currentState === 'ready' &&
              warm.wrapperEl.isConnected
            ) {
              warm.wrapperEl.style.display = 'block';
              if (warm.locale !== localeRef.current) {
                warm.locale = localeRef.current;
                warm.session.setLocale(localeRef.current);
              }
              if (warm.theme !== effectiveThemeRef.current) {
                warm.theme = effectiveThemeRef.current;
                warm.session.setTheme(effectiveThemeRef.current);
              }
              if (warm.rootPersonId !== rootPersonIdRef.current) {
                warm.rootPersonId = rootPersonIdRef.current;
                warm.session.setRootPerson(rootPersonIdRef.current);
              }
              if (warm.selectedPersonId !== selectedPersonIdRef.current) {
                warm.selectedPersonId = selectedPersonIdRef.current;
                warm.session.setSelectedPerson(selectedPersonIdRef.current);
              }
              return Promise.resolve();
            }
            const rec = nextPanesMap[paneId];
            return resolveAndRequestPluginForPane(paneId, pluginParam, registryPluginsRef.current, {
              overrideSource: {
                ds,
                rootId: rootPersonIdRef.current,
                selId: selectedPersonIdRef.current,
              },
              settings: rec?.settings ?? {},
              pluginState: rec?.pluginState ?? null,
            });
          }),
        );
      }
    },
    [
      activePaneKeysRef,
      destroyDevPane,
      devSessionsRef,
      effectiveThemeRef,
      evictWarmPanesForPane,
      mountSeqByPaneRef,
      panePoolRef,
      requestPluginActivationForPane,
      resolveAndRequestPluginForPane,
      setPendingGateQueue,
    ],
  );

  // Close a specific pane in multi-pane mode, shifting remaining panes smoothly into slots 1..M
  const handleClosePane = useCallback(
    (closingPaneId: PaneId) => {
      const current = layoutRef.current;
      const currentLeafIds = getLeafPaneIds(current.root);
      if (currentLeafIds.length <= 1 || !currentLeafIds.includes(closingPaneId)) return;

      const remainingIds = currentLeafIds.filter((id) => id !== closingPaneId);
      const nextPreset = presetForPaneCount(remainingIds.length);
      const nextLeafIds = PRESET_PANE_IDS[nextPreset];

      const prevFocusIdx = remainingIds.indexOf(current.focusedPaneId);
      const nextFocusedPaneId = prevFocusIdx >= 0 ? nextLeafIds[prevFocusIdx]! : nextLeafIds[0]!;
      const nextLayout = createWorkspaceLayout(nextPreset, { focusedPaneId: nextFocusedPaneId });

      const nextPanesMap: Record<PaneId, PaneRecord> = { ...panesByIdRef.current };
      const slotsToRemount: Array<{
        paneId: PaneId;
        pluginParam: string;
        devModeUrl: string | null;
        settings: SettingsValues;
        pluginState: PluginState;
      }> = [];

      // The slot IDs are compacted; remembered settings belong to the surviving pane.
      const previousSettings = settingsByPanePluginRef.current;
      const movedSettings: Record<string, SettingsValues> = {};
      for (const [key, values] of Object.entries(previousSettings)) {
        const separator = key.indexOf('::');
        const owner = key.slice(0, separator);
        const index = remainingIds.indexOf(owner);
        if (index >= 0) movedSettings[nextLeafIds[index]! + key.slice(separator)] = values;
        else if (!currentLeafIds.includes(owner)) movedSettings[key] = values;
      }
      settingsByPanePluginRef.current = movedSettings;

      const invalidatedPanes = new Set<PaneId>();
      // Evict the closing pane first so its target container is clean before any slot shifts into it.
      invalidatedPanes.add(closingPaneId);
      mountSeqByPaneRef.current.set(
        closingPaneId,
        (mountSeqByPaneRef.current.get(closingPaneId) ?? 0) + 1,
      );
      resolveSeqByPaneRef.current.set(
        closingPaneId,
        (resolveSeqByPaneRef.current.get(closingPaneId) ?? 0) + 1,
      );
      evictWarmPanesForPane(closingPaneId);
      destroyDevPane(closingPaneId);

      remainingIds.forEach((oldPaneId, idx) => {
        const newPaneId = nextLeafIds[idx]!;
        const sourceRec = panesByIdRef.current[oldPaneId];
        if (!sourceRec) return;
        if (oldPaneId === newPaneId) {
          nextPanesMap[newPaneId] = sourceRec;
          return;
        }
        movedSettings[`${newPaneId}::${sourceRec.pluginParam}`] = { ...sourceRec.settings };

        // Cancel any stale in-flight mounts/resolves for both slots before transferring or remounting.
        mountSeqByPaneRef.current.set(
          newPaneId,
          (mountSeqByPaneRef.current.get(newPaneId) ?? 0) + 1,
        );
        resolveSeqByPaneRef.current.set(
          newPaneId,
          (resolveSeqByPaneRef.current.get(newPaneId) ?? 0) + 1,
        );
        mountSeqByPaneRef.current.set(
          oldPaneId,
          (mountSeqByPaneRef.current.get(oldPaneId) ?? 0) + 1,
        );
        resolveSeqByPaneRef.current.set(
          oldPaneId,
          (resolveSeqByPaneRef.current.get(oldPaneId) ?? 0) + 1,
        );
        invalidatedPanes.add(oldPaneId);
        invalidatedPanes.add(newPaneId);

        const transferred =
          !sourceRec.devModeUrl && dataSourceRef.current
            ? transferWarmPaneSlot(oldPaneId, newPaneId)
            : null;
        if (transferred) {
          // Evict any remaining inactive warm entries that still belong to `oldPaneId`.
          evictWarmPanesForPane(oldPaneId);
          destroyDevPane(oldPaneId);
          const prevTarget = lastPluginTargetByPaneRef.current.get(oldPaneId);
          if (prevTarget) {
            lastPluginTargetByPaneRef.current.set(newPaneId, prevTarget);
          }
          nextPanesMap[newPaneId] = {
            ...sourceRec,
            paneId: newPaneId,
            devModeUrl: null,
            paneState: 'ready',
            paneError: null,
            pendingManifestFetchUrl: null,
            settings: { ...sourceRec.settings },
          };
          return;
        }

        evictWarmPanesForPane(oldPaneId);
        destroyDevPane(oldPaneId);
        evictWarmPanesForPane(newPaneId);
        destroyDevPane(newPaneId);

        nextPanesMap[newPaneId] = {
          ...createPaneRecord(
            newPaneId,
            sourceRec.pluginParam,
            { ...sourceRec.settings },
            sourceRec.pluginState,
          ),
          devModeUrl: sourceRec.devModeUrl,
        };
        slotsToRemount.push({
          paneId: newPaneId,
          pluginParam: sourceRec.pluginParam,
          devModeUrl: sourceRec.devModeUrl,
          settings: { ...sourceRec.settings },
          pluginState: sourceRec.pluginState,
        });
      });

      const nextLeafSet = new Set(nextLeafIds);
      for (const paneId of currentLeafIds) {
        if (!nextLeafSet.has(paneId)) {
          invalidatedPanes.add(paneId);
          mountSeqByPaneRef.current.set(paneId, (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1);
          resolveSeqByPaneRef.current.set(
            paneId,
            (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1,
          );
          evictWarmPanesForPane(paneId);
          destroyDevPane(paneId);
        }
      }
      if (invalidatedPanes.size > 0) {
        setPendingGateQueue((prev) =>
          prev.filter((item) => !invalidatedPanes.has(item.targetPaneId)),
        );
      }

      pendingHistoryPushRef.current = true;
      setPanesById(nextPanesMap);
      panesByIdRef.current = nextPanesMap;
      setLayout(nextLayout);
      layoutRef.current = nextLayout;

      const ds = dataSourceRef.current;
      if (ds && slotsToRemount.length > 0) {
        void Promise.all(
          slotsToRemount.map(({ paneId, pluginParam, devModeUrl, settings, pluginState }) => {
            if (devModeUrl) {
              return mountDevServerForPane(
                paneId,
                devModeUrl,
                ds,
                rootPersonIdRef.current,
                selectedPersonIdRef.current,
              );
            }
            return resolveAndRequestPluginForPane(paneId, pluginParam, registryPluginsRef.current, {
              overrideSource: {
                ds,
                rootId: rootPersonIdRef.current,
                selId: selectedPersonIdRef.current,
              },
              settings,
              pluginState,
            });
          }),
        );
      }
    },
    [
      destroyDevPane,
      evictWarmPanesForPane,
      mountDevServerForPane,
      mountSeqByPaneRef,
      resolveAndRequestPluginForPane,
      setPendingGateQueue,
      transferWarmPaneSlot,
    ],
  );

  const handleResizeSplit = useCallback((splitId: string, ratio: number) => {
    setLayout((prev) => {
      const nextRoot = updateSplitRatio(prev.root, splitId, ratio);
      const next = { ...prev, root: nextRoot };
      layoutRef.current = next;
      savePresetRatios(prev.preset, getSplitRatios(nextRoot));
      return next;
    });
  }, []);

  const handleResetSplit = useCallback((splitId: string) => {
    setLayout((prev) => {
      const nextRoot = resetSplitRatio(prev.root, prev.preset, splitId);
      const next = { ...prev, root: nextRoot };
      layoutRef.current = next;
      savePresetRatios(prev.preset, getSplitRatios(nextRoot));
      return next;
    });
  }, []);

  const handleToggleMaximize = useCallback((paneId: PaneId) => {
    setLayout((prev) => {
      const nextMaximized = prev.maximizedPaneId === paneId ? null : paneId;
      const next = {
        ...prev,
        focusedPaneId: paneId,
        maximizedPaneId: nextMaximized,
      };
      layoutRef.current = next;
      return next;
    });
  }, []);

  const handleRemoveCustomPlugin = useCallback(
    (manifestUrl: string) => {
      setCustomPlugins((prev) => {
        const next = prev.filter((p) => p.customManifestUrl !== manifestUrl);
        saveCustomPlugins(next);
        return next;
      });
      setInfoModalPlugin((prev) => (prev?.customManifestUrl === manifestUrl ? null : prev));
      const fallback =
        registryPluginsRef.current.find((p) => p.id === 'topola-oaks') ??
        registryPluginsRef.current[0];
      if (!fallback) return;
      for (const paneId of getLeafPaneIds(layoutRef.current.root)) {
        if (panesByIdRef.current[paneId]?.pluginParam === manifestUrl) {
          handleSelectPanePlugin(paneId, fallback);
        }
      }
    },
    [handleSelectPanePlugin],
  );

  const handleLocaleChange = useCallback(
    (nextLocale: StudioLocale) => {
      setLocale(nextLocale);
      localeRef.current = nextLocale;
      void i18n.changeLanguage(nextLocale);
      savePreferredLocale(nextLocale);
      trackLocaleChange(nextLocale);
      for (const active of getAllActivePaneSessions()) {
        active.session.setLocale(nextLocale);
        if (active.entry) active.entry.locale = nextLocale;
      }
    },
    [getAllActivePaneSessions],
  );

  const handleAddPane = useCallback(() => {
    const preset = layoutRef.current.preset;
    if (preset === 'single') {
      handleSelectPreset('main-side');
    } else if (preset === 'main-side') {
      handleSelectPreset('main-two-right');
    }
  }, [handleSelectPreset]);

  const handleOpenPluginInSplit = useCallback(
    (entry: RegistryPluginEntry) => {
      const currentPreset = layoutRef.current.preset;
      const nextPreset: PresetLayoutId | null =
        currentPreset === 'single'
          ? 'main-side'
          : currentPreset === 'main-side'
            ? 'main-two-right'
            : null;
      if (!nextPreset) return;
      const targetPaneId: PaneId = nextPreset === 'main-side' ? 'pane-2' : 'pane-3';
      closeCatalogAndReset();
      handleSelectPreset(nextPreset, {
        overrideSlotPlugins: { [targetPaneId]: entry },
        focusPaneId: targetPaneId,
      });
    },
    [closeCatalogAndReset, handleSelectPreset],
  );

  const handleSettingsChangeForPane = useCallback(
    (paneId: PaneId, next: SettingsValues) => {
      const rec = panesByIdRef.current[paneId];
      if (rec) {
        settingsByPanePluginRef.current[`${paneId}::${rec.pluginParam}`] = next;
        if (!embed) {
          savePluginSettings(rec.pluginParam, next, rec.settingsSchema);
        }
      }
      updatePaneRecord(paneId, (prev) => ({ ...prev, settings: next }));
      const session = getActiveSessionForPane(paneId);
      session?.setSettings(next);
      const activeKey = activePaneKeysRef.current.get(paneId);
      if (activeKey) {
        const entry = panePoolRef.current.get(activeKey);
        if (entry) entry.settings = { ...next };
      }
    },
    [activePaneKeysRef, embed, getActiveSessionForPane, panePoolRef, updatePaneRecord],
  );

  const handleResetSettingsForPane = useCallback(
    (paneId: PaneId) => {
      const rec = panesByIdRef.current[paneId];
      const schema = rec?.settingsSchema ?? null;
      if (rec && !embed) {
        clearSavedPluginSettings(rec.pluginParam);
      }
      handleSettingsChangeForPane(paneId, extractSchemaDefaults(schema));
    },
    [embed, handleSettingsChangeForPane],
  );

  const handleSetRootPerson = useCallback(
    (personId: string) => {
      broadcastRootPerson(personId, true);
    },
    [broadcastRootPerson],
  );

  const handleInspectPerson = useCallback(
    (personId: string) => {
      broadcastSelectedPerson(personId);
    },
    [broadcastSelectedPerson],
  );

  const handleConnectDevMode = useCallback(
    async (localhostUrl: string) => {
      closeCatalogAndReset();
      let ds = dataSourceRef.current;
      let rId = rootPersonIdRef.current;
      let sId = selectedPersonIdRef.current;
      if (!ds) {
        const loaded = await activateSourceSpec({ kind: 'demo' }, null, null, {
          openLoaderOnError: false,
        });
        if (!loaded) return;
        ds = loaded.ds;
        rId = loaded.nextRoot;
        sId = loaded.nextSelected;
      }
      await mountDevServerForPane(layoutRef.current.focusedPaneId, localhostUrl, ds, rId, sId);
    },
    [activateSourceSpec, closeCatalogAndReset, mountDevServerForPane],
  );

  const handleDisconnectDevPane = useCallback(
    (targetId: PaneId) => {
      destroyDevPane(targetId);
      updatePaneRecord(targetId, (rec) => ({ ...rec, devModeUrl: null }));
      if (dataSourceRef.current) {
        const param = panesByIdRef.current[targetId]?.pluginParam ?? 'topola-oaks';
        void resolveAndRequestPluginForPane(targetId, param, registryPluginsRef.current);
      }
    },
    [destroyDevPane, resolveAndRequestPluginForPane, updatePaneRecord],
  );

  const handleLoadCustomManifest = useCallback(
    async (manifestUrl: string) => {
      closeCatalogAndReset();
      let overrideSource:
        { ds: DataSource; rootId: string | null; selId: string | null } | undefined;
      if (!dataSourceRef.current) {
        const loaded = await activateSourceSpec({ kind: 'demo' }, null, null, {
          openLoaderOnError: false,
        });
        if (!loaded) return;
        overrideSource = {
          ds: loaded.ds,
          rootId: loaded.nextRoot,
          selId: loaded.nextSelected,
        };
      }
      void resolveAndRequestPluginForPane(
        layoutRef.current.focusedPaneId,
        manifestUrl,
        registryPluginsRef.current,
        {
          overrideSource,
          settings: embed ? {} : loadSavedPluginSettings(manifestUrl),
          pluginState: null,
          pushHistory: true,
        },
      );
    },
    [activateSourceSpec, closeCatalogAndReset, embed, resolveAndRequestPluginForPane],
  );

  const handleShareLink = useCallback(async () => {
    const spec = sourceSpecRef.current;
    const isUnshareableLocal =
      spec.kind === 'local' ||
      (spec.kind === 'gramps' && isLoopbackUrl(spec.url)) ||
      (spec.kind === 'url' && isLoopbackUrl(spec.url));
    if (isUnshareableLocal) {
      setWorkspaceToastInfo(i18n.t('shareLocalNotice', { lng: localeRef.current }));
      if (infoToastTimerRef.current) window.clearTimeout(infoToastTimerRef.current);
      infoToastTimerRef.current = window.setTimeout(() => setWorkspaceToastInfo(null), 5000);
      return;
    }
    let url = window.location.href;
    try {
      const shareUrl = new URL(window.location.href);
      shareUrl.searchParams.delete('locale');
      url = shareUrl.toString();
    } catch {
      // Keep current href if URL parsing fails
    }
    if (isMobileViewport() && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: document.title, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareCopied(false), 2200);
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setWorkspaceToastInfo(i18n.t('shareCopied', { lng: localeRef.current }));
        if (infoToastTimerRef.current) window.clearTimeout(infoToastTimerRef.current);
        infoToastTimerRef.current = window.setTimeout(() => setWorkspaceToastInfo(null), 2200);
      }
    } catch {
      setWorkspaceToastInfo(url);
    }
  }, []);

  const handleBrandHomeClick = useCallback(() => {
    if (dataSourceRef.current) {
      setDataLoaderOpen(true);
    } else {
      handleBackToDataLoader();
    }
  }, [handleBackToDataLoader]);

  const handleConfirmRegistryLoad = useCallback(() => {
    if (!registryUrlParam) return;
    confirmedRegistryUrlRef.current = registryUrlParam;
    setPendingRegistryConfirmUrl(null);
    void bootstrapApp();
  }, [bootstrapApp, registryUrlParam]);

  const handleResetRegistry = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('registry');
      window.location.assign(url.toString());
    } catch {
      window.location.assign(window.location.pathname);
    }
  }, []);

  const handleOpenDataLoader = useCallback(() => setDataLoaderOpen(true), []);
  const handleOpenCatalog = useCallback(() => setCatalogModalOpen(true), []);
  const handleCatalogOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        setCatalogModalOpen(true);
      } else {
        closeCatalogAndReset();
      }
    },
    [closeCatalogAndReset],
  );
  const handleShowPluginInfo = useCallback((entry: RegistryPluginEntry) => {
    setInfoModalFromCatalog(false);
    setInfoModalPlugin(entry);
  }, []);
  const handleShowPluginInfoFromCatalog = useCallback((entry: RegistryPluginEntry) => {
    setCatalogModalOpen(false);
    setInfoModalFromCatalog(true);
    setInfoModalPlugin(entry);
  }, []);
  const handleCloseInfoModal = useCallback(() => {
    setInfoModalPlugin(null);
    setInfoModalFromCatalog(false);
    setCatalogFilter('');
    setCatalogCategory('all');
  }, []);
  const handleBackToCatalog = useCallback(() => {
    setInfoModalPlugin(null);
    setInfoModalFromCatalog(false);
    setCatalogModalOpen(true);
  }, []);
  const handleDismissWikiTreeProxyBanner = useCallback(
    () => setDismissedWikiTreeProxyBanner(true),
    [],
  );
  const handleSwitchSourceDirect = useCallback(
    (spec: SourceSpec) => {
      void handleSwitchSource(spec);
    },
    [handleSwitchSource],
  );
  const handleExportPane = useCallback(
    (
      id: PaneId,
      fmt: Parameters<typeof handleExport>[1],
      options?: Parameters<typeof handleExport>[2],
    ) => {
      void handleExport(id, fmt, options);
    },
    [handleExport],
  );
  const handleRefreshWatchlist = useCallback(() => {
    void loadWikiTreeWatchlist();
  }, [loadWikiTreeWatchlist]);

  // Derived multi-pane view models
  const isMultiPane = visiblePaneIds.length > 1;
  const focusedPaneId = layout.focusedPaneId;
  const focusedPane =
    panesById[focusedPaneId] ??
    createPaneRecord(focusedPaneId, DEFAULT_SLOT_PLUGINS[0] ?? 'topola-oaks');
  const focusedSlotNumber = Math.max(1, visiblePaneIds.indexOf(focusedPaneId) + 1);

  const paneTitles = useMemo(() => {
    const map: Record<PaneId, string> = {};
    for (const paneId of visiblePaneIds) {
      const rec = panesById[paneId];
      if (!rec) continue;
      if (rec.devModeUrl) {
        map[paneId] = t('devModeShort');
      } else {
        const match = allPlugins.find((p) => pluginEntryKey(p) === rec.pluginParam);
        map[paneId] = match
          ? resolveLocalizedManifestMetadata(match, locale).title
          : rec.manifest
            ? resolveLocalizedManifestMetadata(rec.manifest, locale).title
            : rec.pluginParam;
      }
    }
    return map;
  }, [allPlugins, locale, panesById, t, visiblePaneIds]);

  const activePaneSlots = useMemo(() => {
    if (!isMultiPane) return undefined;
    const slots: Record<string, number[]> = {};
    visiblePaneIds.forEach((paneId, idx) => {
      const rec = panesById[paneId];
      if (!rec || rec.devModeUrl) return;
      const key = rec.pluginParam;
      if (!slots[key]) slots[key] = [];
      slots[key]!.push(idx + 1);
    });
    return slots;
  }, [isMultiPane, panesById, visiblePaneIds]);

  const activeDevPane = useMemo(() => {
    for (let i = 0; i < visiblePaneIds.length; i++) {
      const paneId = visiblePaneIds[i]!;
      const rec = panesById[paneId];
      if (rec?.devModeUrl) return { paneId, slotNumber: i + 1, url: rec.devModeUrl };
    }
    return null;
  }, [panesById, visiblePaneIds]);

  const activeEmbedCustomPluginOrigin = useMemo(() => {
    if (!embed) return null;
    for (const paneId of visiblePaneIds) {
      const rec = panesById[paneId];
      if (!rec || rec.devModeUrl || !rec.manifest) continue;
      if (rec.paneState !== 'ready' && rec.paneState !== 'booting') continue;
      const isDirectCustom = isCustomManifestUrl(rec.pluginParam);
      const match = registryPlugins.find((p) => p.id === rec.pluginParam);
      if (!isDirectCustom && (!match || match.curated)) continue;
      try {
        return new URL(rec.manifestBaseUrl).origin;
      } catch {
        return rec.manifestBaseUrl;
      }
    }
    return null;
  }, [embed, panesById, registryPlugins, visiblePaneIds]);

  const fullStudioHref = useMemo(() => {
    if (!embed) return '';
    const slotIds = PRESET_PANE_IDS[layout.preset];
    const panesList = slotIds.map(
      (paneId, idx) => panesById[paneId]?.pluginParam ?? DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks',
    );
    const paneSettings: Record<PaneId, SettingsValues> = {};
    const paneStates: Record<PaneId, PluginState> = {};
    const defaultSettingsByPane: Record<PaneId, SettingsValues> = {};
    for (const paneId of slotIds) {
      const rec = panesById[paneId];
      if (!rec) continue;
      paneSettings[paneId] = rec.settings;
      paneStates[paneId] = rec.pluginState;
      defaultSettingsByPane[paneId] = extractSchemaDefaults(rec.settingsSchema);
    }
    const qs = serializeStudioUrl(
      {
        embed: false,
        hasExplicitSource: true,
        hasExplicitLayoutOrPlugin: true,
        locale,
        source: sourceSpec,
        layout: layout.preset,
        panes: panesList,
        ratios: getSplitRatios(layout.root),
        plugin: panesList[0] ?? 'topola-oaks',
        rootPersonId,
        selectedPersonId,
        paneSettings,
        paneStates,
        settings: paneSettings['pane-1'] ?? {},
        pluginState: paneStates['pane-1'] ?? null,
        registryUrl: registryUrlParam,
      },
      defaultSettingsByPane,
      { omitSource: isStaticMode },
    );
    return qs.startsWith('?') ? `${window.location.pathname}${qs}` : qs;
  }, [
    embed,
    isStaticMode,
    layout,
    locale,
    panesById,
    registryUrlParam,
    rootPersonId,
    selectedPersonId,
    sourceSpec,
  ]);

  const sourceInfo = dataSource?.getSourceInfo();
  const hasData = Boolean(dataSource);
  const focusedHasSettings = hasData && paneHasConfigurableSettings(focusedPane);

  // Remember the most recently focused pane with configurable settings so focusing an info-only
  // pane (like Person Info) in multi-pane mode keeps QuickSettingsBar stable with zero layout jump.
  useEffect(() => {
    if (!hasData) {
      setLastConfigurablePaneId(null);
      return;
    }
    if (focusedHasSettings) {
      setLastConfigurablePaneId(focusedPaneId);
    } else if (
      lastConfigurablePaneId &&
      (!visiblePaneIds.includes(lastConfigurablePaneId) ||
        !paneHasConfigurableSettings(panesById[lastConfigurablePaneId]))
    ) {
      setLastConfigurablePaneId(null);
    }
  }, [
    focusedHasSettings,
    focusedPaneId,
    hasData,
    lastConfigurablePaneId,
    panesById,
    visiblePaneIds,
  ]);

  const settingsTargetPaneId: PaneId = focusedHasSettings
    ? focusedPaneId
    : isMultiPane &&
        lastConfigurablePaneId &&
        visiblePaneIds.includes(lastConfigurablePaneId) &&
        paneHasConfigurableSettings(panesById[lastConfigurablePaneId])
      ? lastConfigurablePaneId
      : focusedPaneId;
  const settingsTargetPane = panesById[settingsTargetPaneId] ?? focusedPane;
  const settingsTargetSlotNumber = Math.max(1, visiblePaneIds.indexOf(settingsTargetPaneId) + 1);
  const settingsTargetHasSettings = hasData && paneHasConfigurableSettings(settingsTargetPane);
  const settingsTargetTitle = paneTitles[settingsTargetPaneId] ?? settingsTargetPane.pluginParam;
  const settingsTargetPaneBadge = useMemo(
    () =>
      isMultiPane ? { slotNumber: settingsTargetSlotNumber, title: settingsTargetTitle } : null,
    [isMultiPane, settingsTargetSlotNumber, settingsTargetTitle],
  );

  const focusedHasExports = hasData && focusedPane.supportedExports.length > 0;

  useEffect(() => {
    if (!hasData) {
      setLastExportablePaneId(null);
      return;
    }
    if (focusedHasExports) {
      setLastExportablePaneId(focusedPaneId);
    } else if (
      lastExportablePaneId &&
      (!visiblePaneIds.includes(lastExportablePaneId) ||
        (panesById[lastExportablePaneId]?.supportedExports.length ?? 0) === 0)
    ) {
      setLastExportablePaneId(null);
    }
  }, [focusedHasExports, focusedPaneId, hasData, lastExportablePaneId, panesById, visiblePaneIds]);

  const exportTargetPaneId: PaneId = useMemo(() => {
    if (focusedHasExports || !isMultiPane) return focusedPaneId;
    if (
      lastExportablePaneId &&
      visiblePaneIds.includes(lastExportablePaneId) &&
      (panesById[lastExportablePaneId]?.supportedExports.length ?? 0) > 0
    ) {
      return lastExportablePaneId;
    }
    const firstExportable = visiblePaneIds.find(
      (id) => (panesById[id]?.supportedExports.length ?? 0) > 0,
    );
    return firstExportable ?? focusedPaneId;
  }, [
    focusedHasExports,
    focusedPaneId,
    isMultiPane,
    lastExportablePaneId,
    panesById,
    visiblePaneIds,
  ]);

  const exportTargetPane = panesById[exportTargetPaneId] ?? focusedPane;
  const exportTargetSlotNumber = Math.max(1, visiblePaneIds.indexOf(exportTargetPaneId) + 1);
  const exportTargetTitle = paneTitles[exportTargetPaneId] ?? exportTargetPane.pluginParam;
  const exportTargetExportingFormat = exportingByPane[exportTargetPaneId] ?? null;
  const focusedExportingFormat = exportingByPane[focusedPaneId] ?? null;

  useEffect(() => {
    if (!settingsTargetHasSettings && settingsDrawerOpen) {
      setSettingsDrawerOpen(false);
    }
  }, [settingsTargetHasSettings, settingsDrawerOpen]);

  const anyPaneInErrorBeforeData =
    !hasData && visiblePaneIds.some((id) => panesById[id]?.paneState === 'error');
  const showDataLoader =
    !embed &&
    !isStaticMode &&
    ((!hasData && !initialBooting && !pendingGateCtx && !anyPaneInErrorBeforeData) ||
      (hasData && dataLoaderOpen));
  const showStaticSourceError =
    (isStaticMode || embed) &&
    !hasData &&
    !initialBooting &&
    !sourceLoading &&
    Boolean(sourceError);
  const hideSplitWorkspace =
    showDataLoader || showStaticSourceError || (!hasData && !anyPaneInErrorBeforeData);

  const handleEditInGramps = useCallback(() => {
    const pid = selectedPersonIdRef.current ?? rootPersonIdRef.current;
    void grampsEditPersonRef.current(pid);
  }, []);

  grampsReloadRef.current = () => {
    if (sourceSpecRef.current.kind === 'gramps') {
      void handleSwitchSource(sourceSpecRef.current, {
        preserveSelection: true,
        pushHistory: false,
        openLoaderOnError: false,
      });
    }
  };

  return {
    t,
    embed,
    isStaticMode,
    initialBooting,
    hasData,
    isMultiPane,
    singletons,
    theme,
    sourceSpec,
    sourceInfo,
    dataSource,
    rootPersonId,
    layout,
    panesById,
    visiblePaneIds,
    allPlugins,
    railCollapsed,
    focusedPaneId,
    focusedPane,
    focusedSlotNumber,
    focusedExportingFormat,
    exportTargetPaneId,
    exportTargetPane,
    exportTargetSlotNumber,
    exportTargetTitle,
    exportTargetExportingFormat,
    paneTitles,
    activePaneSlots,
    activeDevPane,
    activeCustomRegistryUrl,
    activeEmbedCustomPluginOrigin,
    pendingRegistryConfirmUrl,
    fullStudioHref,
    settingsTargetPaneId,
    settingsTargetPane,
    settingsTargetHasSettings,
    settingsTargetPaneBadge,
    settingsDrawerOpen,
    setSettingsDrawerOpen,
    catalogModalOpen,
    setCatalogModalOpen,
    catalogFilter,
    setCatalogFilter,
    catalogCategory,
    setCatalogCategory,
    handleCatalogOpenChange,
    infoModalPlugin,
    setInfoModalPlugin,
    infoModalFromCatalog,
    handleShowPluginInfoFromCatalog,
    handleCloseInfoModal,
    handleBackToCatalog,
    pendingGateCtx,
    approvals,
    exportingByPane,
    storedTrees,
    recentDatasets,
    sourceLoading,
    sourceError,
    failedSource,
    corsRetrySpec,
    wtAuthPromptForError,
    onWikiTreeAuthHost,
    wtUser,
    wtAuthChecking,
    wtWatchlist,
    wtWatchlistTotal,
    wtWatchlistLoading,
    wtWatchlistError,
    dismissedWikiTreeProxyBanner,
    workspaceToastError,
    setWorkspaceToastError,
    workspaceToastInfo,
    setWorkspaceToastInfo,
    effectiveTheme,
    popupToast,
    setPopupToast,
    shareCopied,
    draggingFile,
    resetDrag,
    showDataLoader,
    showStaticSourceError,
    hideSplitWorkspace,
    setDataLoaderOpen,
    clearSourceErrors,
    registerPaneContainer,
    focusPane,
    handleToggleRail,
    handleThemeChange,
    handleLocaleChange,
    handleBrandHomeClick,
    handleConfirmRegistryLoad,
    handleResetRegistry,
    handleBackToDataLoader,
    handleOpenDataLoader,
    handleOpenCatalog,
    handleShowPluginInfo,
    handleDismissWikiTreeProxyBanner,
    handleSwitchSource,
    handleSwitchSourceDirect,
    handleUploadFile,
    handleDropFile: (file: File) => globalDropRef.current(file),
    handleDeleteStoredTree,
    handleSelectPanePlugin,
    handleSelectRegistryPlugin,
    handleRemoveCustomPlugin,
    handleSelectPreset,
    handleClosePane,
    handleAddPane,
    handleOpenPluginInSplit,
    handleResizeSplit,
    handleResetSplit,
    handleToggleMaximize,
    handleSettingsChangeForPane,
    handleResetSettingsForPane,
    handleSetRootPerson,
    handleInspectPerson,
    handleConnectDevMode,
    handleDisconnectDevPane,
    handleLoadCustomManifest,
    handleShareLink,
    handleExportPane,
    handleReloadPane,
    handleApproveGate,
    handleCancelGate,
    handleConfirmManifestFetch,
    handleCancelManifestFetch,
    handleRevokeApproval,
    handleClearApprovals,
    handleWikiTreeLogin,
    handleWikiTreeLogout,
    handleRefreshWatchlist,
    isLocalGramps: grampsBridge.isLocalGramps,
    grampsBridgeStatus: grampsBridge.status,
    grampsSyncEnabled: grampsBridge.syncEnabled,
    selectedPersonId,
    handleToggleGrampsSync: grampsBridge.canSync ? grampsBridge.toggleSync : undefined,
    handleEditInGramps: grampsBridge.canEdit ? handleEditInGramps : undefined,
  };
}
