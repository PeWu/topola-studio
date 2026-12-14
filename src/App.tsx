import {
  GedcomDataSource,
  loadGedcomFromUrl,
  LocalTreeStore,
  WikiTreeDataSource,
  type StoredTreeMetadata,
} from '@oaksjs/datasource';
import type {
  ExportFormat,
  PluginManifest,
  PluginState,
  SettingsSchema,
  SettingsValues,
} from '@oaksjs/plugin/types';
import {
  exportResultToBlob,
  HybridPersonSearch,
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
  Printer,
  RefreshCw,
  Share2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandIcon } from './components/BrandIcon.js';
import { DataLoaderPanel } from './components/DataLoaderPanel.js';
import { DatasetSwitcherMenu } from './components/DatasetSwitcherMenu.js';
import { PersonSearch } from './components/PersonSearch.js';
import { PluginCatalogModal } from './components/PluginCatalogModal.js';
import { extractSchemaDefaults, QuickSettingsBar } from './components/QuickSettingsBar.js';
import { SecurityGateModal, type PendingGateRequest } from './components/SecurityGateModal.js';
import { SettingsDrawer } from './components/SettingsDrawer.js';
import { SourceModal } from './components/SourceModal.js';
import { StudioSettingsMenu } from './components/StudioSettingsMenu.js';
import { VisualizationInfoModal } from './components/VisualizationInfoModal.js';
import { MobileVisualizationBar, VisualizationRail } from './components/VisualizationRail.js';
import { useTranslation } from 'react-i18next';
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
  saveCustomPlugins,
  type RegistryPluginEntry,
} from './lib/registry.js';
import {
  isCustomManifestUrl,
  parseStudioUrl,
  savePreferredLocale,
  serializeStudioUrl,
  type SourceSpec,
  type StudioUrlState,
} from './lib/url-state.js';
import { getPredefinedDataset } from './predefined-datasets.js';

const DEFAULT_STUDIO_CORS_PROXY_URL = 'https://topolaproxy.bieda.it/';
const CORS_PROXY_URL =
  (import.meta.env.VITE_CORS_PROXY_URL as string | undefined) || DEFAULT_STUDIO_CORS_PROXY_URL;

const ALLOW_LOCAL_HTTP_NET =
  import.meta.env.DEV ||
  (typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'));

const RAIL_STORAGE_KEY = 'topola-studio:rail-collapsed:v1';

function loadRailCollapsed(): boolean {
  try {
    return window.localStorage.getItem(RAIL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function shouldOfferCorsProxy(spec: SourceSpec, err: unknown): boolean {
  if ((spec.kind !== 'url' && spec.kind !== 'wikitree') || spec.useCorsProxy) {
    return false;
  }
  const code = (err as { code?: string })?.code;
  if (code === 'RATE_LIMITED') return false;
  const msg = err instanceof Error ? err.message : String(err);
  if (
    /Invalid GEDCOM|Unsupported URL protocol|Invalid WikiTree ID|was not found or is private|HTTP \d{3}|invalid zip data|GEDCOM \(\.ged\) file not found|contains no individuals|nie zawiera żadnych osób/i.test(
      msg,
    )
  ) {
    return false;
  }
  return true;
}

const MAX_WARM_PANES = 3;
const BOOTING_OVERLAY_DELAY_MS = 180;

interface WarmPaneEntry {
  key: string;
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

interface PendingGateContext {
  request: PendingGateRequest;
  pluginParam: string;
  settings: SettingsValues;
  pluginState: PluginState;
  overrideSource?: { ds: DataSource; rootId: string | null; selId: string | null };
}

/** Root Topola Studio application shell coordinating datasets, OAKS plugins, settings, and URL state. */
export function App() {
  const initialUrl = useMemo(() => parseStudioUrl(window.location.search), []);

  // Auto-load data only when explicit ?source=, ?embed=1, or custom ?plugin= URL is present;
  // otherwise start in the unified shell with VisualizationRail on the left and DataLoaderPanel in the center.
  const autoLoadOnBoot =
    initialUrl.embed || initialUrl.hasExplicitSource || isCustomManifestUrl(initialUrl.plugin);

  const [initialBooting, setInitialBooting] = useState<boolean>(autoLoadOnBoot);
  const [railCollapsed, setRailCollapsed] = useState<boolean>(() => loadRailCollapsed());
  const [draggingFile, setDraggingFile] = useState<boolean>(false);

  const [embed] = useState(initialUrl.embed);
  const [locale, setLocale] = useState<StudioLocale>(initialUrl.locale);
  const [sourceSpec, setSourceSpec] = useState<SourceSpec>(initialUrl.source);
  const [activePluginParam, setActivePluginParam] = useState<string>(initialUrl.plugin);
  const [rootPersonId, setRootPersonId] = useState<string | null>(initialUrl.rootPersonId);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(
    initialUrl.selectedPersonId,
  );
  const [settings, setSettings] = useState<SettingsValues>(initialUrl.settings);
  const [pluginState, setPluginState] = useState<PluginState>(initialUrl.pluginState);
  const [registryUrlParam] = useState<string | undefined>(initialUrl.registryUrl);

  const [registryPlugins, setRegistryPlugins] = useState<RegistryPluginEntry[]>([]);
  const [customPlugins, setCustomPlugins] = useState<RegistryPluginEntry[]>(() =>
    loadSavedCustomPlugins({ allowLocalHttpNetworkAccess: ALLOW_LOCAL_HTTP_NET }),
  );
  const allPlugins = useMemo(
    () => [...registryPlugins, ...customPlugins],
    [registryPlugins, customPlugins],
  );
  const [activeManifest, setActiveManifest] = useState<PluginManifest | null>(null);
  const [activeManifestBaseUrl, setActiveManifestBaseUrl] = useState<string>(window.location.href);
  const [devModeUrl, setDevModeUrl] = useState<string | null>(null);

  const [dataSource, setDataSource] = useState<DataSource | null>(null);
  const [storedTrees, setStoredTrees] = useState<StoredTreeMetadata[]>([]);
  const [recentDatasets, setRecentDatasets] = useState<RecentDatasetEntry[]>(() =>
    loadRecentDatasets(),
  );
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [corsRetrySpec, setCorsRetrySpec] = useState<SourceSpec | null>(null);
  const [workspaceToastError, setWorkspaceToastError] = useState<string | null>(null);

  const [paneState, setPaneState] = useState<PaneSessionState>('idle');
  const [showBootingOverlay, setShowBootingOverlay] = useState(false);
  const [paneError, setPaneError] = useState<string | null>(null);
  const [settingsSchema, setSettingsSchema] = useState<SettingsSchema | null>(null);
  const [supportedExports, setSupportedExports] = useState<ExportFormat[]>([]);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [workspaceToastInfo, setWorkspaceToastInfo] = useState<string | null>(null);

  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [infoModalPlugin, setInfoModalPlugin] = useState<RegistryPluginEntry | null>(null);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [pendingGateCtx, setPendingGateCtx] = useState<PendingGateContext | null>(null);
  const [approvals, setApprovals] = useState<PluginApprovalRecord[]>(() => loadApprovals());
  const [popupToast, setPopupToast] = useState<{ personId: string; url: string } | null>(null);

  const paneContainerRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<PaneSession | null>(null);
  const panePoolRef = useRef<Map<string, WarmPaneEntry>>(new Map());
  const activePaneKeyRef = useRef<string | null>(null);
  const devSessionRef = useRef<PaneSession | null>(null);
  const devWrapperRef = useRef<HTMLDivElement | null>(null);
  const dataSourceRef = useRef<DataSource | null>(null);
  const sourceSpecRef = useRef<SourceSpec>(initialUrl.source);
  const activePluginParamRef = useRef<string>(initialUrl.plugin);
  const localeRef = useRef<StudioLocale>(initialUrl.locale);
  const rootPersonIdRef = useRef<string | null>(initialUrl.rootPersonId);
  const selectedPersonIdRef = useRef<string | null>(initialUrl.selectedPersonId);
  const settingsRef = useRef<SettingsValues>(initialUrl.settings);
  const pluginStateRef = useRef<PluginState>(initialUrl.pluginState);
  const settingsByPluginRef = useRef<Record<string, SettingsValues>>(
    Object.keys(initialUrl.settings).length > 0 ? { [initialUrl.plugin]: initialUrl.settings } : {},
  );
  const mountSeqRef = useRef(0);
  const sourceSeqRef = useRef(0);
  const dragDepthRef = useRef(0);
  const lastPluginTargetRef = useRef<{
    pluginParam: string;
    pluginsList: RegistryPluginEntry[];
  } | null>(null);

  const bundleLoaderRef = useRef(
    new PluginBundleLoader({ allowLocalHttpNetworkAccess: ALLOW_LOCAL_HTTP_NET }),
  );
  const queryCacheRef = useRef(new QueryCache());
  const mediaProxyRef = useRef(new MediaProxy());
  const searchEngineRef = useRef(new HybridPersonSearch());
  const treeStoreRef = useRef(new LocalTreeStore('topola-studio-trees'));
  const skipHistoryPushRef = useRef(false);
  const pendingHistoryPushRef = useRef(false);

  // Keep refs in sync with latest state
  dataSourceRef.current = dataSource;
  sourceSpecRef.current = sourceSpec;
  activePluginParamRef.current = activePluginParam;
  localeRef.current = locale;
  rootPersonIdRef.current = rootPersonId;
  selectedPersonIdRef.current = selectedPersonId;
  settingsRef.current = settings;
  pluginStateRef.current = pluginState;

  const { t } = useTranslation();

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = i18n.t('appPageTitle', { lng: locale });
  }, [locale]);

  // Sync URL permalinks + browser history (only while a dataset is loaded)
  const syncUrl = useCallback(
    (push: boolean, overrides?: Partial<StudioUrlState>) => {
      const next: StudioUrlState = {
        embed,
        hasExplicitSource: true,
        locale: localeRef.current,
        source: sourceSpecRef.current,
        plugin: activePluginParamRef.current,
        rootPersonId: rootPersonIdRef.current,
        selectedPersonId: selectedPersonIdRef.current,
        settings: settingsRef.current,
        pluginState: pluginStateRef.current,
        registryUrl: registryUrlParam,
        ...overrides,
      };
      const defaults = extractSchemaDefaults(settingsSchema);
      const nextUrl = serializeStudioUrl(next, defaults);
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
    [embed, registryUrlParam, settingsSchema],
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
      setWorkspaceToastError(null);
      try {
        let ds: DataSource;
        if (spec.kind === 'invalid') {
          throw new Error(
            `${i18n.t('errUnknownSource', { lng: localeRef.current })} ("${spec.raw}")`,
          );
        } else if (spec.kind === 'demo') {
          ds = createDemoDataSource();
        } else if (spec.kind === 'preset') {
          const preset = getPredefinedDataset(spec.presetId);
          if (!preset) {
            throw new Error(
              `${i18n.t('errUnknownPreset', { lng: localeRef.current })} ("${spec.presetId}")`,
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
            url: spec.url,
            useCorsProxy: Boolean(spec.useCorsProxy),
            allowCorsProxyFallback: false,
            corsProxyUrl: CORS_PROXY_URL,
          });
          ds = loaded.dataSource;
        } else {
          const wt = new WikiTreeDataSource({
            rootWikiTreeId: spec.wikitreeId,
            appId: 'topola-studio',
            useCorsProxy: Boolean(spec.useCorsProxy),
            allowCorsProxyFallback: false,
            corsProxyUrl: CORS_PROXY_URL,
          });
          await wt.validateRoot();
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
          throw new Error(i18n.t('errNoIndividuals', { lng: localeRef.current }));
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

        setRecentDatasets(recordRecentDataset(spec, info.label, info.personCount));

        if (options?.resetPluginState) {
          setPluginState(null);
          pluginStateRef.current = null;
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
        setRootPersonId(nextRoot);
        rootPersonIdRef.current = nextRoot;
        setSelectedPersonId(nextSelected);
        selectedPersonIdRef.current = nextSelected;
        setSourceModalOpen(false);
        return { ds, nextRoot, nextSelected };
      } catch (err) {
        if (seq !== sourceSeqRef.current) return null;
        const msg = err instanceof Error ? err.message : String(err);
        setSourceError(msg);
        if (shouldOfferCorsProxy(spec, err) && (spec.kind === 'url' || spec.kind === 'wikitree')) {
          setCorsRetrySpec({ ...spec, useCorsProxy: true });
        }
        // Only pop open SourceModal on error when a dataset is already mounted (otherwise DataLoaderPanel shows the error inline)
        if (options?.openModalOnError !== false && dataSourceRef.current && spec.kind !== 'demo') {
          setSourceModalOpen(true);
        }
        return null;
      } finally {
        if (seq === sourceSeqRef.current) {
          setSourceLoading(false);
        }
      }
    },
    [],
  );

  // Pool management helpers for keeping up to MAX_WARM_PANES plugin iframes warm (LRU)
  const destroyDevPane = useCallback(() => {
    devSessionRef.current?.destroy();
    devSessionRef.current = null;
    devWrapperRef.current?.remove();
    devWrapperRef.current = null;
  }, []);

  const evictWarmPane = useCallback((key: string) => {
    const entry = panePoolRef.current.get(key);
    if (!entry) return;
    panePoolRef.current.delete(key);
    entry.session.destroy();
    entry.wrapperEl.remove();
    if (activePaneKeyRef.current === key) {
      activePaneKeyRef.current = null;
      if (sessionRef.current === entry.session) {
        sessionRef.current = null;
      }
    }
  }, []);

  const clearWarmPool = useCallback(
    (exceptKey?: string) => {
      for (const key of Array.from(panePoolRef.current.keys())) {
        if (key !== exceptKey) {
          evictWarmPane(key);
        }
      }
    },
    [evictWarmPane],
  );

  const evictInactiveUnapprovedPanes = useCallback(() => {
    for (const [key, entry] of Array.from(panePoolRef.current.entries())) {
      if (key === activePaneKeyRef.current) continue;
      if (
        !hasPluginApproval(entry.manifest, { identity: entry.identity, isCustom: entry.isCustom })
      ) {
        evictWarmPane(key);
      }
    }
  }, [evictWarmPane]);

  const setVisiblePaneWrapper = useCallback((targetWrapper: HTMLDivElement | null) => {
    for (const entry of panePoolRef.current.values()) {
      entry.wrapperEl.style.display = entry.wrapperEl === targetWrapper ? 'block' : 'none';
    }
    if (devWrapperRef.current) {
      devWrapperRef.current.style.display =
        devWrapperRef.current === targetWrapper ? 'block' : 'none';
    }
  }, []);

  const enforceWarmPoolLimit = useCallback(() => {
    while (panePoolRef.current.size > MAX_WARM_PANES) {
      let evicted = false;
      for (const key of panePoolRef.current.keys()) {
        if (key !== activePaneKeyRef.current) {
          evictWarmPane(key);
          evicted = true;
          break;
        }
      }
      if (!evicted) break;
    }
  }, [evictWarmPane]);

  // Mount verified manifest into PaneSession (reusing warm LRU iframe when available)
  const mountVerifiedPlugin = useCallback(
    async (
      manifest: PluginManifest,
      manifestBaseUrl: string,
      ds: DataSource,
      rootId: string | null,
      selId: string | null,
      mountSettings: SettingsValues,
      mountPluginState: PluginState,
      meta: { pluginParam: string; identity: string; isCustom: boolean },
    ) => {
      if (!paneContainerRef.current) return;
      const paneKey = `${meta.pluginParam}::${manifest.sha256}`;

      destroyDevPane();

      // If switching away from an entry whose approval was revoked, tear it down instead of keeping it warm
      const prevKey = activePaneKeyRef.current;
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

      // Fast path: reuse an already-warm iframe for this plugin + DataSource
      const warm = panePoolRef.current.get(paneKey);
      if (warm && warm.dataSource === ds && warm.session.currentState === 'ready') {
        mountSeqRef.current += 1;
        activePaneKeyRef.current = paneKey;
        // Move to MRU position in Map
        panePoolRef.current.delete(paneKey);
        panePoolRef.current.set(paneKey, warm);
        sessionRef.current = warm.session;

        setDevModeUrl(null);
        setActiveManifest(manifest);
        setActiveManifestBaseUrl(manifestBaseUrl);
        setPaneError(null);
        setSettingsSchema(warm.settingsSchema);
        setSupportedExports(warm.supportedExports);
        setVisiblePaneWrapper(warm.wrapperEl);
        setPaneState('ready');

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

      // Discard stale or failed entry for the same key before cold-mounting
      if (warm) {
        evictWarmPane(paneKey);
      }

      const seq = ++mountSeqRef.current;
      activePaneKeyRef.current = paneKey;

      setPaneState('booting');
      setPaneError(null);
      setDevModeUrl(null);
      setSettingsSchema(null);
      setSupportedExports([]);
      setActiveManifest(manifest);
      setActiveManifestBaseUrl(manifestBaseUrl);

      let createdEntry: WarmPaneEntry | null = null;
      try {
        const verified = await bundleLoaderRef.current.loadVerifiedBundle(
          manifest,
          manifestBaseUrl,
        );
        if (seq !== mountSeqRef.current || !paneContainerRef.current) return;

        const wrapperEl = document.createElement('div');
        wrapperEl.className = 'h-full w-full';
        paneContainerRef.current.appendChild(wrapperEl);

        const isActiveEntry = () =>
          activePaneKeyRef.current === paneKey &&
          panePoolRef.current.get(paneKey)?.session === session;

        const session = new PaneSession({
          paneId: 'main-pane',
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
              setPaneState(st);
              if (err) setPaneError(err);
            },
            onReady: (ready) => {
              const entry = panePoolRef.current.get(paneKey);
              if (entry && entry.session === session) {
                entry.settingsSchema = ready.settingsSchema;
                entry.supportedExports = ready.supportedExports;
              }
              if (!isActiveEntry()) return;
              setSettingsSchema(ready.settingsSchema);
              setSupportedExports(ready.supportedExports);
            },
            onSelectPerson: (pid) => {
              if (!isActiveEntry()) return;
              const entry = panePoolRef.current.get(paneKey);
              if (entry) entry.selectedPersonId = pid;
              setSelectedPersonId(pid);
              selectedPersonIdRef.current = pid;
            },
            onRequestRootPerson: (pid) => {
              if (!isActiveEntry()) return;
              const entry = panePoolRef.current.get(paneKey);
              if (entry) {
                entry.rootPersonId = pid;
                entry.selectedPersonId = pid;
              }
              setRootPersonId(pid);
              rootPersonIdRef.current = pid;
              setSelectedPersonId(pid);
              selectedPersonIdRef.current = pid;
              syncUrl(true, { rootPersonId: pid, selectedPersonId: pid });
              sessionRef.current?.setRootPerson(pid);
              sessionRef.current?.setSelectedPerson(pid);
            },
            onUpdatePluginState: (ps) => {
              if (!isActiveEntry()) return;
              setPluginState(ps);
              pluginStateRef.current = ps;
            },
            onUpdateSettingsSchema: (sc) => {
              const entry = panePoolRef.current.get(paneKey);
              if (entry && entry.session === session) {
                entry.settingsSchema = sc;
              }
              if (!isActiveEntry()) return;
              setSettingsSchema(sc);
            },
            onPopupBlocked: (info) => {
              if (!isActiveEntry()) return;
              setPopupToast(info);
            },
            onFatalError: (err) => {
              if (!isActiveEntry()) return;
              setPaneError(err.message);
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
        setVisiblePaneWrapper(wrapperEl);
        sessionRef.current = session;

        await session.mountBundle(verified);
        if (seq !== mountSeqRef.current) {
          evictWarmPane(paneKey);
        }
      } catch (err) {
        if (createdEntry) {
          evictWarmPane(paneKey);
        }
        if (seq !== mountSeqRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setPaneState('error');
        setPaneError(msg);
      }
    },
    [destroyDevPane, enforceWarmPoolLimit, evictWarmPane, setVisiblePaneWrapper, syncUrl],
  );

  // Mount Dev Mode iframe into PaneSession
  const mountDevServer = useCallback(
    async (localhostUrl: string, ds: DataSource, rId: string | null, sId: string | null) => {
      if (!paneContainerRef.current) return;
      const seq = ++mountSeqRef.current;

      setDevModeUrl(localhostUrl);
      setPaneState('booting');
      setPaneError(null);
      setSettingsSchema(null);
      setSupportedExports([]);
      try {
        clearWarmPool();
        destroyDevPane();
        activePaneKeyRef.current = null;
        const wrapperEl = document.createElement('div');
        wrapperEl.className = 'h-full w-full';
        paneContainerRef.current.appendChild(wrapperEl);
        devWrapperRef.current = wrapperEl;

        const session = new PaneSession({
          paneId: 'main-pane',
          container: wrapperEl,
          dataSource: ds,
          locale: localeRef.current,
          theme: 'light',
          rootPersonId: rId,
          selectedPersonId: sId,
          settings: settingsRef.current,
          pluginState: pluginStateRef.current,
          mediaProxy: mediaProxyRef.current,
          queryCache: queryCacheRef.current,
          callbacks: {
            onStateChange: (st, err) => {
              if (seq !== mountSeqRef.current) return;
              setPaneState(st);
              if (err) setPaneError(err);
            },
            onReady: (ready) => {
              if (seq !== mountSeqRef.current) return;
              setSettingsSchema(ready.settingsSchema);
              setSupportedExports(ready.supportedExports);
            },
            onSelectPerson: (pid) => {
              if (seq !== mountSeqRef.current) return;
              setSelectedPersonId(pid);
              selectedPersonIdRef.current = pid;
            },
            onRequestRootPerson: (pid) => {
              if (seq !== mountSeqRef.current) return;
              setRootPersonId(pid);
              rootPersonIdRef.current = pid;
              setSelectedPersonId(pid);
              selectedPersonIdRef.current = pid;
              syncUrl(true, { rootPersonId: pid, selectedPersonId: pid });
              sessionRef.current?.setRootPerson(pid);
              sessionRef.current?.setSelectedPerson(pid);
            },
            onUpdatePluginState: (ps) => {
              if (seq !== mountSeqRef.current) return;
              setPluginState(ps);
              pluginStateRef.current = ps;
            },
            onUpdateSettingsSchema: (sc) => {
              if (seq !== mountSeqRef.current) return;
              setSettingsSchema(sc);
            },
            onPopupBlocked: (info) => {
              if (seq !== mountSeqRef.current) return;
              setPopupToast(info);
            },
            onFatalError: (err) => {
              if (seq !== mountSeqRef.current) return;
              setPaneError(err.message);
            },
            onSubgraphLoaded: (people) => {
              searchEngineRef.current.upsert(
                people.map((p) => ({ ...p, source: 'local' as const })),
              );
            },
          },
        });
        devSessionRef.current = session;
        sessionRef.current = session;
        await session.mountDevMode({
          url: localhostUrl,
          supportedFormats: ['simple', 'hub', 'gedcom', 'wikitree'],
        });
        if (seq !== mountSeqRef.current) {
          session.destroy();
          wrapperEl.remove();
        }
      } catch (err) {
        if (seq !== mountSeqRef.current) return;
        setPaneState('error');
        setPaneError(err instanceof Error ? err.message : String(err));
      }
    },
    [clearWarmPool, destroyDevPane, syncUrl],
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

  // Request loading a plugin — NEVER destroys active session or mutates activePluginParam until SecurityGate is approved!
  const requestPluginActivation = useCallback(
    async (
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
        setPendingGateCtx({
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
        });
        return;
      }

      setPendingGateCtx(null);
      if (isCustomManifestUrl(options.pluginParam)) {
        upsertCustomPlugin(manifest, options.pluginParam);
      }
      setActivePluginParam(options.pluginParam);
      activePluginParamRef.current = options.pluginParam;
      setSettings(options.settings);
      settingsRef.current = options.settings;
      setPluginState(options.pluginState);
      pluginStateRef.current = options.pluginState;

      if (options.pushHistory) {
        syncUrl(true, {
          plugin: options.pluginParam,
          settings: options.settings,
          pluginState: options.pluginState,
        });
      }

      const ds = overrideSource?.ds ?? dataSourceRef.current;
      const rId = overrideSource ? overrideSource.rootId : rootPersonIdRef.current;
      const sId = overrideSource ? overrideSource.selId : selectedPersonIdRef.current;
      if (ds) {
        await mountVerifiedPlugin(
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
    [mountVerifiedPlugin, syncUrl, upsertCustomPlugin],
  );

  const registryLoadPromiseRef = useRef<Promise<RegistryPluginEntry[]> | null>(null);

  // Resolve a plugin param (registry ID or custom manifest URL)
  const resolveAndRequestPlugin = useCallback(
    async (
      pluginParam: string,
      pluginsList: RegistryPluginEntry[],
      options?: {
        overrideSource?: { ds: DataSource; rootId: string | null; selId: string | null };
        settings?: SettingsValues;
        pluginState?: PluginState;
        pushHistory?: boolean;
      },
    ) => {
      lastPluginTargetRef.current = { pluginParam, pluginsList };
      const targetSettings = options?.settings ?? settingsByPluginRef.current[pluginParam] ?? {};
      const targetPluginState = options?.pluginState ?? null;

      if (isCustomManifestUrl(pluginParam)) {
        try {
          const manifest = await bundleLoaderRef.current.fetchManifest(pluginParam);
          await requestPluginActivation(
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
          setPaneState('error');
          setPaneError(err instanceof Error ? err.message : String(err));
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
      lastPluginTargetRef.current = { pluginParam, pluginsList: effectivePlugins };

      const found = pluginParam
        ? effectivePlugins.find((p) => p.id === pluginParam)
        : effectivePlugins[0];
      if (!found) {
        setPaneState('error');
        setPaneError(
          `${i18n.t('errPluginNotFound', { lng: localeRef.current })} ("${pluginParam}")`,
        );
        return;
      }
      await requestPluginActivation(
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
    [requestPluginActivation],
  );

  const bootstrapApp = useCallback(async () => {
    try {
      setPaneError(null);
      await refreshStoredTrees();
      let loadedPlugins: RegistryPluginEntry[] = [];
      try {
        const loadPromise = loadPluginRegistry(registryUrlParam, {
          allowLocalHttpNetworkAccess: ALLOW_LOCAL_HTTP_NET,
        }).then((reg) => reg.plugins);
        registryLoadPromiseRef.current = loadPromise;
        loadedPlugins = await loadPromise;
        setRegistryPlugins(loadedPlugins);
      } catch (err) {
        setPaneState('error');
        setPaneError(err instanceof Error ? err.message : String(err));
        return;
      }

      if (!autoLoadOnBoot && !dataSourceRef.current) {
        setPaneState('idle');
        return;
      }

      if (dataSourceRef.current) {
        await resolveAndRequestPlugin(activePluginParamRef.current, loadedPlugins, {
          settings: settingsRef.current,
          pluginState: pluginStateRef.current,
        });
        return;
      }

      const src = await activateSourceSpec(
        initialUrl.source,
        initialUrl.rootPersonId,
        initialUrl.selectedPersonId,
        { openModalOnError: false },
      );
      if (src) {
        await resolveAndRequestPlugin(initialUrl.plugin, loadedPlugins, {
          overrideSource: {
            ds: src.ds,
            rootId: src.nextRoot,
            selId: src.nextSelected,
          },
          settings: initialUrl.settings,
          pluginState: initialUrl.pluginState,
        });
      }
    } finally {
      setInitialBooting(false);
    }
  }, [
    activateSourceSpec,
    autoLoadOnBoot,
    initialUrl,
    refreshStoredTrees,
    registryUrlParam,
    resolveAndRequestPlugin,
  ]);

  // Initial bootstrap: always load registry & IndexedDB list; auto-boot data+plugin if permalink/embed
  const bootedRef = useRef(false);
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    void bootstrapApp();
  }, [bootstrapApp]);

  // Delay showing the booting overlay so fast / cached plugin switches don't flash a spinner
  useEffect(() => {
    if (paneState !== 'booting') {
      setShowBootingOverlay(false);
      return;
    }
    const timer = window.setTimeout(() => setShowBootingOverlay(true), BOOTING_OVERLAY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [paneState]);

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
  }, [
    dataSource,
    locale,
    rootPersonId,
    selectedPersonId,
    settings,
    pluginState,
    activePluginParam,
    sourceSpec,
    syncUrl,
  ]);

  // Browser Back / Forward (`popstate`) restoration across empty-loader <-> active visualization
  useEffect(() => {
    const onPopState = () => {
      skipHistoryPushRef.current = true;
      const parsed = parseStudioUrl(window.location.search);
      const shouldBeEmpty =
        !parsed.embed && !parsed.hasExplicitSource && !isCustomManifestUrl(parsed.plugin);

      setLocale(parsed.locale);
      localeRef.current = parsed.locale;
      void i18n.changeLanguage(parsed.locale);
      sessionRef.current?.setLocale(parsed.locale);
      if (activePaneKeyRef.current) {
        const activeEntry = panePoolRef.current.get(activePaneKeyRef.current);
        if (activeEntry) activeEntry.locale = parsed.locale;
      }

      if (shouldBeEmpty) {
        clearWarmPool();
        destroyDevPane();
        sessionRef.current = null;
        activePaneKeyRef.current = null;
        setDataSource((prev) => {
          prev?.dispose();
          return null;
        });
        dataSourceRef.current = null;
        setActiveManifest(null);
        setPaneState('idle');
        setPaneError(null);
        setDevModeUrl(null);
        setSettingsSchema(null);
        setSupportedExports([]);
        setSettingsDrawerOpen(false);
        setTimeout(() => {
          skipHistoryPushRef.current = false;
        }, 0);
        return;
      }

      const sourceChanged =
        !dataSourceRef.current ||
        sourceSpecKey(parsed.source) !== sourceSpecKey(sourceSpecRef.current);
      const pluginChanged = parsed.plugin !== activePluginParamRef.current;

      if (sourceChanged) {
        void (async () => {
          const res = await activateSourceSpec(
            parsed.source,
            parsed.rootPersonId,
            parsed.selectedPersonId,
            { openModalOnError: false },
          );
          if (!res) return;
          setSettings(parsed.settings);
          settingsRef.current = parsed.settings;
          setPluginState(parsed.pluginState);
          pluginStateRef.current = parsed.pluginState;

          if (pluginChanged || !sessionRef.current) {
            clearWarmPool();
            await resolveAndRequestPlugin(parsed.plugin, registryPlugins, {
              overrideSource: {
                ds: res.ds,
                rootId: res.nextRoot,
                selId: res.nextSelected,
              },
              settings: parsed.settings,
              pluginState: parsed.pluginState,
            });
          } else {
            clearWarmPool(activePaneKeyRef.current ?? undefined);
            try {
              await sessionRef.current.switchDataSource(res.ds, {
                rootPersonId: res.nextRoot,
                selectedPersonId: res.nextSelected,
                pluginState: parsed.pluginState,
                queryCache: queryCacheRef.current,
              });
              sessionRef.current?.setSettings(parsed.settings);
              if (activePaneKeyRef.current) {
                const activeEntry = panePoolRef.current.get(activePaneKeyRef.current);
                if (activeEntry) {
                  activeEntry.dataSource = res.ds;
                  activeEntry.rootPersonId = res.nextRoot;
                  activeEntry.selectedPersonId = res.nextSelected;
                  activeEntry.settings = { ...parsed.settings };
                }
              }
            } catch (err) {
              setPaneState('error');
              setPaneError(err instanceof Error ? err.message : String(err));
            }
          }
        })();
      } else {
        setSettings(parsed.settings);
        settingsRef.current = parsed.settings;
        setPluginState(parsed.pluginState);
        pluginStateRef.current = parsed.pluginState;

        if (pluginChanged) {
          void resolveAndRequestPlugin(parsed.plugin, registryPlugins, {
            settings: parsed.settings,
            pluginState: parsed.pluginState,
          });
        } else {
          sessionRef.current?.setSettings(parsed.settings);
          void (async () => {
            const targetRoot =
              parsed.rootPersonId ??
              (await dataSourceRef.current?.getDefaultRootPersonId()) ??
              null;
            const targetSelected = parsed.selectedPersonId ?? targetRoot;
            if (targetRoot !== rootPersonIdRef.current) {
              setRootPersonId(targetRoot);
              rootPersonIdRef.current = targetRoot;
              sessionRef.current?.setRootPerson(targetRoot);
              if (activePaneKeyRef.current) {
                const activeEntry = panePoolRef.current.get(activePaneKeyRef.current);
                if (activeEntry) activeEntry.rootPersonId = targetRoot;
              }
            }
            if (targetSelected !== selectedPersonIdRef.current) {
              setSelectedPersonId(targetSelected);
              selectedPersonIdRef.current = targetSelected;
              sessionRef.current?.setSelectedPerson(targetSelected);
              if (activePaneKeyRef.current) {
                const activeEntry = panePoolRef.current.get(activePaneKeyRef.current);
                if (activeEntry) activeEntry.selectedPersonId = targetSelected;
              }
            }
          })();
        }
      }

      setTimeout(() => {
        skipHistoryPushRef.current = false;
      }, 0);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [activateSourceSpec, clearWarmPool, destroyDevPane, registryPlugins, resolveAndRequestPlugin]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearWarmPool();
      destroyDevPane();
      dataSourceRef.current?.dispose();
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
    mountSeqRef.current += 1;
    clearWarmPool();
    destroyDevPane();
    sessionRef.current = null;
    activePaneKeyRef.current = null;
    setDataSource((prev) => {
      prev?.dispose();
      return null;
    });
    dataSourceRef.current = null;
    setActiveManifest(null);
    setPaneState('idle');
    setPaneError(null);
    setDevModeUrl(null);
    setSettingsSchema(null);
    setSupportedExports([]);
    setSettingsDrawerOpen(false);
    setSourceError(null);
    setCorsRetrySpec(null);
    setWorkspaceToastError(null);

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
      const pluginId = activePluginParamRef.current;
      const restoredSettings = settingsByPluginRef.current[pluginId] ?? settingsRef.current;
      if (sessionRef.current && (activeManifest || devModeUrl)) {
        clearWarmPool(activePaneKeyRef.current ?? undefined);
        setPaneState('booting');
        try {
          await sessionRef.current.switchDataSource(res.ds, {
            rootPersonId: res.nextRoot,
            selectedPersonId: res.nextSelected,
            pluginState: null,
            queryCache: queryCacheRef.current,
          });
          if (activePaneKeyRef.current) {
            const activeEntry = panePoolRef.current.get(activePaneKeyRef.current);
            if (activeEntry) {
              activeEntry.dataSource = res.ds;
              activeEntry.rootPersonId = res.nextRoot;
              activeEntry.selectedPersonId = res.nextSelected;
            }
          }
        } catch (err) {
          setPaneState('error');
          setPaneError(err instanceof Error ? err.message : String(err));
        }
      } else {
        clearWarmPool();
        await resolveAndRequestPlugin(pluginId, registryPlugins, {
          overrideSource: {
            ds: res.ds,
            rootId: res.nextRoot,
            selId: res.nextSelected,
          },
          settings: restoredSettings,
          pluginState: null,
        });
      }
    },
    [
      activateSourceSpec,
      activeManifest,
      clearWarmPool,
      devModeUrl,
      registryPlugins,
      resolveAndRequestPlugin,
    ],
  );

  const handleUploadFileToStore = useCallback(
    async (file: File) => {
      const buf = await file.arrayBuffer();
      if (buf.byteLength === 0) {
        throw new Error(i18n.t('errNoIndividuals', { lng: localeRef.current }));
      }
      const previewDs = GedcomDataSource.fromBuffer('validate', file.name, buf);
      const count = previewDs.individualCount;
      previewDs.dispose();
      if (count === 0) {
        throw new Error(i18n.t('errNoIndividuals', { lng: localeRef.current }));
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

  // Global window drag-and-drop (works everywhere, including over center DataLoaderPanel and visualization iframe)
  const globalDropHandlerRef = useRef<(file: File) => void>(() => {});
  globalDropHandlerRef.current = (file: File) => {
    void handleUploadFile(file, { fromGlobalDrop: true });
  };

  useEffect(() => {
    if (embed) return;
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
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDraggingFile(false);
      const file = e.dataTransfer.files[0];
      if (file) globalDropHandlerRef.current(file);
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
  }, [embed]);

  const handleDeleteStoredTree = async (treeId: string) => {
    try {
      await treeStoreRef.current.deleteTree(treeId);
      setRecentDatasets(removeRecentDatasetByKey(sourceSpecKey({ kind: 'local', treeId })));
      await refreshStoredTrees();
      if (dataSourceRef.current && sourceSpec.kind === 'local' && sourceSpec.treeId === treeId) {
        await handleSwitchSource({ kind: 'demo' });
      }
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSelectRegistryPlugin = (entry: RegistryPluginEntry) => {
    setCatalogModalOpen(false);
    const targetParam = pluginEntryKey(entry);
    // Before any dataset is loaded, clicking a visualization in the left rail simply pre-selects it
    if (!dataSourceRef.current) {
      setActivePluginParam(targetParam);
      activePluginParamRef.current = targetParam;
      return;
    }
    if (entry.customManifestUrl) {
      void resolveAndRequestPlugin(entry.customManifestUrl, registryPlugins, {
        pushHistory: true,
      });
      return;
    }
    const nextSettings = settingsByPluginRef.current[entry.id] ?? {};
    void requestPluginActivation(extractPluginManifest(entry), {
      manifestBaseUrl: entry.manifestBaseUrl,
      identity: entry.id,
      isCustom: !entry.curated,
      pluginParam: entry.id,
      settings: nextSettings,
      pluginState: null,
      pushHistory: true,
    });
  };

  const handleRemoveCustomPlugin = (manifestUrl: string) => {
    for (const [key, entry] of Array.from(panePoolRef.current.entries())) {
      if (entry.pluginParam === manifestUrl) {
        evictWarmPane(key);
      }
    }
    setCustomPlugins((prev) => {
      const next = prev.filter((p) => p.customManifestUrl !== manifestUrl);
      saveCustomPlugins(next);
      return next;
    });
    if (infoModalPlugin?.customManifestUrl === manifestUrl) {
      setInfoModalPlugin(null);
    }
    if (activePluginParamRef.current === manifestUrl) {
      const fallback = registryPlugins.find((p) => p.id === 'topola-oaks') ?? registryPlugins[0];
      if (fallback) {
        handleSelectRegistryPlugin(fallback);
      }
    }
  };

  const handleLocaleChange = (nextLocale: StudioLocale) => {
    setLocale(nextLocale);
    localeRef.current = nextLocale;
    void i18n.changeLanguage(nextLocale);
    savePreferredLocale(nextLocale);
    sessionRef.current?.setLocale(nextLocale);
    if (activePaneKeyRef.current) {
      const activeEntry = panePoolRef.current.get(activePaneKeyRef.current);
      if (activeEntry) activeEntry.locale = nextLocale;
    }
  };

  const handleSettingsChange = (next: SettingsValues) => {
    setSettings(next);
    settingsRef.current = next;
    settingsByPluginRef.current[activePluginParamRef.current] = next;
    sessionRef.current?.setSettings(next);
    if (activePaneKeyRef.current) {
      const activeEntry = panePoolRef.current.get(activePaneKeyRef.current);
      if (activeEntry) activeEntry.settings = { ...next };
    }
  };

  const handleResetSettings = () => {
    const defaults = extractSchemaDefaults(settingsSchema);
    handleSettingsChange(defaults);
  };

  const handleSetRootPerson = (personId: string) => {
    setRootPersonId(personId);
    rootPersonIdRef.current = personId;
    setSelectedPersonId(personId);
    selectedPersonIdRef.current = personId;
    syncUrl(true, { rootPersonId: personId, selectedPersonId: personId });
    sessionRef.current?.setRootPerson(personId);
    sessionRef.current?.setSelectedPerson(personId);
    if (activePaneKeyRef.current) {
      const activeEntry = panePoolRef.current.get(activePaneKeyRef.current);
      if (activeEntry) {
        activeEntry.rootPersonId = personId;
        activeEntry.selectedPersonId = personId;
      }
    }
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
    await mountDevServer(localhostUrl, ds, rId, sId);
  };

  const handleReloadPane = () => {
    if (sessionRef.current) {
      void sessionRef.current.reload();
      return;
    }
    if (registryPlugins.length === 0) {
      setPaneState('booting');
      setPaneError(null);
      void bootstrapApp();
      return;
    }
    if (lastPluginTargetRef.current) {
      void resolveAndRequestPlugin(
        lastPluginTargetRef.current.pluginParam,
        lastPluginTargetRef.current.pluginsList,
      );
      return;
    }
    if (dataSourceRef.current) {
      void resolveAndRequestPlugin(activePluginParamRef.current, registryPlugins);
    }
  };

  const handleApproveGate = (req: PendingGateRequest) => {
    const updated = recordPluginApproval(req.manifest, {
      identity: req.identity,
      isCustom: req.isCustom,
    });
    setApprovals(updated);
    const ctx = pendingGateCtx;
    setPendingGateCtx(null);
    if (!ctx) return;

    if (isCustomManifestUrl(ctx.pluginParam)) {
      upsertCustomPlugin(req.manifest, ctx.pluginParam);
    }

    setActivePluginParam(ctx.pluginParam);
    activePluginParamRef.current = ctx.pluginParam;
    setSettings(ctx.settings);
    settingsRef.current = ctx.settings;
    setPluginState(ctx.pluginState);
    pluginStateRef.current = ctx.pluginState;

    const ds = ctx.overrideSource?.ds ?? dataSourceRef.current;
    const rId = ctx.overrideSource ? ctx.overrideSource.rootId : rootPersonIdRef.current;
    const sId = ctx.overrideSource ? ctx.overrideSource.selId : selectedPersonIdRef.current;

    if (ds) {
      syncUrl(true, {
        plugin: ctx.pluginParam,
        settings: ctx.settings,
        pluginState: ctx.pluginState,
      });
      void mountVerifiedPlugin(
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

  const handleExport = async (format: ExportFormat) => {
    if (!sessionRef.current || exportingFormat) return;
    setExportingFormat(format);
    setWorkspaceToastError(null);
    try {
      const result = await sessionRef.current.export(format);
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
      setExportingFormat(null);
    }
  };

  const shareTimerRef = useRef<number | null>(null);
  const infoToastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
      if (infoToastTimerRef.current) window.clearTimeout(infoToastTimerRef.current);
    };
  }, []);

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

  const fullStudioHref = useMemo(() => {
    if (!embed) return '';
    const params = new URLSearchParams(window.location.search);
    params.delete('embed');
    const qs = params.toString();
    return `${window.location.pathname}${qs ? `?${qs}` : ''}`;
  }, [
    embed,
    locale,
    sourceSpec,
    activePluginParam,
    rootPersonId,
    selectedPersonId,
    settings,
    pluginState,
  ]);

  const selectedPluginTitle = useMemo(() => {
    const match = allPlugins.find((p) => pluginEntryKey(p) === activePluginParam) ?? allPlugins[0];
    return match?.title ?? null;
  }, [allPlugins, activePluginParam]);

  const sourceInfo = dataSource?.getSourceInfo();
  const hasData = Boolean(dataSource);
  const hasPluginSettings = Boolean(
    hasData && settingsSchema && settingsSchema.sections.some((sec) => sec.fields.length > 0),
  );

  useEffect(() => {
    if (!hasPluginSettings && settingsDrawerOpen) {
      setSettingsDrawerOpen(false);
    }
  }, [hasPluginSettings, settingsDrawerOpen]);

  const showDataLoader =
    !embed && !hasData && !initialBooting && !pendingGateCtx && paneState !== 'error';

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-slate-50 text-slate-900">
      {/* Developer Mode Banner */}
      {devModeUrl && (
        <div
          data-testid="dev-mode-banner"
          className="flex items-center justify-between gap-3 bg-amber-500 px-4 py-1.5 text-xs font-semibold text-amber-950"
        >
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4" />
            <span>
              {t('devModeBanner')} ({devModeUrl})
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setDevModeUrl(null);
              void resolveAndRequestPlugin(activePluginParamRef.current, registryPlugins);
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
            <button
              type="button"
              data-testid="btn-brand-home"
              onClick={handleBackToDataLoader}
              title={t('datasetMenuBackLauncher')}
              aria-label={t('datasetMenuBackLauncher')}
              className="flex shrink-0 items-center gap-2 rounded-lg font-bold tracking-tight text-slate-900 hover:opacity-85 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
            >
              <BrandIcon className="h-8 w-8 shrink-0 rounded-lg shadow-xs" />
              <span className={hasData ? 'hidden lg:inline' : 'inline'}>{t('appTitle')}</span>
            </button>

            {/* Unified Dataset Switcher (shown once a dataset is loaded) */}
            {hasData && (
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

          {/* Center: Responsive Hybrid Person Search (shown once a dataset is loaded) */}
          {hasData && (
            <PersonSearch
              searchEngine={searchEngineRef.current}
              dataSource={dataSource}
              onSelectPerson={handleSetRootPerson}
            />
          )}

          {/* Right: Share, Export, Gear Menu */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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
                    title={t('exportTooltip')}
                    aria-label={t('exportTooltip')}
                    aria-busy={Boolean(exportingFormat) || undefined}
                    disabled={
                      paneState !== 'ready' ||
                      supportedExports.length === 0 ||
                      Boolean(exportingFormat)
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40"
                  >
                    {exportingFormat ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden md:inline">
                      {exportingFormat ? t('exportingBtn') : t('exportBtn')}
                    </span>
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    className="z-50 min-w-[168px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                  >
                    {supportedExports.map((fmt) => (
                      <DropdownMenu.Item
                        key={fmt}
                        data-testid={`export-option-${fmt}`}
                        disabled={Boolean(exportingFormat)}
                        onSelect={() => void handleExport(fmt)}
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

            {/* Gear Menu (Language, Custom Plugin / Dev Mode, Saved Approvals) */}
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

      {/* Mobile / Narrow Viewport 1-Click Visualization Bar (< md) */}
      {!embed && allPlugins.length > 0 && (
        <MobileVisualizationBar
          plugins={allPlugins}
          activePluginKey={activePluginParam}
          devModeActive={Boolean(devModeUrl)}
          onSelectPlugin={handleSelectRegistryPlugin}
          onShowPluginInfo={(entry) => setInfoModalPlugin(entry)}
        />
      )}

      {/* Unified Workspace: Left Visualization Rail + Center (Quick Config Bar + Canvas or DataLoaderPanel) + Settings Drawer */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Collapsible Left Thumbnail Rail (always visible from first paint!) */}
        {!embed && (
          <VisualizationRail
            plugins={allPlugins}
            activePluginKey={activePluginParam}
            devModeActive={Boolean(devModeUrl)}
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
              onSelectPerson={handleSetRootPerson}
            />
            {supportedExports.length > 0 && (
              <button
                type="button"
                disabled={paneState !== 'ready' || Boolean(exportingFormat)}
                onClick={() =>
                  void handleExport(supportedExports.includes('svg') ? 'svg' : supportedExports[0]!)
                }
                title={supportedExports.includes('svg') ? t('exportSvg') : t('exportTooltip')}
                aria-label={supportedExports.includes('svg') ? t('exportSvg') : t('exportTooltip')}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40"
              >
                {exportingFormat ? (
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

        {/* Center Column: Contextual Quick-Config Bar + Visualization Pane / Data Loader */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Schema-driven 1-Click Quick-Configuration Bar */}
          {!embed && hasData && (
            <QuickSettingsBar
              schema={settingsSchema}
              values={settings}
              drawerOpen={settingsDrawerOpen}
              onChange={handleSettingsChange}
              onResetDefaults={handleResetSettings}
              onToggleDrawer={() => setSettingsDrawerOpen((v) => !v)}
            />
          )}

          {/* Visualization Pane Container (always mounted) + Centered Data Loader when no data yet */}
          <div className="relative min-h-0 min-w-0 flex-1">
            <div ref={paneContainerRef} className="h-full w-full" />

            {showDataLoader && (
              <DataLoaderPanel
                recentDatasets={recentDatasets}
                storedTrees={storedTrees}
                selectedPluginTitle={selectedPluginTitle}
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
                }}
                onUploadFile={(f) => handleUploadFile(f)}
                onSelectSource={(spec) =>
                  void handleSwitchSource(spec, { openModalOnError: false })
                }
                onDeleteStoredTree={(id) => void handleDeleteStoredTree(id)}
              />
            )}

            {(showBootingOverlay || (sourceLoading && hasData)) && (
              <div
                data-testid="workspace-loading-overlay"
                className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-50/80"
              >
                <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  {sourceLoading && hasData ? t('loadingDataset') : t('bootingPlugin')}
                </div>
              </div>
            )}

            {paneState === 'error' && paneError && (
              <div
                data-testid="pane-error-boundary"
                className="absolute inset-0 z-20 flex items-center justify-center bg-slate-50/95 p-6"
              >
                <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-lg">
                  <AlertCircle className="mx-auto h-9 w-9 text-red-500" />
                  <h2 className="mt-3 text-base font-bold text-slate-900">{t('paneErrorTitle')}</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{paneError}</p>
                  <button
                    type="button"
                    onClick={handleReloadPane}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t('reloadPane')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Settings / Customization Drawer */}
        {!embed && hasPluginSettings && (
          <SettingsDrawer
            open={settingsDrawerOpen}
            onClose={() => setSettingsDrawerOpen(false)}
            schema={settingsSchema}
            values={settings}
            onChange={handleSettingsChange}
            onResetDefaults={handleResetSettings}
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
            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <Lock className="h-3.5 w-3.5" />
              {t('privacyPill')}
            </div>
          </div>
        </div>
      )}

      {/* Workspace Info Toast (e.g. local-only share notice) */}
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

      {/* Workspace Upload / Drop / Export Error Toast */}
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
        }}
        onSwitchSample={(spec) => void handleSwitchSource(spec)}
        onUploadFile={(f) => void handleUploadFile(f)}
        onOpenStoredTree={(id) => void handleSwitchSource({ kind: 'local', treeId: id })}
        onDeleteStoredTree={(id) => void handleDeleteStoredTree(id)}
        onLoadUrl={(url) => void handleSwitchSource({ kind: 'url', url })}
        onLoadWikiTree={(wikitreeId) => void handleSwitchSource({ kind: 'wikitree', wikitreeId })}
      />

      <PluginCatalogModal
        open={catalogModalOpen}
        onOpenChange={setCatalogModalOpen}
        plugins={allPlugins}
        activePluginKey={activePluginParam}
        devModeUrl={devModeUrl}
        onSelectRegistryPlugin={handleSelectRegistryPlugin}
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
          void resolveAndRequestPlugin(manifestUrl, registryPlugins, {
            overrideSource,
            settings: {},
            pluginState: null,
            pushHistory: true,
          });
        }}
        onConnectDevMode={(url) => void handleConnectDevMode(url)}
        onDisconnectDevMode={() => {
          setDevModeUrl(null);
          setCatalogModalOpen(false);
          if (dataSourceRef.current) {
            void resolveAndRequestPlugin(activePluginParamRef.current, registryPlugins);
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
          !devModeUrl &&
          pluginEntryKey(infoModalPlugin!) === activePluginParam
        }
        onUsePlugin={handleSelectRegistryPlugin}
      />

      <SecurityGateModal
        pending={pendingGateCtx?.request ?? null}
        onApprove={handleApproveGate}
        onCancel={() => {
          setPendingGateCtx(null);
          if (!sessionRef.current && !devModeUrl) {
            const fallback =
              registryPlugins.find((p) => p.id === 'topola-oaks') ?? registryPlugins[0];
            if (dataSourceRef.current && fallback) {
              void requestPluginActivation(extractPluginManifest(fallback), {
                manifestBaseUrl: fallback.manifestBaseUrl,
                identity: fallback.id,
                isCustom: !fallback.curated,
                pluginParam: fallback.id,
                settings: settingsByPluginRef.current[fallback.id] ?? {},
                pluginState: null,
              });
            } else if (!embed) {
              handleBackToDataLoader();
            }
          }
        }}
      />
    </div>
  );
}
