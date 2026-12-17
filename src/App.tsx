import {
  GedcomDataSource,
  isOnWikiTreeHost,
  loadGedcomFromUrl,
  LocalTreeStore,
  WikiTreeDataSource,
  type StoredTreeMetadata,
} from '@oaksjs/datasource';
import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import type {
  ExportFormat,
  PluginManifest,
  PluginState,
  SettingsSchema,
  SettingsValues,
  WikiTreePerson,
} from '@oaksjs/plugin/types';
import {
  exportResultToBlob,
  MediaProxy,
  PaneSession,
  PluginBundleLoader,
  printIsolatedHtml,
  QueryCache,
  triggerBlobDownload,
  type DataSource,
  type PaneSessionState,
} from '@oaksjs/shell';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  AlertCircle,
  Check,
  Code2,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Printer,
  Share2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandIcon } from './components/BrandIcon.js';
import { DataLoaderPanel } from './components/DataLoaderPanel.js';
import { DatasetSwitcherMenu } from './components/DatasetSwitcherMenu.js';
import { LayoutPicker } from './components/LayoutPicker.js';
import { PersonSearch } from './components/PersonSearch.js';
import { PluginCatalogModal } from './components/PluginCatalogModal.js';
import { extractSchemaDefaults, QuickSettingsBar } from './components/QuickSettingsBar.js';
import { SecurityGateModal, type PendingGateRequest } from './components/SecurityGateModal.js';
import { SettingsDrawer } from './components/SettingsDrawer.js';
import { SourceModal } from './components/SourceModal.js';
import { SplitLayout } from './components/SplitLayout.js';
import { StudioSettingsMenu } from './components/StudioSettingsMenu.js';
import { VisualizationInfoModal } from './components/VisualizationInfoModal.js';
import { VisualizationPane } from './components/VisualizationPane.js';
import { MobileVisualizationBar, VisualizationRail } from './components/VisualizationRail.js';
import { createDemoDataSource } from './demo-tree.js';
import { i18n, type StudioLocale } from './i18n.js';
import {
  clearAllPluginApprovals,
  hasPluginApproval,
  loadApprovals,
  recordPluginApproval,
  revokePluginApproval,
  type PluginApprovalRecord,
} from './lib/approvals.js';
import {
  createWorkspaceLayout,
  DEFAULT_SLOT_PLUGINS,
  getLeafPaneIds,
  getPaneBadgeStyle,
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
import { buildWikiTreeStudioHref } from './lib/links.js';
import { PersonSearchEngine } from './lib/person-search.js';
import {
  loadRecentDatasets,
  recordRecentDataset,
  removeRecentDatasetByKey,
  sourceSpecKey,
  type RecentDatasetEntry,
} from './lib/recent-datasets.js';
import {
  extractPluginManifest,
  loadPluginRegistry,
  loadSavedCustomPlugins,
  pluginEntryKey,
  RegistryFetchError,
  saveCustomPlugins,
  type RegistryPluginEntry,
} from './lib/registry.js';
import { getConfiguredStaticUrl, resolveGedcomUrl } from './lib/static-url.js';
import {
  isCustomManifestUrl,
  parseStudioUrl,
  savePreferredLocale,
  serializeStudioUrl,
  type SourceSpec,
  type StudioUrlState,
} from './lib/url-state.js';
import {
  buildWikiTreeLoginUrl,
  buildWikiTreeLogoutUrl,
  buildWikiTreeReturnUrl,
  clearStoredWikiTreeAuth,
  createWikiTreeCredentialedFetch,
  initWikiTreeAuthOnBoot,
  loadStoredWikiTreeAuth,
  type WikiTreeAuthUser,
} from './lib/wikitree-auth.js';
import { getPredefinedDataset } from './predefined-datasets.js';

const DEFAULT_STUDIO_CORS_PROXY_URL = 'https://topolaproxy.bieda.it/';
const CORS_PROXY_URL =
  (import.meta.env.VITE_CORS_PROXY_URL as string | undefined) || DEFAULT_STUDIO_CORS_PROXY_URL;

const ALLOW_LOCAL_HTTP_NET =
  import.meta.env.DEV ||
  (typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'));

const RAIL_STORAGE_KEY = 'topola-studio:rail-collapsed:v1';
const RAIL_AUTO_COLLAPSE_BREAKPOINT_PX = 1024;
const MAX_WARM_PANES = 6;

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

function paneHasConfigurableSettings(rec: PaneRecord | undefined): boolean {
  return Boolean(
    rec?.settingsSchema && rec.settingsSchema.sections.some((sec) => sec.fields.length > 0),
  );
}

function formatSourceError(
  spec: SourceSpec,
  err: unknown,
  lng: StudioLocale,
  opts?: { onWikiTreeHost?: boolean; isSignedIn?: boolean },
): string {
  const code = (err as { code?: string })?.code;
  const msg = err instanceof Error ? err.message : String(err);
  if (spec.kind === 'wikitree') {
    if (code === 'PRIVATE_PROFILE') {
      if (opts?.onWikiTreeHost) {
        return i18n.t(
          opts.isSignedIn ? 'errWikiTreePrivateProfileSignedIn' : 'errWikiTreePrivateProfileSignIn',
          { lng, id: spec.wikitreeId },
        );
      }
      return i18n.t('errWikiTreePrivateProfile', { lng, id: spec.wikitreeId });
    }
    if (code === 'NOT_FOUND') {
      return i18n.t('errWikiTreeNotFound', { lng, id: spec.wikitreeId });
    }
    if (code === 'RATE_LIMITED') {
      return i18n.t('errWikiTreeRateLimited', { lng });
    }
  }
  return msg;
}

class CodedError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'CodedError';
    this.code = code;
  }
}

function shouldOfferCorsProxy(spec: SourceSpec, err: unknown): boolean {
  if (spec.kind !== 'url' || spec.useCorsProxy) {
    return false;
  }
  const code = (err as { code?: string })?.code;
  if (
    code === 'RATE_LIMITED' ||
    code === 'PRIVATE_PROFILE' ||
    code === 'NOT_FOUND' ||
    code === 'NO_INDIVIDUALS'
  ) {
    return false;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (
    /Invalid GEDCOM|Unsupported URL protocol|Invalid WikiTree ID|was not found or is private|is private and cannot be opened|was not found|HTTP \d{3}|invalid zip data|GEDCOM \(\.ged\) file not found/i.test(
      msg,
    )
  ) {
    return false;
  }
  return true;
}

interface PaneRecord {
  paneId: PaneId;
  pluginParam: string;
  manifest: PluginManifest | null;
  manifestBaseUrl: string;
  devModeUrl: string | null;
  paneState: PaneSessionState;
  paneError: string | null;
  settings: SettingsValues;
  pluginState: PluginState;
  settingsSchema: SettingsSchema | null;
  supportedExports: ExportFormat[];
}

interface WarmPaneEntry {
  key: string;
  paneId: PaneId;
  pluginParam: string;
  wrapperEl: HTMLDivElement;
  session: PaneSession;
  manifest: PluginManifest;
  manifestBaseUrl: string;
  identity: string;
  isCustom: boolean;
  dataSource: DataSource;
  settingsSchema: SettingsSchema | null;
  supportedExports: ExportFormat[];
  locale: StudioLocale;
  rootPersonId: string | null;
  selectedPersonId: string | null;
  settings: SettingsValues;
}

interface DevPaneEntry {
  paneId: PaneId;
  url: string;
  session: PaneSession;
  wrapperEl: HTMLDivElement;
}

interface PendingGateContext {
  targetPaneId: PaneId;
  request: PendingGateRequest;
  pluginParam: string;
  settings: SettingsValues;
  pluginState: PluginState;
  overrideSource?: { ds: DataSource; rootId: string | null; selId: string | null };
}

function createPaneRecord(
  paneId: PaneId,
  pluginParam: string,
  settings: SettingsValues = {},
  pluginState: PluginState = null,
): PaneRecord {
  return {
    paneId,
    pluginParam,
    manifest: null,
    manifestBaseUrl: typeof window !== 'undefined' ? window.location.href : '',
    devModeUrl: null,
    paneState: 'idle',
    paneError: null,
    settings,
    pluginState,
    settingsSchema: null,
    supportedExports: [],
  };
}

function buildInitialPanesMap(url: StudioUrlState): Record<PaneId, PaneRecord> {
  const slotIds = PRESET_PANE_IDS[url.layout];
  const map: Record<PaneId, PaneRecord> = {};
  slotIds.forEach((paneId, idx) => {
    const pluginParam = url.panes[idx] ?? DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks';
    map[paneId] = createPaneRecord(
      paneId,
      pluginParam,
      url.paneSettings[paneId] ?? {},
      url.paneStates[paneId] ?? null,
    );
  });
  return map;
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
  const [draggingFile, setDraggingFile] = useState<boolean>(false);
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
  const [storedTrees, setStoredTrees] = useState<StoredTreeMetadata[]>([]);
  const [recentDatasets, setRecentDatasets] = useState<RecentDatasetEntry[]>(() =>
    loadRecentDatasets(),
  );
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [corsRetrySpec, setCorsRetrySpec] = useState<SourceSpec | null>(null);
  const [dismissedWikiTreeProxyBanner, setDismissedWikiTreeProxyBanner] = useState(false);
  const onWikiTreeHost = useMemo(() => isOnWikiTreeHost(), []);
  const [wikiTreeUser, setWikiTreeUser] = useState<WikiTreeAuthUser | null>(() =>
    onWikiTreeHost ? loadStoredWikiTreeAuth() : null,
  );
  const wikiTreeUserRef = useRef<WikiTreeAuthUser | null>(wikiTreeUser);
  const [wikiTreeAuthChecking, setWikiTreeAuthChecking] = useState<boolean>(onWikiTreeHost);
  const [privateProfileAuthId, setPrivateProfileAuthId] = useState<string | null>(null);
  const [workspaceToastError, setWorkspaceToastError] = useState<string | null>(null);
  const [workspaceToastInfo, setWorkspaceToastInfo] = useState<string | null>(null);

  const [exportingByPane, setExportingByPane] = useState<Record<PaneId, ExportFormat | null>>({});
  const [shareCopied, setShareCopied] = useState(false);

  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [infoModalPlugin, setInfoModalPlugin] = useState<RegistryPluginEntry | null>(null);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [pendingGateQueue, setPendingGateQueue] = useState<PendingGateContext[]>([]);
  const [approvals, setApprovals] = useState<PluginApprovalRecord[]>(() => loadApprovals());
  const [popupToast, setPopupToast] = useState<{ personId: string; url: string } | null>(null);

  const pendingGateCtx = pendingGateQueue[0] ?? null;

  // Refs for synchronous access in async callbacks
  const paneContainersRef = useRef<Map<PaneId, HTMLDivElement>>(new Map());
  const panePoolRef = useRef<Map<string, WarmPaneEntry>>(new Map());
  const activePaneKeysRef = useRef<Map<PaneId, string>>(new Map());
  const devSessionsRef = useRef<Map<PaneId, DevPaneEntry>>(new Map());
  const mountSeqByPaneRef = useRef<Map<PaneId, number>>(new Map());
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
  const dragDepthRef = useRef(0);
  const skipHistoryPushRef = useRef(false);
  const pendingHistoryPushRef = useRef(false);

  const bundleLoaderRef = useRef(
    new PluginBundleLoader({ allowLocalHttpNetworkAccess: ALLOW_LOCAL_HTTP_NET }),
  );
  const queryCacheRef = useRef(new QueryCache());
  const mediaProxyRef = useRef(new MediaProxy());
  const searchEngineRef = useRef(new PersonSearchEngine());
  const treeStoreRef = useRef(new LocalTreeStore('topola-studio-trees'));
  const shareTimerRef = useRef<number | null>(null);
  const infoToastTimerRef = useRef<number | null>(null);
  const registryLoadPromiseRef = useRef<Promise<RegistryPluginEntry[]> | null>(null);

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

  const getActiveSessionForPane = useCallback((paneId: PaneId): PaneSession | null => {
    const dev = devSessionsRef.current.get(paneId);
    if (dev) return dev.session;
    const key = activePaneKeysRef.current.get(paneId);
    if (!key) return null;
    return panePoolRef.current.get(key)?.session ?? null;
  }, []);

  const getAllActivePaneSessions = useCallback((): Array<{
    paneId: PaneId;
    session: PaneSession;
    entry?: WarmPaneEntry;
  }> => {
    const visibleIds = getLeafPaneIds(layoutRef.current.root);
    const results: Array<{ paneId: PaneId; session: PaneSession; entry?: WarmPaneEntry }> = [];
    for (const paneId of visibleIds) {
      const dev = devSessionsRef.current.get(paneId);
      if (dev) {
        results.push({ paneId, session: dev.session });
        continue;
      }
      const key = activePaneKeysRef.current.get(paneId);
      if (!key) continue;
      const entry = panePoolRef.current.get(key);
      if (entry) {
        results.push({ paneId, session: entry.session, entry });
      }
    }
    return results;
  }, []);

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

  // Detect clicks inside sandboxed plugin iframes (including direct iframe-to-iframe switches)
  useEffect(() => {
    const syncFocusFromActiveIframe = () => {
      const activeEl = document.activeElement;
      if (!(activeEl instanceof HTMLIFrameElement)) return;
      for (const [paneId, container] of paneContainersRef.current.entries()) {
        if (container.contains(activeEl)) {
          setLayout((prev) => {
            if (prev.focusedPaneId === paneId) return prev;
            const next = { ...prev, focusedPaneId: paneId };
            layoutRef.current = next;
            return next;
          });
          break;
        }
      }
    };
    window.addEventListener('blur', syncFocusFromActiveIframe);
    const interval = window.setInterval(() => {
      if (getLeafPaneIds(layoutRef.current.root).length > 1) {
        syncFocusFromActiveIframe();
      }
    }, 200);
    return () => {
      window.removeEventListener('blur', syncFocusFromActiveIframe);
      window.clearInterval(interval);
    };
  }, []);

  // Workspace keyboard shortcuts: Escape restores maximized pane; Alt+1/2/3 focuses panes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        layoutRef.current.maximizedPaneId &&
        !settingsDrawerOpen &&
        !sourceModalOpen &&
        !catalogModalOpen &&
        !infoModalPlugin &&
        !pendingGateCtx
      ) {
        e.preventDefault();
        setLayout((prev) => {
          if (!prev.maximizedPaneId) return prev;
          const next = { ...prev, maximizedPaneId: null };
          layoutRef.current = next;
          return next;
        });
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && dataSourceRef.current) {
        const idx = Number(e.key) - 1;
        const leafIds = getLeafPaneIds(layoutRef.current.root);
        if (idx >= 0 && idx < leafIds.length) {
          const targetId = leafIds[idx]!;
          e.preventDefault();
          setLayout((prev) => {
            if (prev.focusedPaneId === targetId) return prev;
            const next = { ...prev, focusedPaneId: targetId };
            layoutRef.current = next;
            return next;
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [catalogModalOpen, infoModalPlugin, pendingGateCtx, settingsDrawerOpen, sourceModalOpen]);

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
      if (push && !skipHistoryPushRef.current) {
        window.history.pushState(null, '', nextUrl);
      } else {
        window.history.replaceState(null, '', nextUrl);
      }
    },
    [embed, isStaticMode, registryUrlParam],
  );

  // Refresh IndexedDB stored tree list
  const refreshStoredTrees = useCallback(async () => {
    try {
      const list = await treeStoreRef.current.listStoredTrees();
      setStoredTrees(list);
    } catch {
      setStoredTrees([]);
    }
  }, []);

  const handleWikiTreeSignIn = useCallback((pendingWikiTreeId?: string) => {
    const returnUrl = buildWikiTreeReturnUrl(
      window.location.href,
      pendingWikiTreeId ? { source: `wikitree:${pendingWikiTreeId}` } : undefined,
    );
    window.location.assign(buildWikiTreeLoginUrl(returnUrl));
  }, []);

  const handleWikiTreeSignOut = useCallback(() => {
    clearStoredWikiTreeAuth();
    setWikiTreeUser(null);
    wikiTreeUserRef.current = null;
    const returnUrl = buildWikiTreeReturnUrl(window.location.href);
    window.location.assign(buildWikiTreeLogoutUrl(returnUrl));
  }, []);

  // Load a DataSource from SourceSpec with monotonic sequence guard
  const activateSourceSpec = useCallback(
    async (
      spec: SourceSpec,
      preferredRoot?: string | null,
      preferredSelected?: string | null,
      options?: { openModalOnError?: boolean; pushHistory?: boolean; resetPluginState?: boolean },
    ) => {
      const seq = ++sourceSeqRef.current;
      setSourceLoading(true);
      setSourceError(null);
      setCorsRetrySpec(null);
      setPrivateProfileAuthId(null);
      setWorkspaceToastError(null);
      try {
        let ds: DataSource;
        let wtRootProfile: WikiTreePerson | null = null;
        if (spec.kind === 'invalid') {
          throw new Error(i18n.t('errUnknownSource', { lng: localeRef.current, source: spec.raw }));
        } else if (spec.kind === 'demo') {
          ds = createDemoDataSource();
        } else if (spec.kind === 'preset') {
          const preset = getPredefinedDataset(spec.presetId);
          if (!preset) {
            throw new Error(
              i18n.t('errUnknownPreset', { lng: localeRef.current, id: spec.presetId }),
            );
          }
          ds = preset.createDataSource();
        } else if (spec.kind === 'local') {
          const loaded = await treeStoreRef.current.loadTree(spec.treeId);
          if (!loaded) {
            throw new Error(i18n.t('errSavedTreeMissing', { lng: localeRef.current }));
          }
          ds = loaded.dataSource;
        } else if (spec.kind === 'url') {
          const loaded = await loadGedcomFromUrl({
            url: resolveGedcomUrl(spec.url),
            useCorsProxy: Boolean(spec.useCorsProxy),
            allowCorsProxyFallback: false,
            corsProxyUrl: CORS_PROXY_URL,
          });
          ds = loaded.dataSource;
        } else {
          const wt = new WikiTreeDataSource({
            rootWikiTreeId: spec.wikitreeId,
            appId: 'topola-studio',
            useCorsProxy: !onWikiTreeHost,
            allowCorsProxyFallback: false,
            corsProxyUrl: CORS_PROXY_URL,
            ...(onWikiTreeHost
              ? {
                  onWikiTreeDomain: true,
                  fetchImpl: createWikiTreeCredentialedFetch(),
                }
              : {}),
          });
          wtRootProfile = await wt.validateRoot();
          ds = wt;
        }

        if (seq !== sourceSeqRef.current) {
          ds.dispose();
          return null;
        }

        const info = ds.getSourceInfo();
        const defaultRoot = await ds.getDefaultRootPersonId();
        if (seq !== sourceSeqRef.current) {
          ds.dispose();
          return null;
        }

        if (info.personCount === 0 || (ds.isEager && defaultRoot === null)) {
          ds.dispose();
          throw new CodedError(
            i18n.t('errNoIndividuals', { lng: localeRef.current }),
            'NO_INDIVIDUALS',
          );
        }

        let validRoot = preferredRoot ?? defaultRoot;
        let validSelected = preferredSelected ?? validRoot;
        if (ds.isEager && ds.getSearchablePeople && (preferredRoot || preferredSelected)) {
          const people = await ds.getSearchablePeople();
          if (seq !== sourceSeqRef.current) {
            ds.dispose();
            return null;
          }
          const knownIds = new Set(people.map((p) => p.id));
          if (validRoot && !knownIds.has(validRoot)) {
            validRoot = defaultRoot;
          }
          if (validSelected && !knownIds.has(validSelected)) {
            validSelected = validRoot;
          }
        }

        const nextRoot = validRoot;
        const nextSelected = validSelected;

        await searchEngineRef.current.indexFromDataSource(ds);
        if (seq !== sourceSeqRef.current) {
          ds.dispose();
          return null;
        }
        if (wtRootProfile) {
          searchEngineRef.current.indexWikiTreePeople([wtRootProfile]);
        }
        ds = searchEngineRef.current.observeDataSource(ds);

        if (!isStaticMode) {
          setRecentDatasets(recordRecentDataset(spec, info.label, info.personCount));
        }

        if (options?.resetPluginState) {
          setPanesById((prev) => {
            const next: Record<PaneId, PaneRecord> = {};
            for (const [id, rec] of Object.entries(prev)) {
              next[id] = { ...rec, pluginState: null };
            }
            panesByIdRef.current = next;
            return next;
          });
        }
        if (options?.pushHistory) {
          pendingHistoryPushRef.current = true;
        }

        setDataSource((prev) => {
          prev?.dispose();
          return ds;
        });
        dataSourceRef.current = ds;
        queryCacheRef.current = new QueryCache();
        setSourceSpec(spec);
        sourceSpecRef.current = spec;
        setDismissedWikiTreeProxyBanner(false);
        setRootPersonId(nextRoot);
        rootPersonIdRef.current = nextRoot;
        setSelectedPersonId(nextSelected);
        selectedPersonIdRef.current = nextSelected;
        setSourceModalOpen(false);
        return { ds, nextRoot, nextSelected };
      } catch (err) {
        if (seq !== sourceSeqRef.current) return null;
        const msg = formatSourceError(spec, err, localeRef.current, {
          onWikiTreeHost,
          isSignedIn: Boolean(wikiTreeUserRef.current),
        });
        setSourceError(msg);
        if (
          spec.kind === 'wikitree' &&
          (err as { code?: string })?.code === 'PRIVATE_PROFILE' &&
          onWikiTreeHost &&
          !wikiTreeUserRef.current
        ) {
          setPrivateProfileAuthId(spec.wikitreeId);
        }
        if (shouldOfferCorsProxy(spec, err) && spec.kind === 'url') {
          setCorsRetrySpec({ ...spec, useCorsProxy: true });
        }
        if (
          !isStaticMode &&
          options?.openModalOnError !== false &&
          dataSourceRef.current &&
          spec.kind !== 'demo'
        ) {
          setSourceModalOpen(true);
        }
        return null;
      } finally {
        if (seq === sourceSeqRef.current) {
          setSourceLoading(false);
        }
      }
    },
    [isStaticMode, onWikiTreeHost],
  );

  // Pool management helpers (multi-pane aware)
  const destroyDevPane = useCallback((paneId?: PaneId) => {
    if (paneId) {
      const dev = devSessionsRef.current.get(paneId);
      if (!dev) return;
      dev.session.destroy();
      dev.wrapperEl.remove();
      devSessionsRef.current.delete(paneId);
      return;
    }
    for (const dev of devSessionsRef.current.values()) {
      dev.session.destroy();
      dev.wrapperEl.remove();
    }
    devSessionsRef.current.clear();
  }, []);

  const evictWarmPane = useCallback((key: string) => {
    const entry = panePoolRef.current.get(key);
    if (!entry) return;
    panePoolRef.current.delete(key);
    entry.session.destroy();
    entry.wrapperEl.remove();
    if (activePaneKeysRef.current.get(entry.paneId) === key) {
      activePaneKeysRef.current.delete(entry.paneId);
    }
  }, []);

  const evictWarmPanesForPane = useCallback(
    (paneId: PaneId) => {
      for (const [key, entry] of Array.from(panePoolRef.current.entries())) {
        if (entry.paneId === paneId) {
          evictWarmPane(key);
        }
      }
      activePaneKeysRef.current.delete(paneId);
    },
    [evictWarmPane],
  );

  const clearWarmPool = useCallback(
    (exceptKeys?: Set<string>) => {
      for (const key of Array.from(panePoolRef.current.keys())) {
        if (!exceptKeys?.has(key)) {
          evictWarmPane(key);
        }
      }
    },
    [evictWarmPane],
  );

  const evictInactiveUnapprovedPanes = useCallback(() => {
    const pinned = new Set(activePaneKeysRef.current.values());
    for (const [key, entry] of Array.from(panePoolRef.current.entries())) {
      if (pinned.has(key)) continue;
      if (
        !hasPluginApproval(entry.manifest, { identity: entry.identity, isCustom: entry.isCustom })
      ) {
        evictWarmPane(key);
      }
    }
  }, [evictWarmPane]);

  const setVisiblePaneWrapperForPane = useCallback(
    (paneId: PaneId, targetWrapper: HTMLDivElement | null) => {
      for (const entry of panePoolRef.current.values()) {
        if (entry.paneId === paneId) {
          entry.wrapperEl.style.display = entry.wrapperEl === targetWrapper ? 'block' : 'none';
        }
      }
      const dev = devSessionsRef.current.get(paneId);
      if (dev) {
        dev.wrapperEl.style.display = dev.wrapperEl === targetWrapper ? 'block' : 'none';
      }
    },
    [],
  );

  const enforceWarmPoolLimit = useCallback(() => {
    const pinned = new Set(activePaneKeysRef.current.values());
    while (panePoolRef.current.size > MAX_WARM_PANES) {
      let evicted = false;
      for (const key of panePoolRef.current.keys()) {
        if (!pinned.has(key)) {
          evictWarmPane(key);
          evicted = true;
          break;
        }
      }
      if (!evicted) break;
    }
  }, [evictWarmPane]);

  const registerPaneContainer = useCallback((paneId: PaneId, el: HTMLDivElement | null) => {
    if (!el) {
      paneContainersRef.current.delete(paneId);
      return;
    }
    paneContainersRef.current.set(paneId, el);
    // Keep any already-attached active wrapper visible without reparenting iframes
    // (moving an iframe between DOM parents reloads it and breaks its MessageChannel session).
    const dev = devSessionsRef.current.get(paneId);
    if (dev && dev.wrapperEl.parentElement === el) {
      dev.wrapperEl.style.display = 'block';
      return;
    }
    const activeKey = activePaneKeysRef.current.get(paneId);
    if (activeKey) {
      const entry = panePoolRef.current.get(activeKey);
      if (entry && entry.wrapperEl.parentElement === el) {
        entry.wrapperEl.style.display = 'block';
      }
    }
  }, []);

  const waitForPaneContainer = useCallback(
    async (paneId: PaneId): Promise<HTMLDivElement | null> => {
      for (let i = 0; i < 6; i++) {
        const el = paneContainersRef.current.get(paneId);
        if (el) return el;
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      }
      return paneContainersRef.current.get(paneId) ?? null;
    },
    [],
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

  const focusPane = useCallback((paneId: PaneId) => {
    setLayout((prev) => {
      if (prev.focusedPaneId === paneId) return prev;
      const next = { ...prev, focusedPaneId: paneId };
      layoutRef.current = next;
      return next;
    });
  }, []);

  // Mount verified manifest into a specific pane (reusing warm LRU iframe when available)
  const mountVerifiedPluginForPane = useCallback(
    async (
      paneId: PaneId,
      manifest: PluginManifest,
      manifestBaseUrl: string,
      ds: DataSource,
      rootId: string | null,
      selId: string | null,
      mountSettings: SettingsValues,
      mountPluginState: PluginState,
      meta: { pluginParam: string; identity: string; isCustom: boolean },
    ) => {
      const container = await waitForPaneContainer(paneId);
      if (!container) return;

      const paneKey = `${paneId}::${meta.pluginParam}::${manifest.sha256}`;
      destroyDevPane(paneId);

      // Evict previous entry in this pane if its approval was revoked
      const prevKey = activePaneKeysRef.current.get(paneId);
      if (prevKey && prevKey !== paneKey) {
        const prevEntry = panePoolRef.current.get(prevKey);
        if (
          prevEntry &&
          !hasPluginApproval(prevEntry.manifest, {
            identity: prevEntry.identity,
            isCustom: prevEntry.isCustom,
          })
        ) {
          evictWarmPane(prevKey);
        }
      }

      // Fast path: reuse an already-warm iframe attached to this pane's live container
      const warm = panePoolRef.current.get(paneKey);
      if (
        warm &&
        warm.dataSource === ds &&
        warm.session.currentState === 'ready' &&
        warm.wrapperEl.isConnected &&
        warm.wrapperEl.parentElement === container
      ) {
        const nextSeq = (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1;
        mountSeqByPaneRef.current.set(paneId, nextSeq);
        activePaneKeysRef.current.set(paneId, paneKey);
        // Move to MRU position in Map
        panePoolRef.current.delete(paneKey);
        panePoolRef.current.set(paneKey, warm);

        setVisiblePaneWrapperForPane(paneId, warm.wrapperEl);

        updatePaneRecord(paneId, (rec) => ({
          ...rec,
          pluginParam: meta.pluginParam,
          manifest,
          manifestBaseUrl,
          devModeUrl: null,
          paneState: 'ready',
          paneError: null,
          settingsSchema: warm.settingsSchema,
          supportedExports: warm.supportedExports,
        }));

        if (warm.locale !== localeRef.current) {
          warm.locale = localeRef.current;
          warm.session.setLocale(localeRef.current);
        }
        if (warm.rootPersonId !== rootId) {
          warm.rootPersonId = rootId;
          warm.session.setRootPerson(rootId);
        }
        if (warm.selectedPersonId !== selId) {
          warm.selectedPersonId = selId;
          warm.session.setSelectedPerson(selId);
        }
        if (JSON.stringify(warm.settings) !== JSON.stringify(mountSettings)) {
          warm.settings = { ...mountSettings };
          warm.session.setSettings(mountSettings);
        }
        return;
      }

      if (warm) {
        evictWarmPane(paneKey);
      }

      const seq = (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1;
      mountSeqByPaneRef.current.set(paneId, seq);
      activePaneKeysRef.current.set(paneId, paneKey);

      updatePaneRecord(paneId, (rec) => ({
        ...rec,
        pluginParam: meta.pluginParam,
        manifest,
        manifestBaseUrl,
        devModeUrl: null,
        paneState: 'booting',
        paneError: null,
        settingsSchema: null,
        supportedExports: [],
      }));

      let createdEntry: WarmPaneEntry | null = null;
      try {
        const verified = await bundleLoaderRef.current.loadVerifiedBundle(
          manifest,
          manifestBaseUrl,
        );
        const liveContainer = paneContainersRef.current.get(paneId);
        if (seq !== mountSeqByPaneRef.current.get(paneId) || !liveContainer) return;

        const wrapperEl = document.createElement('div');
        wrapperEl.className = 'h-full w-full';
        liveContainer.appendChild(wrapperEl);

        const isActiveEntry = () =>
          activePaneKeysRef.current.get(paneId) === paneKey &&
          panePoolRef.current.get(paneKey)?.session === session;

        const session = new PaneSession({
          paneId,
          container: wrapperEl,
          dataSource: ds,
          locale: localeRef.current,
          theme: 'light',
          rootPersonId: rootId,
          selectedPersonId: selId,
          settings: mountSettings,
          pluginState: mountPluginState,
          mediaProxy: mediaProxyRef.current,
          queryCache: queryCacheRef.current,
          allowLocalHttpNetworkAccess: ALLOW_LOCAL_HTTP_NET,
          callbacks: {
            onStateChange: (st, err) => {
              if (!isActiveEntry()) return;
              updatePaneRecord(paneId, (rec) => ({
                ...rec,
                paneState: st,
                paneError: err ?? (st === 'ready' ? null : rec.paneError),
              }));
            },
            onReady: (ready) => {
              const entry = panePoolRef.current.get(paneKey);
              if (entry && entry.session === session) {
                entry.settingsSchema = ready.settingsSchema;
                entry.supportedExports = ready.supportedExports;
              }
              if (!isActiveEntry()) return;
              updatePaneRecord(paneId, (rec) => ({
                ...rec,
                settingsSchema: ready.settingsSchema,
                supportedExports: ready.supportedExports,
              }));
            },
            onSelectPerson: (pid) => {
              if (!isActiveEntry()) return;
              focusPane(paneId);
              broadcastSelectedPerson(pid, paneId);
            },
            onRequestRootPerson: (pid) => {
              if (!isActiveEntry()) return;
              focusPane(paneId);
              broadcastRootPerson(pid, true);
            },
            onUpdatePluginState: (ps) => {
              if (!isActiveEntry()) return;
              updatePaneRecord(paneId, (rec) => ({ ...rec, pluginState: ps }));
            },
            onUpdateSettingsSchema: (sc) => {
              const entry = panePoolRef.current.get(paneKey);
              if (entry && entry.session === session) {
                entry.settingsSchema = sc;
              }
              if (!isActiveEntry()) return;
              updatePaneRecord(paneId, (rec) => ({ ...rec, settingsSchema: sc }));
            },
            onPopupBlocked: (info) => {
              if (!isActiveEntry()) return;
              setPopupToast(info);
            },
            onFatalError: (err) => {
              if (!isActiveEntry()) return;
              updatePaneRecord(paneId, (rec) => ({ ...rec, paneError: err.message }));
            },
            onSubgraphLoaded: (people) => {
              searchEngineRef.current.upsert(
                people.map((p) => ({ ...p, source: 'local' as const })),
              );
            },
          },
        });

        createdEntry = {
          key: paneKey,
          paneId,
          pluginParam: meta.pluginParam,
          wrapperEl,
          session,
          manifest,
          manifestBaseUrl,
          identity: meta.identity,
          isCustom: meta.isCustom,
          dataSource: ds,
          settingsSchema: null,
          supportedExports: [],
          locale: localeRef.current,
          rootPersonId: rootId,
          selectedPersonId: selId,
          settings: { ...mountSettings },
        };
        panePoolRef.current.set(paneKey, createdEntry);
        enforceWarmPoolLimit();
        setVisiblePaneWrapperForPane(paneId, wrapperEl);

        await session.mountBundle(verified);
        if (seq !== mountSeqByPaneRef.current.get(paneId)) {
          evictWarmPane(paneKey);
        }
      } catch (err) {
        if (createdEntry) {
          evictWarmPane(paneKey);
        }
        if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
        const msg = err instanceof Error ? err.message : String(err);
        updatePaneRecord(paneId, (rec) => ({
          ...rec,
          paneState: 'error',
          paneError: msg,
        }));
      }
    },
    [
      broadcastRootPerson,
      broadcastSelectedPerson,
      destroyDevPane,
      enforceWarmPoolLimit,
      evictWarmPane,
      focusPane,
      setVisiblePaneWrapperForPane,
      updatePaneRecord,
      waitForPaneContainer,
    ],
  );

  // Mount Dev Mode iframe into a specific pane
  const mountDevServerForPane = useCallback(
    async (
      paneId: PaneId,
      localhostUrl: string,
      ds: DataSource,
      rId: string | null,
      sId: string | null,
    ) => {
      const container = await waitForPaneContainer(paneId);
      if (!container) return;
      const seq = (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1;
      mountSeqByPaneRef.current.set(paneId, seq);

      updatePaneRecord(paneId, (rec) => ({
        ...rec,
        devModeUrl: localhostUrl,
        paneState: 'booting',
        paneError: null,
        settingsSchema: null,
        supportedExports: [],
      }));

      try {
        // Hide existing warm entries for this pane
        setVisiblePaneWrapperForPane(paneId, null);
        activePaneKeysRef.current.delete(paneId);
        destroyDevPane(paneId);

        const wrapperEl = document.createElement('div');
        wrapperEl.className = 'h-full w-full';
        container.appendChild(wrapperEl);

        const rec = panesByIdRef.current[paneId];
        const session = new PaneSession({
          paneId,
          container: wrapperEl,
          dataSource: ds,
          locale: localeRef.current,
          theme: 'light',
          rootPersonId: rId,
          selectedPersonId: sId,
          settings: rec?.settings ?? {},
          pluginState: rec?.pluginState ?? null,
          mediaProxy: mediaProxyRef.current,
          queryCache: queryCacheRef.current,
          callbacks: {
            onStateChange: (st, err) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              updatePaneRecord(paneId, (prev) => ({
                ...prev,
                paneState: st,
                paneError: err ?? (st === 'ready' ? null : prev.paneError),
              }));
            },
            onReady: (ready) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              updatePaneRecord(paneId, (prev) => ({
                ...prev,
                settingsSchema: ready.settingsSchema,
                supportedExports: ready.supportedExports,
              }));
            },
            onSelectPerson: (pid) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              focusPane(paneId);
              broadcastSelectedPerson(pid, paneId);
            },
            onRequestRootPerson: (pid) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              focusPane(paneId);
              broadcastRootPerson(pid, true);
            },
            onUpdatePluginState: (ps) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              updatePaneRecord(paneId, (prev) => ({ ...prev, pluginState: ps }));
            },
            onUpdateSettingsSchema: (sc) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              updatePaneRecord(paneId, (prev) => ({ ...prev, settingsSchema: sc }));
            },
            onPopupBlocked: (info) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              setPopupToast(info);
            },
            onFatalError: (err) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              updatePaneRecord(paneId, (prev) => ({ ...prev, paneError: err.message }));
            },
            onSubgraphLoaded: (people) => {
              searchEngineRef.current.upsert(
                people.map((p) => ({ ...p, source: 'local' as const })),
              );
            },
          },
        });
        devSessionsRef.current.set(paneId, { paneId, url: localhostUrl, session, wrapperEl });
        await session.mountDevMode({
          url: localhostUrl,
          supportedFormats: ['simple', 'hub', 'gedcom', 'wikitree'],
        });
        if (seq !== mountSeqByPaneRef.current.get(paneId)) {
          session.destroy();
          wrapperEl.remove();
        }
      } catch (err) {
        if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
        updatePaneRecord(paneId, (prev) => ({
          ...prev,
          paneState: 'error',
          paneError: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    [
      broadcastRootPerson,
      broadcastSelectedPerson,
      destroyDevPane,
      focusPane,
      setVisiblePaneWrapperForPane,
      updatePaneRecord,
      waitForPaneContainer,
    ],
  );

  const upsertCustomPlugin = useCallback((manifest: PluginManifest, manifestUrl: string) => {
    const entry: RegistryPluginEntry = {
      ...manifest,
      curated: false,
      manifestBaseUrl: manifestUrl,
      customManifestUrl: manifestUrl,
    };
    setCustomPlugins((prev) => {
      const idx = prev.findIndex((p) => p.customManifestUrl === manifestUrl);
      const next = idx >= 0 ? prev.map((p, i) => (i === idx ? entry : p)) : [...prev, entry];
      saveCustomPlugins(next);
      return next;
    });
  }, []);

  // Request loading a plugin into a pane — NEVER destroys active session until SecurityGate is approved!
  const requestPluginActivationForPane = useCallback(
    async (
      paneId: PaneId,
      manifest: PluginManifest,
      options: {
        manifestBaseUrl: string;
        identity: string;
        isCustom: boolean;
        pluginParam: string;
        settings: SettingsValues;
        pluginState: PluginState;
        pushHistory?: boolean;
      },
      overrideSource?: { ds: DataSource; rootId: string | null; selId: string | null },
    ) => {
      if (
        !hasPluginApproval(manifest, { identity: options.identity, isCustom: options.isCustom })
      ) {
        setPendingGateQueue((prev) => [
          ...prev.filter((item) => item.targetPaneId !== paneId),
          {
            targetPaneId: paneId,
            request: {
              manifest,
              manifestBaseUrl: options.manifestBaseUrl,
              identity: options.identity,
              isCustom: options.isCustom,
            },
            pluginParam: options.pluginParam,
            settings: options.settings,
            pluginState: options.pluginState,
            overrideSource,
          },
        ]);
        return;
      }

      setPendingGateQueue((prev) => prev.filter((item) => item.targetPaneId !== paneId));
      if (isCustomManifestUrl(options.pluginParam)) {
        upsertCustomPlugin(manifest, options.pluginParam);
      }

      if (options.pushHistory && dataSourceRef.current) {
        pendingHistoryPushRef.current = true;
      }

      updatePaneRecord(paneId, (rec) => ({
        ...rec,
        pluginParam: options.pluginParam,
        settings: options.settings,
        pluginState: options.pluginState,
      }));

      const ds = overrideSource?.ds ?? dataSourceRef.current;
      const rId = overrideSource ? overrideSource.rootId : rootPersonIdRef.current;
      const sId = overrideSource ? overrideSource.selId : selectedPersonIdRef.current;
      if (ds) {
        await mountVerifiedPluginForPane(
          paneId,
          manifest,
          options.manifestBaseUrl,
          ds,
          rId,
          sId,
          options.settings,
          options.pluginState,
          {
            pluginParam: options.pluginParam,
            identity: options.identity,
            isCustom: options.isCustom,
          },
        );
      }
    },
    [mountVerifiedPluginForPane, syncUrl, updatePaneRecord, upsertCustomPlugin],
  );

  // Resolve a plugin param (registry ID or custom manifest URL) for a specific pane
  const resolveAndRequestPluginForPane = useCallback(
    async (
      paneId: PaneId,
      pluginParam: string,
      pluginsList: RegistryPluginEntry[],
      options?: {
        overrideSource?: { ds: DataSource; rootId: string | null; selId: string | null };
        settings?: SettingsValues;
        pluginState?: PluginState;
        pushHistory?: boolean;
      },
    ) => {
      lastPluginTargetByPaneRef.current.set(paneId, { pluginParam, pluginsList });
      const remembered = settingsByPanePluginRef.current[`${paneId}::${pluginParam}`];
      const targetSettings = options?.settings ?? remembered ?? {};
      const targetPluginState = options?.pluginState ?? null;

      if (isCustomManifestUrl(pluginParam)) {
        try {
          const manifest = await bundleLoaderRef.current.fetchManifest(pluginParam);
          await requestPluginActivationForPane(
            paneId,
            manifest,
            {
              manifestBaseUrl: pluginParam,
              identity: pluginParam,
              isCustom: true,
              pluginParam,
              settings: targetSettings,
              pluginState: targetPluginState,
              pushHistory: options?.pushHistory,
            },
            options?.overrideSource,
          );
        } catch (err) {
          updatePaneRecord(paneId, (rec) => ({
            ...rec,
            paneState: 'error',
            paneError: err instanceof Error ? err.message : String(err),
          }));
        }
        return;
      }

      let effectivePlugins = pluginsList;
      if (effectivePlugins.length === 0 && registryLoadPromiseRef.current) {
        try {
          effectivePlugins = await registryLoadPromiseRef.current;
        } catch {
          // fall through to not-found error below
        }
      }
      lastPluginTargetByPaneRef.current.set(paneId, { pluginParam, pluginsList: effectivePlugins });

      const found = pluginParam
        ? effectivePlugins.find((p) => p.id === pluginParam)
        : effectivePlugins[0];
      if (!found) {
        updatePaneRecord(paneId, (rec) => ({
          ...rec,
          paneState: 'error',
          paneError: i18n.t('errPluginNotFound', { lng: localeRef.current, id: pluginParam }),
        }));
        return;
      }

      await requestPluginActivationForPane(
        paneId,
        extractPluginManifest(found),
        {
          manifestBaseUrl: found.manifestBaseUrl,
          identity: found.id,
          isCustom: !found.curated,
          pluginParam: found.id,
          settings: targetSettings,
          pluginState: targetPluginState,
          pushHistory: options?.pushHistory,
        },
        options?.overrideSource,
      );
    },
    [requestPluginActivationForPane, updatePaneRecord],
  );

  // Mount all visible panes for the active layout in parallel
  const mountVisiblePanes = useCallback(
    async (
      ds: DataSource,
      rootId: string | null,
      selId: string | null,
      pluginsList: RegistryPluginEntry[],
      explicitPanes?: Record<
        PaneId,
        { pluginParam: string; settings?: SettingsValues; pluginState?: PluginState }
      >,
    ) => {
      const visibleIds = getLeafPaneIds(layoutRef.current.root);
      const used: string[] = [];
      await Promise.all(
        visibleIds.map((paneId, idx) => {
          const explicit = explicitPanes?.[paneId];
          const existing = panesByIdRef.current[paneId];
          let pluginParam = explicit?.pluginParam ?? existing?.pluginParam;
          if (!pluginParam) {
            pluginParam = pickDefaultPluginForSlot(idx, pluginsList, used);
          } else if (
            !isCustomManifestUrl(pluginParam) &&
            pluginsList.length > 0 &&
            !pluginsList.some((p) => p.id === pluginParam) &&
            !initialUrl.hasExplicitLayoutOrPlugin
          ) {
            // Graceful fallback if default slot plugin (e.g. person-info-oaks) isn't in a custom registry
            pluginParam = pickDefaultPluginForSlot(idx, pluginsList, used);
          }
          used.push(pluginParam);
          return resolveAndRequestPluginForPane(paneId, pluginParam, pluginsList, {
            overrideSource: { ds, rootId, selId },
            settings: explicit?.settings ?? existing?.settings,
            pluginState: explicit?.pluginState ?? existing?.pluginState ?? null,
          });
        }),
      );
    },
    [initialUrl.hasExplicitLayoutOrPlugin, resolveAndRequestPluginForPane],
  );

  const bootstrapApp = useCallback(async () => {
    try {
      const wtAuthPromise = onWikiTreeHost
        ? initWikiTreeAuthOnBoot()
        : Promise.resolve({ user: null, loginError: false });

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

      // Complete WikiTree authcode exchange / checkLogin before any initial WikiTree source load
      const wtAuth = await wtAuthPromise;
      setWikiTreeUser(wtAuth.user);
      wikiTreeUserRef.current = wtAuth.user;
      setWikiTreeAuthChecking(false);
      if (wtAuth.loginError) {
        setWorkspaceToastError(i18n.t('errWikiTreeLoginFailed', { lng: localeRef.current }));
      }

      // Normalize initial slot defaults if the registry doesn't include one of the default plugins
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
        { openModalOnError: false },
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
    onWikiTreeHost,
    refreshStoredTrees,
    registryUrlParam,
    updatePaneRecord,
  ]);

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
        const resolvedUrl = new URL(entry.bundleUrl, entry.manifestBaseUrl).href;
        if (bundleLoaderRef.current.hasCached(resolvedUrl, entry.sha256)) continue;
        void bundleLoaderRef.current
          .loadVerifiedBundle(extractPluginManifest(entry), entry.manifestBaseUrl)
          .catch(() => {
            // ignore background preload errors; foreground mount surfaces real errors
          });
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [registryPlugins]);

  // Keep URL updated while a dataset is loaded
  useEffect(() => {
    if (!dataSource) return;
    const push = pendingHistoryPushRef.current;
    pendingHistoryPushRef.current = false;
    syncUrl(push);
  }, [dataSource, locale, rootPersonId, selectedPersonId, layout, panesById, sourceSpec, syncUrl]);

  // Browser Back / Forward (`popstate`) restoration
  useEffect(() => {
    const onPopState = () => {
      skipHistoryPushRef.current = true;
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
        clearWarmPool();
        destroyDevPane();
        activePaneKeysRef.current.clear();
        setDataSource((prev) => {
          prev?.dispose();
          return null;
        });
        dataSourceRef.current = null;
        setPanesById(buildInitialPanesMap(parsed));
        setSettingsDrawerOpen(false);
        setTimeout(() => {
          skipHistoryPushRef.current = false;
        }, 0);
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
          const res = await activateSourceSpec(
            parsed.source,
            parsed.rootPersonId,
            parsed.selectedPersonId,
            { openModalOnError: false },
          );
          if (!res) return;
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
        })();
      } else {
        void (async () => {
          const targetRoot =
            parsed.rootPersonId ?? (await dataSourceRef.current?.getDefaultRootPersonId()) ?? null;
          const targetSelected = parsed.selectedPersonId ?? targetRoot;
          setRootPersonId(targetRoot);
          rootPersonIdRef.current = targetRoot;
          setSelectedPersonId(targetSelected);
          selectedPersonIdRef.current = targetSelected;

          // Evict sessions for panes no longer mounted so expanding back later boots cleanly
          const visibleSet = new Set(slotIds);
          for (const paneId of Array.from(activePaneKeysRef.current.keys())) {
            if (!visibleSet.has(paneId)) {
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
        })();
      }

      setTimeout(() => {
        skipHistoryPushRef.current = false;
      }, 0);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [
    activateSourceSpec,
    clearWarmPool,
    destroyDevPane,
    evictWarmPanesForPane,
    getActiveSessionForPane,
    getAllActivePaneSessions,
    isStaticMode,
    mountVisiblePanes,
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
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
      if (infoToastTimerRef.current) window.clearTimeout(infoToastTimerRef.current);
    };
  }, [clearWarmPool, destroyDevPane]);

  // Handlers
  const handleToggleRail = () => {
    setRailCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(RAIL_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleBackToDataLoader = () => {
    if (isStaticMode) return;
    for (const paneId of Array.from(mountSeqByPaneRef.current.keys())) {
      mountSeqByPaneRef.current.set(paneId, (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1);
    }
    clearWarmPool();
    destroyDevPane();
    activePaneKeysRef.current.clear();
    setDataSource((prev) => {
      prev?.dispose();
      return null;
    });
    dataSourceRef.current = null;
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
    setSettingsDrawerOpen(false);
    setSourceError(null);
    setCorsRetrySpec(null);
    setWorkspaceToastError(null);
    setPendingGateQueue([]);

    const params = new URLSearchParams();
    if (locale !== 'en') params.set('locale', locale);
    if (registryUrlParam) params.set('registry', registryUrlParam);
    const qs = params.toString();
    window.history.pushState(null, '', qs ? `?${qs}` : window.location.pathname);
  };

  const handleSwitchSource = useCallback(
    async (spec: SourceSpec, options?: { openModalOnError?: boolean }) => {
      const res = await activateSourceSpec(spec, null, null, {
        ...options,
        pushHistory: true,
        resetPluginState: true,
      });
      if (!res) return;

      const visibleIds = getLeafPaneIds(layoutRef.current.root);
      const pinnedKeys = new Set<string>();
      for (const paneId of visibleIds) {
        const k = activePaneKeysRef.current.get(paneId);
        if (k) pinnedKeys.add(k);
      }
      clearWarmPool(pinnedKeys);

      await Promise.all(
        visibleIds.map(async (paneId, idx) => {
          const liveSession = getActiveSessionForPane(paneId);
          const rec = panesByIdRef.current[paneId];
          const pluginParam =
            rec?.pluginParam ?? pickDefaultPluginForSlot(idx, allPluginsRef.current, []);

          if (liveSession && (rec?.manifest || rec?.devModeUrl)) {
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
                queryCache: queryCacheRef.current,
              });
              const activeKey = activePaneKeysRef.current.get(paneId);
              if (activeKey) {
                const entry = panePoolRef.current.get(activeKey);
                if (entry) {
                  entry.dataSource = res.ds;
                  entry.rootPersonId = res.nextRoot;
                  entry.selectedPersonId = res.nextSelected;
                }
              }
            } catch (err) {
              updatePaneRecord(paneId, (prev) => ({
                ...prev,
                paneState: 'error',
                paneError: err instanceof Error ? err.message : String(err),
              }));
            }
          } else {
            await resolveAndRequestPluginForPane(paneId, pluginParam, registryPluginsRef.current, {
              overrideSource: {
                ds: res.ds,
                rootId: res.nextRoot,
                selId: res.nextSelected,
              },
              settings:
                settingsByPanePluginRef.current[`${paneId}::${pluginParam}`] ?? rec?.settings ?? {},
              pluginState: null,
            });
          }
        }),
      );
    },
    [
      activateSourceSpec,
      clearWarmPool,
      getActiveSessionForPane,
      resolveAndRequestPluginForPane,
      updatePaneRecord,
    ],
  );

  const handleUploadFileToStore = useCallback(
    async (file: File) => {
      const buf = await file.arrayBuffer();
      if (buf.byteLength === 0) {
        throw new CodedError(
          i18n.t('errNoIndividuals', { lng: localeRef.current }),
          'NO_INDIVIDUALS',
        );
      }
      const previewDs = GedcomDataSource.fromBuffer('validate', file.name, buf);
      const count = previewDs.individualCount;
      previewDs.dispose();
      if (count === 0) {
        throw new CodedError(
          i18n.t('errNoIndividuals', { lng: localeRef.current }),
          'NO_INDIVIDUALS',
        );
      }
      const existing = (await treeStoreRef.current.listStoredTrees()).find(
        (t) => t.filename === file.name,
      );
      const saved = await treeStoreRef.current.saveFile(file.name, buf, existing?.id);
      await refreshStoredTrees();
      return {
        id: saved.metadata.id,
        filename: saved.metadata.filename,
        count: saved.metadata.individualCount,
      };
    },
    [refreshStoredTrees],
  );

  const handleUploadFile = useCallback(
    async (file: File, options?: { fromGlobalDrop?: boolean }) => {
      dragDepthRef.current = 0;
      setDraggingFile(false);
      setSourceLoading(true);
      setSourceError(null);
      setWorkspaceToastError(null);
      try {
        const saved = await handleUploadFileToStore(file);
        await handleSwitchSource(
          { kind: 'local', treeId: saved.id },
          { openModalOnError: Boolean(dataSourceRef.current) },
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setSourceError(msg);
        if (options?.fromGlobalDrop && dataSourceRef.current) {
          setWorkspaceToastError(
            `${i18n.t('errUploadFailed', { lng: localeRef.current })}: ${msg}`,
          );
        }
        setSourceLoading(false);
      }
    },
    [handleSwitchSource, handleUploadFileToStore],
  );

  // Global window drag-and-drop
  const globalDropHandlerRef = useRef<(file: File) => void>(() => {});
  globalDropHandlerRef.current = (file: File) => {
    void handleUploadFile(file, { fromGlobalDrop: true });
  };

  useEffect(() => {
    if (embed || isStaticMode) return;
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragDepthRef.current += 1;
        setDraggingFile(true);
      }
    };
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDraggingFile(false);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDraggingFile(false);
        const file = e.dataTransfer.files[0];
        if (file) globalDropHandlerRef.current(file);
      }
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [embed, isStaticMode]);

  const handleDeleteStoredTree = async (id: string) => {
    await treeStoreRef.current.deleteTree(id);
    await refreshStoredTrees();
    setRecentDatasets(removeRecentDatasetByKey(sourceSpecKey({ kind: 'local', treeId: id })));
    if (sourceSpecRef.current.kind === 'local' && sourceSpecRef.current.treeId === id) {
      handleBackToDataLoader();
    }
  };

  const handleSelectPanePlugin = useCallback(
    (paneId: PaneId, entry: RegistryPluginEntry) => {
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

  // Rail 1-click handler:
  // - Before data loads: if the clicked plugin is already assigned to another visible pane, swap them
  //   so Pane 1 gets the clicked plugin without duplicating it across panes.
  // - While data is loaded in multi-pane mode: clicking an already-open plugin focuses its pane;
  //   otherwise loads the plugin into the currently focused pane.
  const handleSelectRegistryPlugin = useCallback(
    (entry: RegistryPluginEntry) => {
      setCatalogModalOpen(false);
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
    (nextPreset: PresetLayoutId) => {
      const current = layoutRef.current;
      if (current.preset === nextPreset && !current.maximizedPaneId) return;

      const prevLeafIds = getLeafPaneIds(current.root);
      const prevLeafSet = new Set(prevLeafIds);
      const nextLayout = switchWorkspacePreset(current, nextPreset);
      const nextLeafIds = getLeafPaneIds(nextLayout.root);
      const nextLeafSet = new Set(nextLeafIds);

      // Evict sessions for panes being removed from the split tree (keeping their PaneRecord
      // in panesById so expanding back restores the same plugin/settings cleanly).
      for (const paneId of Array.from(activePaneKeysRef.current.keys())) {
        if (!nextLeafSet.has(paneId)) {
          evictWarmPanesForPane(paneId);
          destroyDevPane(paneId);
        }
      }
      for (const paneId of Array.from(devSessionsRef.current.keys())) {
        if (!nextLeafSet.has(paneId)) {
          destroyDevPane(paneId);
        }
      }

      // Ensure every newly visible pane has a PaneRecord; avoid accidental duplicate plugins
      // when expanding reveals a previously hidden slot whose remembered plugin is now open elsewhere.
      const usedPlugins: string[] = [];
      const newlyVisibleToMount: Array<{ paneId: PaneId; pluginParam: string }> = [];

      const nextPanesMap: Record<PaneId, PaneRecord> = { ...panesByIdRef.current };
      nextLeafIds.forEach((paneId, idx) => {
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

      // Mount or re-sync visible panes if a dataset is loaded
      const ds = dataSourceRef.current;
      if (ds) {
        void Promise.all(
          newlyVisibleToMount.map(({ paneId, pluginParam }) => {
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
    [destroyDevPane, evictWarmPanesForPane, resolveAndRequestPluginForPane],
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
        settings: SettingsValues;
        pluginState: PluginState;
      }> = [];

      remainingIds.forEach((oldPaneId, idx) => {
        const newPaneId = nextLeafIds[idx]!;
        const sourceRec = panesByIdRef.current[oldPaneId];
        if (!sourceRec) return;
        if (oldPaneId === newPaneId) {
          // Stays at the exact same slot -> keep its live iframe untouched!
          nextPanesMap[newPaneId] = sourceRec;
          return;
        }
        // Shifted into a new slot -> copy its plugin/settings/state and mount cleanly
        nextPanesMap[newPaneId] = createPaneRecord(
          newPaneId,
          sourceRec.pluginParam,
          { ...sourceRec.settings },
          sourceRec.pluginState,
        );
        slotsToRemount.push({
          paneId: newPaneId,
          pluginParam: sourceRec.pluginParam,
          settings: { ...sourceRec.settings },
          pluginState: sourceRec.pluginState,
        });
      });

      // Evict sessions for slots that were removed OR whose slot content shifted
      const shiftedSlotSet = new Set(slotsToRemount.map((s) => s.paneId));
      const nextLeafSet = new Set(nextLeafIds);
      for (const paneId of currentLeafIds) {
        if (!nextLeafSet.has(paneId) || shiftedSlotSet.has(paneId)) {
          evictWarmPanesForPane(paneId);
          destroyDevPane(paneId);
        }
      }

      pendingHistoryPushRef.current = true;
      setPanesById(nextPanesMap);
      panesByIdRef.current = nextPanesMap;
      setLayout(nextLayout);
      layoutRef.current = nextLayout;

      const ds = dataSourceRef.current;
      if (ds && slotsToRemount.length > 0) {
        void Promise.all(
          slotsToRemount.map(({ paneId, pluginParam, settings, pluginState }) =>
            resolveAndRequestPluginForPane(paneId, pluginParam, registryPluginsRef.current, {
              overrideSource: {
                ds,
                rootId: rootPersonIdRef.current,
                selId: selectedPersonIdRef.current,
              },
              settings,
              pluginState,
            }),
          ),
        );
      }
    },
    [destroyDevPane, evictWarmPanesForPane, resolveAndRequestPluginForPane],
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

  const handleRemoveCustomPlugin = (manifestUrl: string) => {
    setCustomPlugins((prev) => {
      const next = prev.filter((p) => p.customManifestUrl !== manifestUrl);
      saveCustomPlugins(next);
      return next;
    });
    if (infoModalPlugin?.customManifestUrl === manifestUrl) {
      setInfoModalPlugin(null);
    }
    const fallback = registryPlugins.find((p) => p.id === 'topola-oaks') ?? registryPlugins[0];
    if (!fallback) return;
    for (const paneId of getLeafPaneIds(layoutRef.current.root)) {
      if (panesByIdRef.current[paneId]?.pluginParam === manifestUrl) {
        handleSelectPanePlugin(paneId, fallback);
      }
    }
  };

  const handleLocaleChange = (nextLocale: StudioLocale) => {
    setLocale(nextLocale);
    localeRef.current = nextLocale;
    void i18n.changeLanguage(nextLocale);
    savePreferredLocale(nextLocale);
    for (const active of getAllActivePaneSessions()) {
      active.session.setLocale(nextLocale);
      if (active.entry) active.entry.locale = nextLocale;
    }
  };

  const handleSettingsChangeForPane = (paneId: PaneId, next: SettingsValues) => {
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
  };

  const handleResetSettingsForPane = (paneId: PaneId) => {
    const schema = panesByIdRef.current[paneId]?.settingsSchema ?? null;
    handleSettingsChangeForPane(paneId, extractSchemaDefaults(schema));
  };

  const handleSetRootPerson = (personId: string) => {
    broadcastRootPerson(personId, true);
  };

  const handleConnectDevMode = async (localhostUrl: string) => {
    setCatalogModalOpen(false);
    let ds = dataSourceRef.current;
    let rId = rootPersonIdRef.current;
    let sId = selectedPersonIdRef.current;
    if (!ds) {
      const loaded = await activateSourceSpec({ kind: 'demo' }, null, null, {
        openModalOnError: false,
      });
      if (!loaded) return;
      ds = loaded.ds;
      rId = loaded.nextRoot;
      sId = loaded.nextSelected;
    }
    await mountDevServerForPane(layoutRef.current.focusedPaneId, localhostUrl, ds, rId, sId);
  };

  const handleReloadPane = (paneId: PaneId) => {
    const session = getActiveSessionForPane(paneId);
    if (session) {
      void session.reload();
      return;
    }
    if (registryPluginsRef.current.length === 0) {
      updatePaneRecord(paneId, (rec) => ({ ...rec, paneState: 'idle', paneError: null }));
      void bootstrapApp();
      return;
    }
    const lastTarget = lastPluginTargetByPaneRef.current.get(paneId);
    if (lastTarget) {
      void resolveAndRequestPluginForPane(paneId, lastTarget.pluginParam, lastTarget.pluginsList);
      return;
    }
    const param = panesByIdRef.current[paneId]?.pluginParam;
    if (registryPlugins.length > 0 && dataSourceRef.current && param) {
      void resolveAndRequestPluginForPane(paneId, param, registryPlugins);
    }
  };

  const handleApproveGate = (req: PendingGateRequest) => {
    const updated = recordPluginApproval(req.manifest, {
      identity: req.identity,
      isCustom: req.isCustom,
    });
    setApprovals(updated);
    const ctx = pendingGateCtx;
    setPendingGateQueue((prev) => prev.slice(1));
    if (!ctx) return;

    const paneId = ctx.targetPaneId;
    if (isCustomManifestUrl(ctx.pluginParam)) {
      upsertCustomPlugin(req.manifest, ctx.pluginParam);
    }

    updatePaneRecord(paneId, (rec) => ({
      ...rec,
      pluginParam: ctx.pluginParam,
      settings: ctx.settings,
      pluginState: ctx.pluginState,
    }));

    const ds = ctx.overrideSource?.ds ?? dataSourceRef.current;
    const rId = ctx.overrideSource ? ctx.overrideSource.rootId : rootPersonIdRef.current;
    const sId = ctx.overrideSource ? ctx.overrideSource.selId : selectedPersonIdRef.current;

    if (ds) {
      pendingHistoryPushRef.current = true;
      void mountVerifiedPluginForPane(
        paneId,
        req.manifest,
        req.manifestBaseUrl,
        ds,
        rId,
        sId,
        ctx.settings,
        ctx.pluginState,
        {
          pluginParam: ctx.pluginParam,
          identity: req.identity,
          isCustom: req.isCustom,
        },
      );
    }
  };

  const handleCancelGate = () => {
    const ctx = pendingGateCtx;
    setPendingGateQueue((prev) => prev.slice(1));
    if (!ctx) return;
    const paneId = ctx.targetPaneId;
    const hasSession = Boolean(getActiveSessionForPane(paneId));
    if (!hasSession) {
      const fallback = registryPlugins.find((p) => p.id === 'topola-oaks') ?? registryPlugins[0];
      if (dataSourceRef.current && fallback) {
        void requestPluginActivationForPane(paneId, extractPluginManifest(fallback), {
          manifestBaseUrl: fallback.manifestBaseUrl,
          identity: fallback.id,
          isCustom: !fallback.curated,
          pluginParam: fallback.id,
          settings: settingsByPanePluginRef.current[`${paneId}::${fallback.id}`] ?? {},
          pluginState: null,
        });
      } else if (!embed && getAllActivePaneSessions().length === 0) {
        handleBackToDataLoader();
      }
    }
  };

  const handleExport = async (paneId: PaneId, format: ExportFormat) => {
    const session = getActiveSessionForPane(paneId);
    if (!session || exportingByPane[paneId]) return;
    setExportingByPane((prev) => ({ ...prev, [paneId]: format }));
    setWorkspaceToastError(null);
    try {
      const result = await session.export(format);
      if (format === 'print-html') {
        const html =
          typeof result.data === 'string' ? result.data : new TextDecoder().decode(result.data);
        await printIsolatedHtml(html);
      } else {
        const { blob, filename } = exportResultToBlob(format, result);
        triggerBlobDownload(blob, filename);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setWorkspaceToastError(`${i18n.t('errExportFailed', { lng: localeRef.current })}: ${msg}`);
    } finally {
      setExportingByPane((prev) => ({ ...prev, [paneId]: null }));
    }
  };

  const handleShareLink = async () => {
    if (sourceSpec.kind === 'local') {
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
  };

  // Derived multi-pane view models
  const visiblePaneIds = useMemo(() => getLeafPaneIds(layout.root), [layout.root]);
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
    const params = new URLSearchParams(window.location.search);
    params.delete('embed');
    const qs = params.toString();
    return `${window.location.pathname}${qs ? `?${qs}` : ''}`;
  }, [embed, locale, sourceSpec, layout, panesById, rootPersonId, selectedPersonId]);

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
    !hasData &&
    !initialBooting &&
    !pendingGateCtx &&
    !anyPaneInErrorBeforeData;
  const showStaticSourceError =
    isStaticMode && !hasData && !initialBooting && !sourceLoading && Boolean(sourceError);
  const hideSplitWorkspace =
    showDataLoader || showStaticSourceError || (!hasData && !anyPaneInErrorBeforeData);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-slate-50 text-slate-900">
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
            onClick={() => {
              const targetId = activeDevPane.paneId;
              destroyDevPane(targetId);
              updatePaneRecord(targetId, (rec) => ({ ...rec, devModeUrl: null }));
              const param = panesByIdRef.current[targetId]?.pluginParam ?? 'topola-oaks';
              void resolveAndRequestPluginForPane(targetId, param, registryPlugins);
            }}
            className="rounded bg-amber-950 px-2.5 py-0.5 text-amber-50 hover:bg-amber-900"
          >
            {t('devModeDisconnectBtn')}
          </button>
        </div>
      )}

      {/* Unified Top Navigation Bar (hidden in Minimal / Embed Mode) */}
      {!embed && (
        <header
          data-testid="studio-topbar"
          className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 shadow-2xs sm:h-14 sm:flex-nowrap sm:gap-3 sm:px-4 sm:py-0"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-initial sm:gap-3">
            {isStaticMode ? (
              <div
                data-testid="brand-home-static"
                className="flex shrink-0 items-center gap-2 rounded-lg font-bold tracking-tight text-slate-900"
              >
                <BrandIcon className="h-8 w-8 shrink-0 rounded-lg shadow-xs" />
                <span className={hasData ? 'hidden lg:inline' : 'inline'}>{t('appTitle')}</span>
              </div>
            ) : (
              <button
                type="button"
                data-testid="btn-brand-home"
                onClick={handleBackToDataLoader}
                title={t('backToStartScreen')}
                aria-label={t('backToStartScreen')}
                className="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg font-bold tracking-tight text-slate-900 hover:opacity-85 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              >
                <BrandIcon className="h-8 w-8 shrink-0 rounded-lg shadow-xs" />
                <span className={hasData ? 'hidden lg:inline' : 'inline'}>{t('appTitle')}</span>
              </button>
            )}

            {hasData && !isStaticMode && (
              <DatasetSwitcherMenu
                currentSpec={sourceSpec}
                currentLabel={sourceInfo?.label ?? t('sourceBtn')}
                usedCorsProxy={sourceInfo?.usedCorsProxy}
                loading={sourceLoading}
                recentDatasets={recentDatasets}
                onSwitchSource={(spec) => void handleSwitchSource(spec)}
                onOpenSourceModal={() => setSourceModalOpen(true)}
                onBackToLauncher={handleBackToDataLoader}
              />
            )}
          </div>

          {hasData && (
            <PersonSearch
              searchEngine={searchEngineRef.current}
              dataSource={dataSource}
              rootPersonId={rootPersonId}
              onSelectPerson={handleSetRootPerson}
            />
          )}

          {/* Right: Layout Picker, Share, Export, Gear Menu */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LayoutPicker
              value={layout.preset}
              maximized={Boolean(layout.maximizedPaneId)}
              onChange={handleSelectPreset}
            />

            {hasData && (
              <button
                type="button"
                data-testid="btn-share-link"
                onClick={() => void handleShareLink()}
                title={shareCopied ? t('shareCopied') : t('shareTooltip')}
                aria-label={shareCopied ? t('shareCopied') : t('shareTooltip')}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                  shareCopied
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {shareCopied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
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
                      isMultiPane && focusedPane.supportedExports.length === 0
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
                      focusedPane.paneState !== 'ready' ||
                      focusedPane.supportedExports.length === 0 ||
                      Boolean(focusedExportingFormat)
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40"
                  >
                    {focusedExportingFormat ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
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
                    className="z-50 min-w-[180px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                  >
                    {isMultiPane && (
                      <div className="mb-1 border-b border-slate-100 px-2.5 py-1 text-[10.5px] font-semibold text-slate-500">
                        {t('exportPaneHeader', {
                          number: focusedSlotNumber,
                          title: paneTitles[focusedPaneId] ?? focusedPane.pluginParam,
                        })}
                      </div>
                    )}
                    {focusedPane.supportedExports.map((fmt) => (
                      <DropdownMenu.Item
                        key={fmt}
                        data-testid={`export-option-${fmt}`}
                        disabled={Boolean(focusedExportingFormat)}
                        onSelect={() => void handleExport(focusedPaneId, fmt)}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-800 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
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

            {onWikiTreeHost &&
              (wikiTreeUser ? (
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      data-testid="topbar-wikitree-user-menu"
                      title={t('wikitreeSignedInAs', { user: wikiTreeUser.userName })}
                      aria-label={t('wikitreeSignedInAs', { user: wikiTreeUser.userName })}
                      className="flex max-w-[160px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100/70 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
                    >
                      <User className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                      <span className="hidden truncate font-mono sm:inline">
                        {wikiTreeUser.userName}
                      </span>
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      align="end"
                      sideOffset={6}
                      className="z-50 min-w-[200px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                    >
                      <div className="mb-1 border-b border-slate-100 px-2.5 py-1.5">
                        <div className="text-[10.5px] font-medium text-slate-500">
                          {t('wikitreeSignedInLabel')}
                        </div>
                        <div className="truncate font-mono text-xs font-bold text-slate-900">
                          {wikiTreeUser.userName}
                        </div>
                      </div>
                      <DropdownMenu.Item
                        data-testid="topbar-wikitree-open-own"
                        onSelect={() =>
                          void handleSwitchSource({
                            kind: 'wikitree',
                            wikitreeId: wikiTreeUser.userName,
                          })
                        }
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-800 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
                      >
                        <User className="h-3.5 w-3.5" />
                        {t('wikitreeOpenOwnProfile')}
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        data-testid="topbar-wikitree-logout-btn"
                        onSelect={handleWikiTreeSignOut}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-red-700 outline-none data-[highlighted]:bg-red-50 data-[highlighted]:text-red-800"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        {t('wikitreeSignOutBtn')}
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              ) : !wikiTreeAuthChecking ? (
                <button
                  type="button"
                  data-testid="topbar-wikitree-login-btn"
                  onClick={() => handleWikiTreeSignIn()}
                  title={t('wikitreeSignInTooltip')}
                  aria-label={t('wikitreeSignInBtn')}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
                >
                  <LogIn className="h-3.5 w-3.5 text-emerald-700" />
                  <span className="hidden md:inline">{t('wikitreeSignInBtn')}</span>
                </button>
              ) : null)}

            <StudioSettingsMenu
              onLocaleChange={handleLocaleChange}
              onOpenCatalog={() => setCatalogModalOpen(true)}
              approvals={approvals}
              onRevokeApproval={(key) => {
                setApprovals(revokePluginApproval(key));
                evictInactiveUnapprovedPanes();
              }}
              onClearApprovals={() => {
                setApprovals(clearAllPluginApprovals());
                evictInactiveUnapprovedPanes();
              }}
            />
          </div>
        </header>
      )}

      {/* WikiTree CORS Proxy Info Banner (shown when viewing WikiTree via proxy off apps.wikitree.com) */}
      {!embed &&
        hasData &&
        sourceSpec.kind === 'wikitree' &&
        sourceInfo?.usedCorsProxy &&
        !dismissedWikiTreeProxyBanner && (
          <div
            data-testid="wikitree-proxy-banner"
            role="status"
            className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900"
          >
            <p className="leading-snug">
              {t('wikitreeCorsProxyBannerPrefix')}{' '}
              <a
                href={buildWikiTreeStudioHref(sourceSpec.wikitreeId)}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="wikitree-proxy-banner-link"
                className="inline-flex items-center gap-1 font-semibold text-amber-950 underline decoration-amber-600/60 underline-offset-2 hover:text-blue-700"
              >
                {t('wikitreeCorsProxyLinkLabel')}
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
              .
            </p>
            <button
              type="button"
              onClick={() => setDismissedWikiTreeProxyBanner(true)}
              aria-label={t('dismiss')}
              className="shrink-0 rounded p-0.5 text-amber-700 hover:bg-amber-100 hover:text-amber-950 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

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
          onShowPluginInfo={(entry) => setInfoModalPlugin(entry)}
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
            devModeActive={Boolean(focusedPane.devModeUrl)}
            collapsed={railCollapsed}
            onToggleCollapse={handleToggleRail}
            onSelectPlugin={handleSelectRegistryPlugin}
            onShowPluginInfo={(entry) => setInfoModalPlugin(entry)}
            onOpenCatalog={() => setCatalogModalOpen(true)}
            onRemoveCustomPlugin={handleRemoveCustomPlugin}
          />
        )}

        {/* Embed Mode Compact Overlay */}
        {embed && (
          <div
            data-testid="embed-overlay"
            className="absolute top-3 left-3 z-30 flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 p-1.5 shadow-md backdrop-blur-xs"
          >
            <PersonSearch
              compact
              searchEngine={searchEngineRef.current}
              dataSource={dataSource}
              rootPersonId={rootPersonId}
              onSelectPerson={handleSetRootPerson}
            />
            {focusedPane.supportedExports.length > 0 && (
              <button
                type="button"
                disabled={focusedPane.paneState !== 'ready' || Boolean(focusedExportingFormat)}
                onClick={() =>
                  void handleExport(
                    focusedPaneId,
                    focusedPane.supportedExports.includes('svg')
                      ? 'svg'
                      : focusedPane.supportedExports[0]!,
                  )
                }
                title={
                  focusedPane.supportedExports.includes('svg') ? t('exportSvg') : t('exportTooltip')
                }
                aria-label={
                  focusedPane.supportedExports.includes('svg') ? t('exportSvg') : t('exportTooltip')
                }
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40"
              >
                {focusedExportingFormat ? (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
              </button>
            )}
            <a
              href={fullStudioHref}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="embed-open-full"
              title={t('embedOpenFull')}
              aria-label={t('embedOpenFull')}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        )}

        {/* Center Column: Contextual Quick-Config Bar + SplitLayout / Data Loader */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!embed && settingsTargetHasSettings && (
            <QuickSettingsBar
              schema={settingsTargetPane.settingsSchema}
              values={settingsTargetPane.settings}
              drawerOpen={settingsDrawerOpen}
              paneBadge={
                isMultiPane
                  ? {
                      slotNumber: settingsTargetSlotNumber,
                      title: paneTitles[settingsTargetPaneId] ?? settingsTargetPane.pluginParam,
                    }
                  : null
              }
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
                      onExport={(id, fmt) => void handleExport(id, fmt)}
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
                    void handleSwitchSource(corsRetrySpec, { openModalOnError: false });
                  }
                }}
                loading={sourceLoading}
                error={sourceError}
                onClearError={() => {
                  setSourceError(null);
                  setCorsRetrySpec(null);
                  setPrivateProfileAuthId(null);
                }}
                wikiTreeUser={wikiTreeUser}
                wikiTreeAuthChecking={wikiTreeAuthChecking}
                privateProfileAuthId={privateProfileAuthId}
                onWikiTreeSignIn={handleWikiTreeSignIn}
                onWikiTreeSignOut={handleWikiTreeSignOut}
                onUploadFile={(f) => handleUploadFile(f)}
                onSelectSource={(spec) =>
                  void handleSwitchSource(spec, { openModalOnError: false })
                }
                onDeleteStoredTree={(id) => void handleDeleteStoredTree(id)}
              />
            )}

            {showStaticSourceError && (
              <div
                data-testid="static-source-error"
                className="absolute inset-0 z-10 flex items-center justify-center p-6"
              >
                <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                    <div className="min-w-0 flex-1">
                      <h2 className="text-sm font-semibold text-slate-900">
                        {t('staticSourceErrorTitle')}
                      </h2>
                      <p className="mt-1 text-xs break-words text-slate-600">{sourceError}</p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          data-testid="btn-static-source-retry"
                          onClick={() =>
                            void handleSwitchSource(sourceSpec, { openModalOnError: false })
                          }
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          {t('retryLoadBtn')}
                        </button>
                        {corsRetrySpec && (
                          <button
                            type="button"
                            data-testid="btn-static-source-cors-retry"
                            onClick={() =>
                              void handleSwitchSource(corsRetrySpec, { openModalOnError: false })
                            }
                            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            {t('corsProxyRetryBtn')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {((sourceLoading && (hasData || isStaticMode)) ||
              (isStaticMode && initialBooting && !hasData)) && (
              <div
                data-testid="workspace-loading-overlay"
                className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-50/80"
              >
                <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  {t('loadingDataset')}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Settings / Customization Drawer */}
        {!embed && settingsTargetHasSettings && (
          <SettingsDrawer
            open={settingsDrawerOpen}
            onClose={() => setSettingsDrawerOpen(false)}
            schema={settingsTargetPane.settingsSchema}
            values={settingsTargetPane.settings}
            isMultiPane={isMultiPane}
            paneBadge={
              isMultiPane
                ? {
                    slotNumber: settingsTargetSlotNumber,
                    title: paneTitles[settingsTargetPaneId] ?? settingsTargetPane.pluginParam,
                  }
                : null
            }
            onChange={(next) => handleSettingsChangeForPane(settingsTargetPaneId, next)}
            onResetDefaults={() => handleResetSettingsForPane(settingsTargetPaneId)}
          />
        )}
      </main>

      {/* Window-Wide Drag & Drop Overlay */}
      {draggingFile && (
        <div
          data-testid="global-drop-overlay"
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) {
              dragDepthRef.current = 0;
              setDraggingFile(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            dragDepthRef.current = 0;
            setDraggingFile(false);
            const file = e.dataTransfer.files?.[0];
            if (file) globalDropHandlerRef.current(file);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px]"
        >
          <div className="pointer-events-none w-[min(520px,90vw)] rounded-2xl border-3 border-dashed border-blue-500 bg-white p-10 text-center shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
              <Upload className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-lg font-extrabold text-slate-900">{t('globalDropTitle')}</h2>
            <p className="mt-1.5 text-sm text-slate-600">{t('globalDropSub')}</p>
          </div>
        </div>
      )}

      {/* Workspace Info Toast */}
      {workspaceToastInfo && (
        <div
          data-testid="workspace-info-toast"
          role="status"
          className="fixed bottom-4 left-4 z-50 flex max-w-md items-center gap-3 rounded-xl border border-blue-200 bg-white px-4 py-3 text-xs text-slate-800 shadow-xl"
        >
          <Lock className="h-4 w-4 shrink-0 text-emerald-600" />
          <span className="flex-1">{workspaceToastInfo}</span>
          <button
            type="button"
            onClick={() => setWorkspaceToastInfo(null)}
            aria-label={t('dismiss')}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Workspace Error Toast */}
      {workspaceToastError && (
        <div
          data-testid="workspace-error-toast"
          role="alert"
          className="fixed bottom-4 left-4 z-50 flex max-w-md items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 shadow-xl"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span className="flex-1">{workspaceToastError}</span>
          <button
            type="button"
            onClick={() => setWorkspaceToastError(null)}
            aria-label={t('dismiss')}
            className="rounded p-1 text-red-500 hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Popup-Blocker Fallback Toast */}
      {popupToast && (
        <div
          data-testid="popup-blocked-toast"
          className="fixed right-4 bottom-4 z-50 flex items-center gap-3 rounded-xl border border-blue-200 bg-white px-4 py-3 text-xs shadow-xl"
        >
          <div>
            <div className="font-semibold text-slate-900">{t('popupBlockedTitle')}</div>
            <a
              href={popupToast.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setPopupToast(null)}
              className="mt-0.5 inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
            >
              {t('popupBlockedOpen')}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <button
            type="button"
            onClick={() => setPopupToast(null)}
            aria-label={t('dismiss')}
            className="rounded p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Modals */}
      {!isStaticMode && (
        <SourceModal
          open={sourceModalOpen}
          onOpenChange={setSourceModalOpen}
          storedTrees={storedTrees}
          corsProxyUrl={CORS_PROXY_URL}
          canRetryWithCorsProxy={Boolean(corsRetrySpec)}
          onRetryWithCorsProxy={() => {
            if (corsRetrySpec) {
              void handleSwitchSource(corsRetrySpec);
            }
          }}
          loading={sourceLoading}
          error={sourceError}
          onClearError={() => {
            setSourceError(null);
            setCorsRetrySpec(null);
            setPrivateProfileAuthId(null);
          }}
          wikiTreeUser={wikiTreeUser}
          wikiTreeAuthChecking={wikiTreeAuthChecking}
          privateProfileAuthId={privateProfileAuthId}
          onWikiTreeSignIn={handleWikiTreeSignIn}
          onWikiTreeSignOut={handleWikiTreeSignOut}
          onSwitchSample={(spec) => void handleSwitchSource(spec)}
          onUploadFile={(f) => void handleUploadFile(f)}
          onOpenStoredTree={(id) => void handleSwitchSource({ kind: 'local', treeId: id })}
          onDeleteStoredTree={(id) => void handleDeleteStoredTree(id)}
          onLoadUrl={(url) => void handleSwitchSource({ kind: 'url', url })}
          onLoadWikiTree={(wikitreeId) => void handleSwitchSource({ kind: 'wikitree', wikitreeId })}
        />
      )}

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
        onRemoveCustomPlugin={handleRemoveCustomPlugin}
        onLoadCustomManifest={async (manifestUrl) => {
          setCatalogModalOpen(false);
          let overrideSource:
            { ds: DataSource; rootId: string | null; selId: string | null } | undefined;
          if (!dataSourceRef.current) {
            const loaded = await activateSourceSpec({ kind: 'demo' }, null, null, {
              openModalOnError: false,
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
            registryPlugins,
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
          const targetId = focusedPaneId;
          destroyDevPane(targetId);
          updatePaneRecord(targetId, (rec) => ({ ...rec, devModeUrl: null }));
          setCatalogModalOpen(false);
          if (dataSourceRef.current) {
            const param = panesByIdRef.current[targetId]?.pluginParam ?? 'topola-oaks';
            void resolveAndRequestPluginForPane(targetId, param, registryPlugins);
          }
        }}
      />

      <VisualizationInfoModal
        plugin={infoModalPlugin}
        open={Boolean(infoModalPlugin)}
        onOpenChange={(open) => {
          if (!open) setInfoModalPlugin(null);
        }}
        isActive={
          Boolean(infoModalPlugin) &&
          !focusedPane.devModeUrl &&
          pluginEntryKey(infoModalPlugin!) === focusedPane.pluginParam
        }
        targetSlotNumber={isMultiPane ? focusedSlotNumber : null}
        onUsePlugin={
          hasData
            ? (entry) => handleSelectPanePlugin(focusedPaneId, entry)
            : handleSelectRegistryPlugin
        }
      />

      <SecurityGateModal
        pending={pendingGateCtx?.request ?? null}
        onApprove={handleApproveGate}
        onCancel={handleCancelGate}
      />
    </div>
  );
}
