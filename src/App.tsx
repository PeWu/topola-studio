import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import type { PluginState, SettingsValues } from '@oaksjs/plugin/types';
import type { DataSource } from '@oaksjs/shell';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataLoaderPanel } from './components/DataLoaderPanel.js';
import { extractSchemaDefaults, QuickSettingsBar } from './components/QuickSettingsBar.js';
import { SplitLayout } from './components/SplitLayout.js';
import { EmbedModeOverlay, StudioTopBar } from './components/StudioTopBar.js';
import { VisualizationPane } from './components/VisualizationPane.js';
import { MobileVisualizationBar, VisualizationRail } from './components/VisualizationRail.js';
import {
  StaticSourceErrorOverlay,
  WorkspaceLoadingOverlay,
  WorkspaceOverlays,
} from './components/WorkspaceOverlays.js';
import { CORS_PROXY_URL, useDatasetLoader } from './hooks/useDatasetLoader.js';
import {
  buildInitialPanesMap,
  createPaneRecord,
  paneHasConfigurableSettings,
  usePanePool,
  type PaneRecord,
} from './hooks/usePanePool.js';
import { usePluginLifecycle } from './hooks/usePluginLifecycle.js';
import { useStudioSingletons } from './hooks/useStudioSingletons.js';
import {
  useGlobalFileDrop,
  useIframeFocusSync,
  useStudioTheme,
  useWorkspaceShortcuts,
} from './hooks/useStudioUtilities.js';
import { useWikiTreeAuth } from './hooks/useWikiTreeAuth.js';
import { i18n, type StudioLocale } from './i18n.js';
import { trackLocaleChange } from './lib/analytics.js';
import { hasPluginApproval } from './lib/approvals.js';
import {
  createWorkspaceLayout,
  DEFAULT_SLOT_PLUGINS,
  getLeafPaneIds,
  getSplitRatios,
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
} from './lib/layout.js';
import { sourceSpecKey } from './lib/recent-datasets.js';
import {
  extractPluginManifest,
  loadPluginRegistry,
  loadSavedCustomPlugins,
  pluginEntryKey,
  RegistryFetchError,
  RegistryUrlProtocolError,
  saveCustomPlugins,
  type RegistryPluginEntry,
} from './lib/registry.js';
import { getConfiguredStaticUrl } from './lib/static-url.js';
import {
  isCustomManifestUrl,
  parseStudioUrl,
  savePreferredLocale,
  serializeStudioUrl,
  type SourceSpec,
  type StudioUrlState,
} from './lib/url-state.js';

const PluginCatalogModal = lazy(() =>
  import('./components/PluginCatalogModal.js').then((m) => ({ default: m.PluginCatalogModal })),
);
const VisualizationInfoModal = lazy(() =>
  import('./components/VisualizationInfoModal.js').then((m) => ({
    default: m.VisualizationInfoModal,
  })),
);
const SecurityGateModal = lazy(() =>
  import('./components/SecurityGateModal.js').then((m) => ({ default: m.SecurityGateModal })),
);
const SettingsDrawer = lazy(() =>
  import('./components/SettingsDrawer.js').then((m) => ({ default: m.SettingsDrawer })),
);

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

/** Root Topola Studio application shell coordinating datasets, multi-pane OAKS plugins, settings, and URL state. */
export function App() {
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
  const [registryUrlParam] = useState<string | undefined>(initialUrl.registryUrl);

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
  const [infoModalPlugin, setInfoModalPlugin] = useState<RegistryPluginEntry | null>(null);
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
  const popStateSeqRef = useRef(0);
  const resolveSeqByPaneRef = useRef<Map<PaneId, number>>(new Map());
  const skipHistoryPushRef = useRef(false);
  const pendingHistoryPushRef = useRef(false);
  const shareTimerRef = useRef<number | null>(null);
  const infoToastTimerRef = useRef<number | null>(null);
  const registryLoadPromiseRef = useRef<Promise<RegistryPluginEntry[]> | null>(null);
  const bootstrapRetryRef = useRef<() => void>(() => {});
  const backToDataLoaderRef = useRef<() => void>(() => {});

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
  } = usePanePool(layoutRef);

  const { theme, effectiveTheme, effectiveThemeRef, handleThemeChange, handleToggleTheme } =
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
    onAuthConfirmed: () => setWtAuthPromptRef.current(false),
  });

  const {
    storedTrees,
    recentDatasets,
    sourceLoading,
    sourceError,
    corsRetrySpec,
    wtAuthPromptForError,
    setWtAuthPromptForError,
    clearSourceErrors,
    refreshStoredTrees,
    activateSourceSpec,
    createUploadHandler,
    handleDeleteStoredTree,
  } = useDatasetLoader({
    isStaticMode,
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
      safeHistoryUpdate(push && !skipHistoryPushRef.current, nextUrl);
    },
    [embed, isStaticMode, registryUrlParam],
  );

  // Broadcast selection/root changes across all mounted panes
  const broadcastSelectedPerson = useCallback(
    (pid: string | null, originPaneId?: PaneId) => {
      setSelectedPersonId(pid);
      selectedPersonIdRef.current = pid;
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
      setRootPersonId(pid);
      rootPersonIdRef.current = pid;
      setSelectedPersonId(pid);
      selectedPersonIdRef.current = pid;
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
    [getAllActivePaneSessions, syncUrl],
  );

  const {
    pendingGateCtx,
    setPendingGateQueue,
    approvals,
    exportingByPane,
    mountDevServerForPane,
    requestPluginActivationForPane,
    resolveAndRequestPluginForPane,
    mountVisiblePanes,
    handleApproveGate,
    handleCancelGate,
    handleRevokeApproval,
    handleClearApprovals,
    handleExport,
    handleReloadPane,
  } = usePluginLifecycle({
    allowLocalHttpNet: ALLOW_LOCAL_HTTP_NET,
    embed,
    isStaticMode,
    hasExplicitLayoutOrPlugin: initialUrl.hasExplicitLayoutOrPlugin,
    singletons,
    layoutRef,
    panesByIdRef,
    dataSourceRef,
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
  useWorkspaceShortcuts({
    layoutRef,
    setLayout,
    dataSourceRef,
    modalOpen: Boolean(
      settingsDrawerOpen || dataLoaderOpen || catalogModalOpen || infoModalPlugin || pendingGateCtx,
    ),
  });

  const bootstrapApp = useCallback(async () => {
    try {
      await refreshStoredTrees();
      let loadedPlugins: RegistryPluginEntry[] = [];
      try {
        const loadPromise = loadPluginRegistry(registryUrlParam, {
          allowLocalHttpNetworkAccess: ALLOW_LOCAL_HTTP_NET,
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
          explicit[paneId] = {
            pluginParam: initialUrl.panes[idx] ?? DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks',
            settings: initialUrl.paneSettings[paneId] ?? {},
            pluginState: initialUrl.paneStates[paneId] ?? null,
          };
        });
        await mountVisiblePanes(src.ds, src.nextRoot, src.nextSelected, loadedPlugins, explicit);
      }
    } finally {
      setInitialBooting(false);
    }
  }, [
    activateSourceSpec,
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
  useEffect(() => {
    if (registryPlugins.length === 0) return;
    const curatedOffline = registryPlugins.filter((p) => p.curated && p.networkAccess.length === 0);
    if (curatedOffline.length === 0) return;
    const timer = window.setTimeout(() => {
      for (const entry of curatedOffline) {
        let resolvedUrl: string;
        try {
          resolvedUrl = new URL(entry.bundleUrl, entry.manifestBaseUrl).href;
        } catch {
          continue;
        }
        if (singletons.bundleLoader.hasCached(resolvedUrl, entry.sha256)) continue;
        void singletons.bundleLoader
          .loadVerifiedBundle(extractPluginManifest(entry), entry.manifestBaseUrl)
          .catch(() => {
            // ignore background preload errors; foreground mount surfaces real errors
          });
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [registryPlugins, singletons]);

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
      sourceSeqRef.current += 1;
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
    resetWorkspaceForEmpty();
    const params = new URLSearchParams();
    if (localeRef.current !== 'en') params.set('locale', localeRef.current);
    if (registryUrlParam) params.set('registry', registryUrlParam);
    const qs = params.toString();
    safeHistoryUpdate(true, qs ? `?${qs}` : window.location.pathname);
  }, [isStaticMode, registryUrlParam, resetWorkspaceForEmpty]);
  backToDataLoaderRef.current = handleBackToDataLoader;

  // Browser Back / Forward (`popstate`) restoration
  useEffect(() => {
    const onPopState = () => {
      const popSeq = ++popStateSeqRef.current;
      skipHistoryPushRef.current = true;
      const finishPopState = () => {
        if (popStateSeqRef.current === popSeq) {
          skipHistoryPushRef.current = false;
        }
      };

      const parsed = parseStudioUrl(window.location.search, { staticUrl: staticGedcomUrl });
      const shouldBeEmpty =
        !isStaticMode &&
        !parsed.embed &&
        !parsed.hasExplicitSource &&
        !parsed.panes.some((p) => isCustomManifestUrl(p));

      setLocale(parsed.locale);
      localeRef.current = parsed.locale;
      void i18n.changeLanguage(parsed.locale);
      for (const active of getAllActivePaneSessions()) {
        active.session.setLocale(parsed.locale);
        if (active.entry) active.entry.locale = parsed.locale;
      }

      const nextLayout = createWorkspaceLayout(parsed.layout, {
        ratios: parsed.ratios,
        focusedPaneId: layoutRef.current.focusedPaneId,
      });
      setLayout(nextLayout);
      layoutRef.current = nextLayout;

      if (shouldBeEmpty) {
        resetWorkspaceForEmpty(buildInitialPanesMap(parsed));
        queueMicrotask(finishPopState);
        return;
      }

      const sourceChanged =
        !dataSourceRef.current ||
        sourceSpecKey(parsed.source) !== sourceSpecKey(sourceSpecRef.current);

      const slotIds = PRESET_PANE_IDS[parsed.layout];
      const explicitPanes: Record<
        PaneId,
        { pluginParam: string; settings?: SettingsValues; pluginState?: PluginState }
      > = {};
      slotIds.forEach((paneId, idx) => {
        explicitPanes[paneId] = {
          pluginParam: parsed.panes[idx] ?? DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks',
          settings: parsed.paneSettings[paneId] ?? {},
          pluginState: parsed.paneStates[paneId] ?? null,
        };
      });

      if (sourceChanged) {
        void (async () => {
          try {
            const res = await activateSourceSpec(
              parsed.source,
              parsed.rootPersonId,
              parsed.selectedPersonId,
              { openLoaderOnError: false },
            );
            if (!res || popSeq !== popStateSeqRef.current) return;
            clearWarmPool();
            destroyDevPane();
            activePaneKeysRef.current.clear();
            await mountVisiblePanes(
              res.ds,
              res.nextRoot,
              res.nextSelected,
              registryPluginsRef.current,
              explicitPanes,
            );
          } finally {
            finishPopState();
          }
        })();
      } else {
        void (async () => {
          try {
            const targetRoot =
              parsed.rootPersonId ??
              (await dataSourceRef.current?.getDefaultRootPersonId()) ??
              null;
            if (popSeq !== popStateSeqRef.current) return;
            const targetSelected = parsed.selectedPersonId ?? targetRoot;
            setRootPersonId(targetRoot);
            rootPersonIdRef.current = targetRoot;
            setSelectedPersonId(targetSelected);
            selectedPersonIdRef.current = targetSelected;

            const visibleSet = new Set(slotIds);
            for (const paneId of Array.from(activePaneKeysRef.current.keys())) {
              if (!visibleSet.has(paneId)) {
                mountSeqByPaneRef.current.set(
                  paneId,
                  (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1,
                );
                resolveSeqByPaneRef.current.set(
                  paneId,
                  (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1,
                );
                evictWarmPanesForPane(paneId);
                destroyDevPane(paneId);
              }
            }

            await Promise.all(
              slotIds.map((paneId) => {
                const target = explicitPanes[paneId]!;
                const prevRec = panesByIdRef.current[paneId];
                const activeKey = activePaneKeysRef.current.get(paneId);
                const liveEntry = activeKey ? panePoolRef.current.get(activeKey) : undefined;
                const liveSession = getActiveSessionForPane(paneId);
                if (
                  liveSession &&
                  liveEntry?.wrapperEl.isConnected &&
                  prevRec?.pluginParam === target.pluginParam &&
                  !prevRec.devModeUrl
                ) {
                  const nextSettings = target.settings ?? {};
                  liveSession.setSettings(nextSettings);
                  liveSession.setRootPerson(targetRoot);
                  liveSession.setSelectedPerson(targetSelected);
                  updatePaneRecord(paneId, (rec) => ({
                    ...rec,
                    settings: nextSettings,
                    pluginState: target.pluginState ?? null,
                  }));
                  return Promise.resolve();
                }
                return resolveAndRequestPluginForPane(
                  paneId,
                  target.pluginParam,
                  registryPluginsRef.current,
                  {
                    settings: target.settings ?? {},
                    pluginState: target.pluginState ?? null,
                  },
                );
              }),
            );
          } finally {
            finishPopState();
          }
        })();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [
    activateSourceSpec,
    activePaneKeysRef,
    clearWarmPool,
    destroyDevPane,
    evictWarmPanesForPane,
    getActiveSessionForPane,
    getAllActivePaneSessions,
    isStaticMode,
    mountSeqByPaneRef,
    mountVisiblePanes,
    panePoolRef,
    resetWorkspaceForEmpty,
    resolveAndRequestPluginForPane,
    staticGedcomUrl,
    updatePaneRecord,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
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
      },
    ) => {
      const res = await activateSourceSpec(spec, null, null, {
        ...options,
        pushHistory: true,
        resetPluginState: true,
        deferPrevDispose: true,
      });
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
            const isApprovedIfManaged =
              Boolean(rec?.devModeUrl) ||
              (Boolean(liveEntry) &&
                hasPluginApproval(liveEntry!.manifest, {
                  identity: liveEntry!.identity,
                  isCustom: liveEntry!.isCustom,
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
                    rec?.settings ??
                    {},
                  pluginState: null,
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
      activePaneKeysRef,
      clearWarmPool,
      evictWarmPane,
      getActiveSessionForPane,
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

  const handleSelectPanePlugin = useCallback(
    (paneId: PaneId, entry: RegistryPluginEntry) => {
      resolveSeqByPaneRef.current.set(paneId, (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1);
      setCatalogModalOpen(false);
      focusPane(paneId);
      const param = pluginEntryKey(entry);
      const remembered = settingsByPanePluginRef.current[`${paneId}::${param}`] ?? {};
      void requestPluginActivationForPane(paneId, extractPluginManifest(entry), {
        manifestBaseUrl: entry.manifestBaseUrl,
        identity: entry.customManifestUrl ?? entry.id,
        isCustom: !entry.curated,
        pluginParam: param,
        settings: remembered,
        pluginState: null,
        pushHistory: true,
      });
    },
    [focusPane, requestPluginActivationForPane],
  );

  const handleSelectRegistryPlugin = useCallback(
    (entry: RegistryPluginEntry) => {
      setCatalogModalOpen(false);
      if (dataSourceRef.current) {
        setDataLoaderOpen(false);
      }
      const param = pluginEntryKey(entry);
      const visibleIds = getLeafPaneIds(layoutRef.current.root);
      const targetPaneId = layoutRef.current.focusedPaneId;

      if (visibleIds.length > 1) {
        const existingPaneId = visibleIds.find((id) => {
          const rec = panesByIdRef.current[id];
          return rec && !rec.devModeUrl && rec.pluginParam === param;
        });
        if (existingPaneId) {
          if (dataSourceRef.current) {
            focusPane(existingPaneId);
            return;
          }
          if (existingPaneId !== targetPaneId) {
            const targetPrevParam =
              panesByIdRef.current[targetPaneId]?.pluginParam ??
              DEFAULT_SLOT_PLUGINS[0] ??
              'topola-oaks';
            setPanesById((prev) => {
              const targetRec =
                prev[targetPaneId] ?? createPaneRecord(targetPaneId, targetPrevParam);
              const existingRec = prev[existingPaneId] ?? createPaneRecord(existingPaneId, param);
              const next: Record<PaneId, PaneRecord> = {
                ...prev,
                [targetPaneId]: { ...targetRec, pluginParam: param },
                [existingPaneId]: { ...existingRec, pluginParam: targetPrevParam },
              };
              panesByIdRef.current = next;
              return next;
            });
            return;
          }
        }
      }

      const remembered = settingsByPanePluginRef.current[`${targetPaneId}::${param}`] ?? {};
      void requestPluginActivationForPane(targetPaneId, extractPluginManifest(entry), {
        manifestBaseUrl: entry.manifestBaseUrl,
        identity: entry.customManifestUrl ?? entry.id,
        isCustom: !entry.curated,
        pluginParam: param,
        settings: remembered,
        pluginState: null,
        pushHistory: true,
      });
    },
    [focusPane, requestPluginActivationForPane],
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
          const remembered = settingsByPanePluginRef.current[`${paneId}::${overrideParam}`] ?? {};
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
          usedPlugins.push(picked);
          nextPanesMap[paneId] = createPaneRecord(paneId, picked);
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
              const remembered = settingsByPanePluginRef.current[`${paneId}::${pluginParam}`] ?? {};
              return requestPluginActivationForPane(
                paneId,
                extractPluginManifest(overrideEntry),
                {
                  manifestBaseUrl: overrideEntry.manifestBaseUrl,
                  identity: overrideEntry.customManifestUrl ?? overrideEntry.id,
                  isCustom: !overrideEntry.curated,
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

      remainingIds.forEach((oldPaneId, idx) => {
        const newPaneId = nextLeafIds[idx]!;
        const sourceRec = panesByIdRef.current[oldPaneId];
        if (!sourceRec) return;
        if (oldPaneId === newPaneId) {
          nextPanesMap[newPaneId] = sourceRec;
          return;
        }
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

      const shiftedSlotSet = new Set(slotsToRemount.map((s) => s.paneId));
      const nextLeafSet = new Set(nextLeafIds);
      const invalidatedPanes = new Set<PaneId>();
      for (const paneId of currentLeafIds) {
        if (!nextLeafSet.has(paneId) || shiftedSlotSet.has(paneId)) {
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
      setCatalogModalOpen(false);
      handleSelectPreset(nextPreset, {
        overrideSlotPlugins: { [targetPaneId]: entry },
        focusPaneId: targetPaneId,
      });
    },
    [handleSelectPreset],
  );

  const handleSettingsChangeForPane = useCallback(
    (paneId: PaneId, next: SettingsValues) => {
      const rec = panesByIdRef.current[paneId];
      if (rec) {
        settingsByPanePluginRef.current[`${paneId}::${rec.pluginParam}`] = next;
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
    [activePaneKeysRef, getActiveSessionForPane, panePoolRef, updatePaneRecord],
  );

  const handleResetSettingsForPane = useCallback(
    (paneId: PaneId) => {
      const schema = panesByIdRef.current[paneId]?.settingsSchema ?? null;
      handleSettingsChangeForPane(paneId, extractSchemaDefaults(schema));
    },
    [handleSettingsChangeForPane],
  );

  const handleSetRootPerson = useCallback(
    (personId: string) => {
      broadcastRootPerson(personId, true);
    },
    [broadcastRootPerson],
  );

  const handleConnectDevMode = useCallback(
    async (localhostUrl: string) => {
      setCatalogModalOpen(false);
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
    [activateSourceSpec, mountDevServerForPane],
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

  const handleShareLink = useCallback(async () => {
    if (sourceSpecRef.current.kind === 'local') {
      setWorkspaceToastInfo(i18n.t('shareLocalNotice', { lng: localeRef.current }));
      if (infoToastTimerRef.current) window.clearTimeout(infoToastTimerRef.current);
      infoToastTimerRef.current = window.setTimeout(() => setWorkspaceToastInfo(null), 5000);
      return;
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareCopied(true);
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareCopied(false), 2200);
    } catch {
      setWorkspaceToastInfo(window.location.href);
    }
  }, []);

  const handleBrandHomeClick = useCallback(() => {
    if (dataSourceRef.current) {
      setDataLoaderOpen(true);
    } else {
      handleBackToDataLoader();
    }
  }, [handleBackToDataLoader]);

  const handleOpenDataLoader = useCallback(() => setDataLoaderOpen(true), []);
  const handleOpenCatalog = useCallback(() => setCatalogModalOpen(true), []);
  const handleShowPluginInfo = useCallback(
    (entry: RegistryPluginEntry) => setInfoModalPlugin(entry),
    [],
  );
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
    (id: PaneId, fmt: Parameters<typeof handleExport>[1]) => {
      void handleExport(id, fmt);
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

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <StudioTopBar
        embed={embed}
        isStaticMode={isStaticMode}
        hasData={hasData}
        isMultiPane={isMultiPane}
        sourceSpec={sourceSpec}
        sourceLabel={sourceInfo?.label ?? t('sourceBtn')}
        usedCorsProxy={sourceInfo?.usedCorsProxy}
        sourceLoading={sourceLoading}
        recentDatasets={recentDatasets}
        searchEngine={singletons.searchEngine}
        dataSource={dataSource}
        rootPersonId={rootPersonId}
        layoutPreset={layout.preset}
        maximized={Boolean(layout.maximizedPaneId)}
        shareCopied={shareCopied}
        focusedPaneId={focusedPaneId}
        focusedSlotNumber={focusedSlotNumber}
        focusedPaneTitle={paneTitles[focusedPaneId] ?? focusedPane.pluginParam}
        focusedPaneReady={focusedPane.paneState === 'ready'}
        focusedSupportedExports={focusedPane.supportedExports}
        focusedExportingFormat={focusedExportingFormat}
        onWikiTreeAuthHost={onWikiTreeAuthHost}
        wtUser={wtUser}
        wtAuthChecking={wtAuthChecking}
        wtWatchlist={wtWatchlist}
        wtWatchlistTotal={wtWatchlistTotal}
        wtWatchlistLoading={wtWatchlistLoading}
        wtWatchlistError={wtWatchlistError}
        theme={theme}
        effectiveTheme={effectiveTheme}
        approvals={approvals}
        activeDevPane={activeDevPane}
        showWikiTreeProxyBanner={
          !embed &&
          hasData &&
          sourceSpec.kind === 'wikitree' &&
          Boolean(sourceInfo?.usedCorsProxy) &&
          !dismissedWikiTreeProxyBanner
        }
        onDisconnectDevPane={handleDisconnectDevPane}
        onBrandHomeClick={handleBrandHomeClick}
        onSwitchSource={handleSwitchSourceDirect}
        onOpenDataLoader={handleOpenDataLoader}
        onSetRootPerson={handleSetRootPerson}
        onSelectPreset={handleSelectPreset}
        onShareLink={() => void handleShareLink()}
        onExport={handleExportPane}
        onWikiTreeLogin={handleWikiTreeLogin}
        onWikiTreeLogout={handleWikiTreeLogout}
        onRefreshWatchlist={handleRefreshWatchlist}
        onToggleTheme={handleToggleTheme}
        onLocaleChange={handleLocaleChange}
        onThemeChange={handleThemeChange}
        onOpenCatalog={handleOpenCatalog}
        onRevokeApproval={handleRevokeApproval}
        onClearApprovals={handleClearApprovals}
        onDismissWikiTreeProxyBanner={handleDismissWikiTreeProxyBanner}
      />

      {/* Mobile / Narrow Viewport 1-Click Visualization Bar (< md) */}
      {!embed && allPlugins.length > 0 && (
        <MobileVisualizationBar
          plugins={allPlugins}
          activePluginKey={focusedPane.pluginParam}
          activePaneSlots={activePaneSlots}
          focusedSlotNumber={focusedSlotNumber}
          hasData={hasData}
          devModeActive={Boolean(focusedPane.devModeUrl)}
          onSelectPlugin={handleSelectRegistryPlugin}
          onShowPluginInfo={handleShowPluginInfo}
          onOpenCatalog={handleOpenCatalog}
        />
      )}

      {/* Unified Workspace: Left Visualization Rail + Center (Quick Config Bar + SplitLayout or DataLoaderPanel) + Settings Drawer */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {!embed && (
          <VisualizationRail
            plugins={allPlugins}
            activePluginKey={focusedPane.pluginParam}
            activePaneSlots={activePaneSlots}
            focusedSlotNumber={focusedSlotNumber}
            hasData={hasData}
            canOpenInSplit={visiblePaneIds.length < 3}
            devModeActive={Boolean(focusedPane.devModeUrl)}
            collapsed={railCollapsed}
            onToggleCollapse={handleToggleRail}
            onSelectPlugin={handleSelectRegistryPlugin}
            onOpenInSplit={handleOpenPluginInSplit}
            onShowPluginInfo={handleShowPluginInfo}
            onOpenCatalog={handleOpenCatalog}
            onRemoveCustomPlugin={handleRemoveCustomPlugin}
          />
        )}

        {embed && (
          <EmbedModeOverlay
            searchEngine={singletons.searchEngine}
            dataSource={dataSource}
            rootPersonId={rootPersonId}
            focusedPaneId={focusedPaneId}
            focusedPaneReady={focusedPane.paneState === 'ready'}
            focusedSupportedExports={focusedPane.supportedExports}
            focusedExportingFormat={focusedExportingFormat}
            fullStudioHref={fullStudioHref}
            onSelectPerson={handleSetRootPerson}
            onExport={handleExportPane}
          />
        )}

        {/* Center Column: Contextual Quick-Config Bar + SplitLayout / Data Loader */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!embed && settingsTargetHasSettings && !showDataLoader && (
            <QuickSettingsBar
              schema={settingsTargetPane.settingsSchema}
              values={settingsTargetPane.settings}
              drawerOpen={settingsDrawerOpen}
              paneBadge={settingsTargetPaneBadge}
              onChange={(next) => handleSettingsChangeForPane(settingsTargetPaneId, next)}
              onResetDefaults={() => handleResetSettingsForPane(settingsTargetPaneId)}
              onToggleDrawer={() => setSettingsDrawerOpen((v) => !v)}
            />
          )}

          {/* Split Workspace (always mounted so pane container refs exist) + DataLoaderPanel when no data yet */}
          <div className="relative min-h-0 min-w-0 flex-1">
            <div
              className={
                hideSplitWorkspace ? 'pointer-events-none invisible h-full w-full' : 'h-full w-full'
              }
              aria-hidden={hideSplitWorkspace || undefined}
            >
              <SplitLayout
                layout={layout}
                paneTitles={paneTitles}
                onFocusPane={focusPane}
                onClosePane={hasData && !embed ? handleClosePane : undefined}
                onAddPane={hasData && !embed ? handleAddPane : undefined}
                onResizeSplit={handleResizeSplit}
                onResetSplit={handleResetSplit}
                renderPane={(paneId, slotNumber, { isCompactTabs }) => {
                  const rec =
                    panesById[paneId] ??
                    createPaneRecord(paneId, DEFAULT_SLOT_PLUGINS[slotNumber - 1] ?? 'topola-oaks');
                  return (
                    <VisualizationPane
                      paneId={paneId}
                      slotNumber={slotNumber}
                      showHeader={!embed && hasData && isMultiPane && !isCompactTabs}
                      canClose={!embed && hasData && isMultiPane && !layout.maximizedPaneId}
                      isFocused={paneId === focusedPaneId}
                      isMaximized={layout.maximizedPaneId === paneId}
                      pluginParam={rec.pluginParam}
                      plugins={allPlugins}
                      devModeUrl={rec.devModeUrl}
                      paneState={rec.paneState}
                      paneError={rec.paneError}
                      supportedExports={rec.supportedExports}
                      exportingFormat={exportingByPane[paneId] ?? null}
                      onRegisterContainer={registerPaneContainer}
                      onFocus={focusPane}
                      onSelectPlugin={handleSelectPanePlugin}
                      onExport={handleExportPane}
                      onToggleMaximize={handleToggleMaximize}
                      onClose={handleClosePane}
                      onReload={handleReloadPane}
                    />
                  );
                }}
              />
            </div>

            {showDataLoader && (
              <DataLoaderPanel
                recentDatasets={recentDatasets}
                storedTrees={storedTrees}
                corsProxyUrl={CORS_PROXY_URL}
                canRetryWithCorsProxy={Boolean(corsRetrySpec)}
                onRetryWithCorsProxy={() => {
                  if (corsRetrySpec) {
                    void handleSwitchSource(corsRetrySpec, { openLoaderOnError: false });
                  }
                }}
                canSignInWikiTree={wtAuthPromptForError}
                wtUser={wtUser}
                wtAuthChecking={wtAuthChecking}
                wtWatchlist={wtWatchlist}
                wtWatchlistTotal={wtWatchlistTotal}
                wtWatchlistLoading={wtWatchlistLoading}
                onWikiTreeLogin={handleWikiTreeLogin}
                loading={sourceLoading}
                error={sourceError}
                onClearError={clearSourceErrors}
                onUploadFile={(f) => handleUploadFile(f)}
                onSelectSource={(spec) =>
                  void handleSwitchSource(spec, { openLoaderOnError: false })
                }
                onDeleteStoredTree={(id) => void handleDeleteStoredTree(id, handleBackToDataLoader)}
                onCancel={
                  hasData
                    ? () => {
                        setDataLoaderOpen(false);
                        clearSourceErrors();
                      }
                    : undefined
                }
              />
            )}

            {showStaticSourceError && sourceError && (
              <StaticSourceErrorOverlay
                sourceError={sourceError}
                sourceSpec={sourceSpec}
                corsRetrySpec={corsRetrySpec}
                onRetry={(spec) => void handleSwitchSource(spec, { openLoaderOnError: false })}
              />
            )}

            {((sourceLoading && (hasData || isStaticMode || embed)) ||
              ((isStaticMode || embed) && initialBooting && !hasData)) && (
              <WorkspaceLoadingOverlay />
            )}
          </div>
        </div>

        {/* Settings / Customization Drawer */}
        {!embed && settingsTargetHasSettings && settingsDrawerOpen && (
          <Suspense fallback={null}>
            <SettingsDrawer
              open={settingsDrawerOpen}
              onClose={() => setSettingsDrawerOpen(false)}
              schema={settingsTargetPane.settingsSchema}
              values={settingsTargetPane.settings}
              isMultiPane={isMultiPane}
              paneBadge={settingsTargetPaneBadge}
              onChange={(next) => handleSettingsChangeForPane(settingsTargetPaneId, next)}
              onResetDefaults={() => handleResetSettingsForPane(settingsTargetPaneId)}
            />
          </Suspense>
        )}
      </main>

      <WorkspaceOverlays
        draggingFile={draggingFile}
        onDragLeaveBackdrop={resetDrag}
        onDropFile={(file) => globalDropRef.current(file)}
        workspaceToastError={workspaceToastError}
        onDismissToastError={() => setWorkspaceToastError(null)}
        workspaceToastInfo={workspaceToastInfo}
        onDismissToastInfo={() => setWorkspaceToastInfo(null)}
        popupToast={popupToast}
        onDismissPopupToast={() => setPopupToast(null)}
      />

      {/* Modals (lazy-loaded on demand to keep initial bundle lean) */}
      <Suspense fallback={null}>
        {catalogModalOpen && (
          <PluginCatalogModal
            open={catalogModalOpen}
            onOpenChange={setCatalogModalOpen}
            plugins={allPlugins}
            activePluginKey={focusedPane.pluginParam}
            targetSlotNumber={isMultiPane ? focusedSlotNumber : null}
            devModeUrl={focusedPane.devModeUrl}
            onSelectRegistryPlugin={
              hasData
                ? (entry) => handleSelectPanePlugin(focusedPaneId, entry)
                : handleSelectRegistryPlugin
            }
            onShowPluginInfo={handleShowPluginInfo}
            onRemoveCustomPlugin={handleRemoveCustomPlugin}
            onLoadCustomManifest={async (manifestUrl) => {
              setCatalogModalOpen(false);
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
                  settings: {},
                  pluginState: null,
                  pushHistory: true,
                },
              );
            }}
            onConnectDevMode={(url) => void handleConnectDevMode(url)}
            onDisconnectDevMode={() => {
              setCatalogModalOpen(false);
              handleDisconnectDevPane(focusedPaneId);
            }}
          />
        )}

        {infoModalPlugin && (
          <VisualizationInfoModal
            plugin={infoModalPlugin}
            open={Boolean(infoModalPlugin)}
            onOpenChange={(open) => {
              if (!open) setInfoModalPlugin(null);
            }}
            isActive={
              Boolean(infoModalPlugin) &&
              !focusedPane.devModeUrl &&
              pluginEntryKey(infoModalPlugin) === focusedPane.pluginParam
            }
            targetSlotNumber={isMultiPane ? focusedSlotNumber : null}
            onUsePlugin={
              hasData
                ? (entry) => handleSelectPanePlugin(focusedPaneId, entry)
                : handleSelectRegistryPlugin
            }
          />
        )}

        {pendingGateCtx && (
          <SecurityGateModal
            pending={pendingGateCtx.request}
            onApprove={handleApproveGate}
            onCancel={handleCancelGate}
          />
        )}
      </Suspense>
    </div>
  );
}
