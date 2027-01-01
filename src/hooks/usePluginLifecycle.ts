import type {
  ExportFormat,
  ExportOptions,
  HostShortcutEvent,
  PluginManifest,
  PluginState,
  SettingsValues,
  ThemeMode,
} from '@oaksjs/plugin/types';
import {
  exportResultToBlob,
  PaneSession,
  printIsolatedHtml,
  triggerBlobDownload,
  type DataSource,
  type WindowOpener,
} from '@oaksjs/shell';
import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { PendingGateRequest } from '../components/SecurityGateModal.js';
import { i18n, type StudioLocale } from '../i18n.js';
import { trackPluginLoad } from '../lib/analytics.js';
import {
  clearAllPluginApprovals,
  getApprovalDatasetScope,
  hasPluginApproval,
  loadApprovals,
  recordPluginApproval,
  revokePluginApproval,
  type ApprovalDatasetScope,
  type PluginApprovalRecord,
} from '../lib/approvals.js';
import {
  getLeafPaneIds,
  pickDefaultPluginForSlot,
  type PaneId,
  type WorkspaceLayout,
} from '../lib/layout.js';
import { isSameOriginUrl } from '../lib/plugin-fetch.js';
import {
  extractPluginManifest,
  isAllowedBundleUrl,
  isAllowedPluginUrl,
  pluginApprovalIdentity,
  pluginRegistrySourceUrl,
  saveCustomPlugins,
  type RegistryPluginEntry,
} from '../lib/registry.js';
import { isCustomManifestUrl, type SourceSpec } from '../lib/url-state.js';
import type {
  DevPaneEntry,
  PaneRecord,
  PendingGateContext,
  SourceSnapshot,
  WarmPaneEntry,
} from './usePanePool.js';
import type { StudioSingletons } from './useStudioSingletons.js';

interface ActivationOptions {
  manifestBaseUrl: string;
  identity: string;
  isCustom: boolean;
  registryUrl?: string;
  pluginParam: string;
  settings: SettingsValues;
  pluginState: PluginState;
  explicitPluginState?: boolean;
  pushHistory?: boolean;
  /** Initial state of the "Remember approval" checkbox in SecurityGateModal (default `true`). */
  defaultRemember?: boolean;
  /** Whether to save a custom manifest URL to the persistent catalog on activation (default `true`). */
  saveToCatalog?: boolean;
}

interface PendingManifestFetchTarget {
  pluginParam: string;
  pluginsList: RegistryPluginEntry[];
  options?: {
    overrideSource?: { ds: DataSource; rootId: string | null; selId: string | null };
    settings?: SettingsValues;
    pluginState?: PluginState;
    pushHistory?: boolean;
    fromUrl?: boolean;
  };
}

interface RetryTarget {
  pluginParam: string;
  pluginsList: RegistryPluginEntry[];
  activation?: { manifest: PluginManifest; options: ActivationOptions };
  settings?: SettingsValues;
  pluginState?: PluginState;
}

interface UsePluginLifecycleOptions {
  navigationRevisionRef: MutableRefObject<number>;
  exportTimeoutMs?: number;
  allowLocalHttpNet: boolean;
  embed: boolean;
  isStaticMode: boolean;
  hasExplicitLayoutOrPlugin: boolean;
  singletons: StudioSingletons;
  layoutRef: MutableRefObject<WorkspaceLayout>;
  panesByIdRef: MutableRefObject<Record<PaneId, PaneRecord>>;
  dataSourceRef: MutableRefObject<DataSource | null>;
  sourceSpecRef?: MutableRefObject<SourceSpec>;
  localeRef: MutableRefObject<StudioLocale>;
  effectiveThemeRef: MutableRefObject<ThemeMode>;
  rootPersonIdRef: MutableRefObject<string | null>;
  selectedPersonIdRef: MutableRefObject<string | null>;
  registryPluginsRef: MutableRefObject<RegistryPluginEntry[]>;
  allPluginsRef: MutableRefObject<RegistryPluginEntry[]>;
  registryLoadPromiseRef: MutableRefObject<Promise<RegistryPluginEntry[]> | null>;
  settingsByPanePluginRef: MutableRefObject<Record<string, SettingsValues>>;
  lastPluginTargetByPaneRef: MutableRefObject<Map<PaneId, RetryTarget>>;
  resolveSeqByPaneRef: MutableRefObject<Map<PaneId, number>>;
  pendingHistoryPushRef: MutableRefObject<boolean>;
  paneContainersRef: MutableRefObject<Map<PaneId, HTMLDivElement>>;
  panePoolRef: MutableRefObject<Map<string, WarmPaneEntry>>;
  activePaneKeysRef: MutableRefObject<Map<PaneId, string>>;
  devSessionsRef: MutableRefObject<Map<PaneId, DevPaneEntry>>;
  mountSeqByPaneRef: MutableRefObject<Map<PaneId, number>>;
  getActiveSessionForPane: (paneId: PaneId) => PaneSession | null;
  getAllActivePaneSessions: () => Array<{
    paneId: PaneId;
    session: PaneSession;
    entry?: WarmPaneEntry;
  }>;
  destroyDevPane: (paneId?: PaneId) => void;
  evictWarmPane: (key: string) => void;
  evictUnapprovedPanes: (datasetScope?: ApprovalDatasetScope) => PaneId[];
  setVisiblePaneWrapperForPane: (paneId: PaneId, targetWrapper: HTMLDivElement | null) => void;
  enforceWarmPoolLimit: () => void;
  waitForPaneContainer: (paneId: PaneId) => Promise<HTMLDivElement | null>;
  updatePaneRecord: (paneId: PaneId, updater: (prev: PaneRecord) => PaneRecord) => void;
  focusPane: (paneId: PaneId) => void;
  broadcastSelectedPerson: (pid: string | null, originPaneId?: PaneId) => void;
  broadcastRootPerson: (pid: string | null, pushHistory: boolean) => void;
  setCustomPlugins: Dispatch<SetStateAction<RegistryPluginEntry[]>>;
  setPopupToast: Dispatch<SetStateAction<{ personId: string; url: string } | null>>;
  setWorkspaceToastError: Dispatch<SetStateAction<string | null>>;
  onBackToDataLoader: () => void;
  onBootstrapRetry: () => void;
  onHostShortcut?: (shortcut: HostShortcutEvent) => void;
  windowOpener?: WindowOpener;
}

/**
 * Manages OAKS plugin resolution, SHA-256 verification, warm iframe mounting,
 * Dev Mode sessions, SecurityGate approval queue/revocation, and pane exports.
 */
export function usePluginLifecycle({
  navigationRevisionRef,
  exportTimeoutMs = 60_000,
  allowLocalHttpNet,
  embed,
  isStaticMode,
  hasExplicitLayoutOrPlugin,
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
  onBackToDataLoader,
  onBootstrapRetry,
  onHostShortcut,
  windowOpener,
}: UsePluginLifecycleOptions) {
  const [pendingGateQueue, setPendingGateQueue] = useState<PendingGateContext[]>([]);
  const [approvals, setApprovals] = useState<PluginApprovalRecord[]>(() => loadApprovals());
  const [exportingByPane, setExportingByPane] = useState<Record<PaneId, ExportFormat | null>>({});
  const exportingPanesRef = useRef(new Map<PaneId, AbortController>());
  const confirmedManifestUrlsRef = useRef(new Set<string>());
  const pendingManifestFetchTargetsRef = useRef(new Map<PaneId, PendingManifestFetchTarget>());
  const currentDatasetScope = useCallback((): ApprovalDatasetScope | undefined => {
    return sourceSpecRef ? getApprovalDatasetScope(sourceSpecRef.current) : undefined;
  }, [sourceSpecRef]);
  const cancelPaneExport = useCallback((paneId: PaneId) => {
    const operation = exportingPanesRef.current.get(paneId);
    if (!operation) return;
    exportingPanesRef.current.delete(paneId);
    operation.abort();
    setExportingByPane((prev) => ({ ...prev, [paneId]: null }));
  }, []);

  // A history snapshot remains authoritative until a newer navigation commits.
  const readNavigation = useCallback(
    (revision: number, rootId: string | null, selId: string | null) =>
      revision === navigationRevisionRef.current
        ? { rootId, selId }
        : {
            rootId: rootPersonIdRef.current,
            selId: selectedPersonIdRef.current,
          },
    [navigationRevisionRef, rootPersonIdRef, selectedPersonIdRef],
  );
  const onHostShortcutRef = useRef(onHostShortcut);
  onHostShortcutRef.current = onHostShortcut;

  const pendingGateCtx = pendingGateQueue[0] ?? null;

  const upsertCustomPlugin = useCallback(
    (manifest: PluginManifest, manifestUrl: string) => {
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
    },
    [setCustomPlugins],
  );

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
      meta: {
        pluginParam: string;
        identity: string;
        isCustom: boolean;
        explicitPluginState?: boolean;
      },
      revision = navigationRevisionRef.current,
    ) => {
      // Increment sequence synchronously BEFORE awaiting container so concurrent mounts cannot race.
      const seq = (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1;
      mountSeqByPaneRef.current.set(paneId, seq);

      const container = await waitForPaneContainer(paneId);
      if (
        !container ||
        seq !== mountSeqByPaneRef.current.get(paneId) ||
        ds !== dataSourceRef.current
      )
        return;
      cancelPaneExport(paneId);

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
            datasetScope: currentDatasetScope(),
          })
        ) {
          evictWarmPane(prevKey);
        }
      }

      // Fast path: reuse an already-warm iframe attached to this pane's live container
      const warm = panePoolRef.current.get(paneKey);
      const hasConflictingExplicitPluginState =
        warm !== undefined &&
        (meta.explicitPluginState || mountPluginState !== null) &&
        JSON.stringify(warm.pluginState) !== JSON.stringify(mountPluginState);
      if (
        warm &&
        !hasConflictingExplicitPluginState &&
        warm.dataSource === ds &&
        warm.session.currentState === 'ready' &&
        warm.wrapperEl.isConnected &&
        warm.wrapperEl.parentElement === container
      ) {
        activePaneKeysRef.current.set(paneId, paneKey);
        // Move to MRU position in Map
        panePoolRef.current.delete(paneKey);
        panePoolRef.current.set(paneKey, warm);

        setVisiblePaneWrapperForPane(paneId, warm.wrapperEl);

        const restoredPluginState = mountPluginState === null ? warm.pluginState : mountPluginState;
        updatePaneRecord(paneId, (rec) => ({
          ...rec,
          pluginParam: meta.pluginParam,
          manifest,
          manifestBaseUrl,
          devModeUrl: null,
          paneState: 'ready',
          paneError: null,
          pendingManifestFetchUrl: null,
          pluginState: restoredPluginState,
          settingsSchema: warm.settingsSchema,
          supportedExports: warm.supportedExports,
        }));

        if (warm.locale !== localeRef.current) {
          warm.locale = localeRef.current;
          warm.session.setLocale(localeRef.current);
        }
        if (warm.theme !== effectiveThemeRef.current) {
          warm.theme = effectiveThemeRef.current;
          warm.session.setTheme(effectiveThemeRef.current);
        }
        ({ rootId, selId } = readNavigation(revision, rootId, selId));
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
        trackPluginLoad(meta.isCustom ? 'custom' : manifest.id, 'cached');
        return;
      }

      if (warm) {
        evictWarmPane(paneKey);
      }

      activePaneKeysRef.current.set(paneId, paneKey);

      updatePaneRecord(paneId, (rec) => ({
        ...rec,
        pluginParam: meta.pluginParam,
        manifest,
        manifestBaseUrl,
        devModeUrl: null,
        paneState: 'booting',
        paneError: null,
        pendingManifestFetchUrl: null,
        settingsSchema: null,
        supportedExports: [],
      }));

      let createdEntry: WarmPaneEntry | null = null;
      let createdWrapper: HTMLDivElement | null = null;
      let wasBundleCached = false;
      try {
        const resolvedBundleUrl = new URL(manifest.bundleUrl, manifestBaseUrl).href;
        wasBundleCached = singletons.bundleLoader.hasCached(resolvedBundleUrl, manifest.sha256);
      } catch {
        wasBundleCached = false;
      }
      try {
        if (
          !isAllowedBundleUrl(manifest.bundleUrl, manifestBaseUrl, {
            allowLocalHttp: allowLocalHttpNet,
          })
        ) {
          throw new Error(i18n.t('errUnsupportedBundleUrl', { lng: localeRef.current }));
        }
        const verified = await singletons.bundleLoader.loadVerifiedBundle(
          manifest,
          manifestBaseUrl,
        );
        const liveContainer = paneContainersRef.current.get(paneId);
        if (
          seq !== mountSeqByPaneRef.current.get(paneId) ||
          !liveContainer ||
          ds !== dataSourceRef.current
        )
          return;
        ({ rootId, selId } = readNavigation(revision, rootId, selId));

        const wrapperEl = document.createElement('div');
        wrapperEl.className = 'h-full w-full';
        liveContainer.appendChild(wrapperEl);
        createdWrapper = wrapperEl;

        const slot = { paneId, key: paneKey };
        const isActiveEntry = () =>
          activePaneKeysRef.current.get(slot.paneId) === slot.key &&
          panePoolRef.current.get(slot.key)?.session === session;

        const session = new PaneSession({
          paneId,
          container: wrapperEl,
          dataSource: ds,
          locale: localeRef.current,
          theme: effectiveThemeRef.current,
          rootPersonId: rootId,
          selectedPersonId: selId,
          settings: mountSettings,
          pluginState: mountPluginState,
          mediaProxy: singletons.mediaProxy,
          queryCache: singletons.queryCache,
          allowLocalHttpNetworkAccess: allowLocalHttpNet,
          ...(windowOpener ? { windowOpener } : {}),
          callbacks: {
            onStateChange: (st, err) => {
              if (!isActiveEntry()) return;
              updatePaneRecord(slot.paneId, (rec) => ({
                ...rec,
                paneState: st,
                paneError: err ?? (st === 'ready' ? null : rec.paneError),
              }));
            },
            onReady: (ready) => {
              const entry = panePoolRef.current.get(slot.key);
              if (entry && entry.session === session) {
                entry.settingsSchema = ready.settingsSchema;
                entry.supportedExports = ready.supportedExports;
              }
              if (!isActiveEntry()) return;
              updatePaneRecord(slot.paneId, (rec) => ({
                ...rec,
                settingsSchema: ready.settingsSchema,
                supportedExports: ready.supportedExports,
              }));
            },
            onSelectPerson: (pid) => {
              if (!isActiveEntry()) return;
              focusPane(slot.paneId);
              broadcastSelectedPerson(pid, slot.paneId);
            },
            onRequestRootPerson: (pid) => {
              if (!isActiveEntry()) return;
              focusPane(slot.paneId);
              broadcastRootPerson(pid, true);
            },
            onUpdatePluginState: (ps) => {
              const entry = panePoolRef.current.get(slot.key);
              if (entry && entry.session === session) {
                entry.pluginState = ps;
              }
              if (!isActiveEntry()) return;
              updatePaneRecord(slot.paneId, (rec) => ({ ...rec, pluginState: ps }));
            },
            onUpdateSettingsSchema: (sc) => {
              const entry = panePoolRef.current.get(slot.key);
              if (entry && entry.session === session) {
                entry.settingsSchema = sc;
              }
              if (!isActiveEntry()) return;
              updatePaneRecord(slot.paneId, (rec) => ({ ...rec, settingsSchema: sc }));
            },
            onPopupBlocked: (info) => {
              if (!isActiveEntry()) return;
              setPopupToast(info);
            },
            onFatalError: (err) => {
              if (!isActiveEntry()) return;
              updatePaneRecord(slot.paneId, (rec) => ({ ...rec, paneError: err.message }));
            },
            onHostShortcut: (shortcut) => {
              if (!isActiveEntry()) return;
              onHostShortcutRef.current?.(shortcut);
            },
            onSubgraphLoaded: (people) => {
              const entry = panePoolRef.current.get(slot.key);
              if (!isActiveEntry() || !entry || entry.dataSource !== dataSourceRef.current) return;
              singletons.searchEngine.upsert(
                people.map((p) => ({ ...p, source: 'local' as const })),
              );
            },
          },
        });

        createdEntry = {
          key: paneKey,
          paneId,
          slotRef: slot,
          pluginParam: meta.pluginParam,
          wrapperEl,
          session,
          cancelExport: () => cancelPaneExport(slot.paneId),
          manifest,
          manifestBaseUrl,
          identity: meta.identity,
          isCustom: meta.isCustom,
          dataSource: ds,
          settingsSchema: null,
          supportedExports: [],
          locale: localeRef.current,
          theme: effectiveThemeRef.current,
          rootPersonId: rootId,
          selectedPersonId: selId,
          settings: { ...mountSettings },
          pluginState: mountPluginState,
        };
        panePoolRef.current.set(paneKey, createdEntry);
        enforceWarmPoolLimit();
        setVisiblePaneWrapperForPane(paneId, wrapperEl);

        await session.mountBundle(verified);
        if (seq !== mountSeqByPaneRef.current.get(slot.paneId)) {
          if (panePoolRef.current.get(slot.key) === createdEntry) evictWarmPane(slot.key);
        } else {
          trackPluginLoad(
            meta.isCustom ? 'custom' : manifest.id,
            wasBundleCached ? 'cached' : 'fetched',
          );
        }
      } catch (err) {
        if (createdEntry) {
          if (panePoolRef.current.get(createdEntry.key) === createdEntry) {
            evictWarmPane(createdEntry.key);
          }
        } else {
          createdWrapper?.remove();
        }
        const targetPaneId = createdEntry?.paneId ?? paneId;
        if (seq !== mountSeqByPaneRef.current.get(targetPaneId) || ds !== dataSourceRef.current)
          return;
        const msg = err instanceof Error ? err.message : String(err);
        updatePaneRecord(targetPaneId, (rec) => ({
          ...rec,
          paneState: 'error',
          paneError: msg,
        }));
      }
    },
    [
      activePaneKeysRef,
      allowLocalHttpNet,
      broadcastRootPerson,
      broadcastSelectedPerson,
      cancelPaneExport,
      currentDatasetScope,
      navigationRevisionRef,
      readNavigation,
      windowOpener,
      dataSourceRef,
      destroyDevPane,
      effectiveThemeRef,
      enforceWarmPoolLimit,
      evictWarmPane,
      focusPane,
      localeRef,
      mountSeqByPaneRef,
      paneContainersRef,
      panePoolRef,
      setPopupToast,
      setVisiblePaneWrapperForPane,
      singletons,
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
      revision = navigationRevisionRef.current,
    ) => {
      // Increment sequence synchronously BEFORE awaiting container so concurrent mounts cannot race.
      const seq = (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1;
      mountSeqByPaneRef.current.set(paneId, seq);

      const container = await waitForPaneContainer(paneId);
      if (
        !container ||
        seq !== mountSeqByPaneRef.current.get(paneId) ||
        ds !== dataSourceRef.current
      )
        return;
      cancelPaneExport(paneId);

      updatePaneRecord(paneId, (rec) => ({
        ...rec,
        devModeUrl: localhostUrl,
        paneState: 'booting',
        paneError: null,
        pendingManifestFetchUrl: null,
        settingsSchema: null,
        supportedExports: [],
      }));

      let createdSession: PaneSession | null = null;
      let createdWrapper: HTMLDivElement | null = null;
      try {
        setVisiblePaneWrapperForPane(paneId, null);
        activePaneKeysRef.current.delete(paneId);
        destroyDevPane(paneId);

        const wrapperEl = document.createElement('div');
        wrapperEl.className = 'h-full w-full';
        container.appendChild(wrapperEl);
        createdWrapper = wrapperEl;

        const rec = panesByIdRef.current[paneId];
        const ids = readNavigation(revision, rId, sId);
        const session = new PaneSession({
          paneId,
          container: wrapperEl,
          dataSource: ds,
          locale: localeRef.current,
          theme: effectiveThemeRef.current,
          rootPersonId: ids.rootId,
          selectedPersonId: ids.selId,
          settings: rec?.settings ?? {},
          pluginState: rec?.pluginState ?? null,
          mediaProxy: singletons.mediaProxy,
          queryCache: singletons.queryCache,
          ...(windowOpener ? { windowOpener } : {}),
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
            onHostShortcut: (shortcut) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
              onHostShortcutRef.current?.(shortcut);
            },
            onSubgraphLoaded: (people) => {
              if (seq !== mountSeqByPaneRef.current.get(paneId) || dataSourceRef.current !== ds) {
                return;
              }
              singletons.searchEngine.upsert(
                people.map((p) => ({ ...p, source: 'local' as const })),
              );
            },
          },
        });
        createdSession = session;
        devSessionsRef.current.set(paneId, {
          paneId,
          url: localhostUrl,
          session,
          wrapperEl,
          cancelExport: () => cancelPaneExport(paneId),
        });
        await session.mountDevMode({
          url: localhostUrl,
          supportedFormats: ['simple', 'hub', 'gedcom', 'wikitree'],
        });
        if (seq !== mountSeqByPaneRef.current.get(paneId)) {
          session.destroy();
          wrapperEl.remove();
          if (devSessionsRef.current.get(paneId)?.session === session) {
            devSessionsRef.current.delete(paneId);
          }
        }
      } catch (err) {
        if (createdSession) {
          createdSession.destroy();
          if (devSessionsRef.current.get(paneId)?.session === createdSession) {
            devSessionsRef.current.delete(paneId);
          }
        }
        createdWrapper?.remove();
        if (seq !== mountSeqByPaneRef.current.get(paneId)) return;
        updatePaneRecord(paneId, (prev) => ({
          ...prev,
          paneState: 'error',
          paneError: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    [
      activePaneKeysRef,
      broadcastRootPerson,
      broadcastSelectedPerson,
      cancelPaneExport,
      navigationRevisionRef,
      readNavigation,
      windowOpener,
      dataSourceRef,
      destroyDevPane,
      devSessionsRef,
      effectiveThemeRef,
      focusPane,
      localeRef,
      mountSeqByPaneRef,
      panesByIdRef,
      setPopupToast,
      setVisiblePaneWrapperForPane,
      singletons,
      updatePaneRecord,
      waitForPaneContainer,
    ],
  );

  const activateApprovedPlugin = useCallback(
    async (
      paneId: PaneId,
      manifest: PluginManifest,
      options: ActivationOptions,
      overrideSource?: SourceSnapshot,
    ) => {
      const ds = overrideSource?.ds ?? dataSourceRef.current;
      if (ds !== dataSourceRef.current) return;
      resolveSeqByPaneRef.current.set(paneId, (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1);
      // Both direct picks and gate approvals must replace a previous resolution target.
      lastPluginTargetByPaneRef.current.set(paneId, {
        pluginParam: options.pluginParam,
        pluginsList: registryPluginsRef.current,
        activation: { manifest, options: { ...options, pushHistory: false } },
      });
      settingsByPanePluginRef.current[`${paneId}::${options.pluginParam}`] = options.settings;
      if (isCustomManifestUrl(options.pluginParam) && options.saveToCatalog !== false) {
        upsertCustomPlugin(manifest, options.pluginParam);
      }
      pendingManifestFetchTargetsRef.current.delete(paneId);

      if (options.pushHistory && dataSourceRef.current) {
        pendingHistoryPushRef.current = true;
      }

      updatePaneRecord(paneId, (rec) => ({
        ...rec,
        pluginParam: options.pluginParam,
        pendingManifestFetchUrl: null,
        settings: options.settings,
        pluginState: options.pluginState,
      }));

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
            explicitPluginState: options.explicitPluginState,
          },
          overrideSource?.navigationRevision,
        );
      }
    },
    [
      dataSourceRef,
      lastPluginTargetByPaneRef,
      registryPluginsRef,
      resolveSeqByPaneRef,
      settingsByPanePluginRef,
      mountVerifiedPluginForPane,
      pendingHistoryPushRef,
      rootPersonIdRef,
      selectedPersonIdRef,
      updatePaneRecord,
      upsertCustomPlugin,
    ],
  );

  // Request loading a plugin into a pane — NEVER destroys active session until SecurityGate is approved!
  const requestPluginActivationForPane = useCallback(
    async (
      paneId: PaneId,
      manifest: PluginManifest,
      options: ActivationOptions,
      overrideSource?: SourceSnapshot,
    ) => {
      if (overrideSource && overrideSource.ds !== dataSourceRef.current) return;
      if (overrideSource && overrideSource.navigationRevision === undefined) {
        overrideSource = { ...overrideSource, navigationRevision: navigationRevisionRef.current };
      }
      const datasetScope = currentDatasetScope();
      if (
        !hasPluginApproval(manifest, {
          identity: options.identity,
          isCustom: options.isCustom,
          datasetScope,
        })
      ) {
        const ds = overrideSource?.ds ?? dataSourceRef.current;
        const datasetLabel = ds?.getSourceInfo?.().label;
        const normalizedTitle = manifest.title.trim().toLowerCase();
        const curatedMatch = options.isCustom
          ? registryPluginsRef.current.find(
              (p) =>
                p.curated &&
                (p.id === manifest.id || p.title.trim().toLowerCase() === normalizedTitle),
            )
          : undefined;
        const isDirectManifest =
          !options.registryUrl && isCustomManifestUrl(options.manifestBaseUrl);
        setPendingGateQueue((prev) => [
          ...prev.filter((item) => item.targetPaneId !== paneId),
          {
            targetPaneId: paneId,
            request: {
              manifest,
              manifestBaseUrl: options.manifestBaseUrl,
              identity: options.identity,
              isCustom: options.isCustom,
              ...(options.registryUrl ? { registryUrl: options.registryUrl } : {}),
              ...(isDirectManifest ? { manifestUrl: options.manifestBaseUrl } : {}),
              ...(curatedMatch
                ? { collidesWithCurated: `${curatedMatch.title} (${curatedMatch.id})` }
                : {}),
              ...(datasetLabel ? { datasetLabel } : {}),
              ...(datasetScope ? { datasetScope } : {}),
              ...(options.defaultRemember !== undefined
                ? { defaultRemember: options.defaultRemember }
                : {}),
            },
            pluginParam: options.pluginParam,
            settings: options.settings,
            pluginState: options.pluginState,
            explicitPluginState: options.explicitPluginState,
            overrideSource,
          },
        ]);
        return;
      }

      setPendingGateQueue((prev) => prev.filter((item) => item.targetPaneId !== paneId));
      await activateApprovedPlugin(paneId, manifest, options, overrideSource);
    },
    [
      activateApprovedPlugin,
      currentDatasetScope,
      dataSourceRef,
      navigationRevisionRef,
      registryPluginsRef,
    ],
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
        /** Pause for user confirmation before contacting an unfamiliar cross-origin manifest URL. */
        requireFetchConfirm?: boolean;
        /** When true, default SecurityGateModal's "Remember" checkbox to unchecked. */
        fromUrl?: boolean;
      },
    ) => {
      const resolveSeq = (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1;
      resolveSeqByPaneRef.current.set(paneId, resolveSeq);
      const source = options?.overrideSource?.ds ?? dataSourceRef.current;
      const isCurrent = () =>
        resolveSeq === resolveSeqByPaneRef.current.get(paneId) && source === dataSourceRef.current;
      if (!isCurrent()) return;
      const overrideSource = options?.overrideSource && {
        ...options.overrideSource,
        navigationRevision: navigationRevisionRef.current,
      };
      const rememberFailure = () =>
        lastPluginTargetByPaneRef.current.set(paneId, {
          pluginParam,
          pluginsList,
          settings: options?.settings,
          pluginState: options?.pluginState,
        });
      const remembered = settingsByPanePluginRef.current[`${paneId}::${pluginParam}`];
      const targetSettings = options?.settings ?? remembered ?? {};
      const targetPluginState = options?.pluginState ?? null;

      if (isCustomManifestUrl(pluginParam)) {
        pendingManifestFetchTargetsRef.current.delete(paneId);
        if (!isAllowedPluginUrl(pluginParam, { allowLocalHttp: allowLocalHttpNet })) {
          rememberFailure();
          updatePaneRecord(paneId, (rec) => ({
            ...rec,
            paneState: 'error',
            paneError: i18n.t('errUnsupportedManifestUrl', { lng: localeRef.current }),
            pendingManifestFetchUrl: null,
          }));
          return;
        }
        const isSavedCustom = allPluginsRef.current.some(
          (p) => p.customManifestUrl === pluginParam,
        );
        if (
          options?.requireFetchConfirm &&
          !isSavedCustom &&
          !isSameOriginUrl(pluginParam) &&
          !confirmedManifestUrlsRef.current.has(pluginParam)
        ) {
          pendingManifestFetchTargetsRef.current.set(paneId, {
            pluginParam,
            pluginsList,
            options: {
              overrideSource: options.overrideSource,
              settings: options.settings,
              pluginState: options.pluginState,
              pushHistory: options.pushHistory,
              fromUrl: options.fromUrl,
            },
          });
          updatePaneRecord(paneId, (rec) => ({
            ...rec,
            pluginParam,
            paneState: 'idle',
            paneError: null,
            pendingManifestFetchUrl: pluginParam,
          }));
          return;
        }
        updatePaneRecord(paneId, (rec) =>
          rec.pendingManifestFetchUrl ? { ...rec, pendingManifestFetchUrl: null } : rec,
        );
        try {
          const manifest = await singletons.bundleLoader.fetchManifest(pluginParam);
          if (!isCurrent()) return;
          if (
            !isAllowedBundleUrl(manifest.bundleUrl, pluginParam, {
              allowLocalHttp: allowLocalHttpNet,
            })
          ) {
            rememberFailure();
            updatePaneRecord(paneId, (rec) => ({
              ...rec,
              paneState: 'error',
              paneError: i18n.t('errUnsupportedBundleUrl', { lng: localeRef.current }),
            }));
            return;
          }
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
              explicitPluginState: options?.pluginState !== undefined,
              pushHistory: options?.pushHistory,
              defaultRemember: !options?.fromUrl,
              saveToCatalog: isSavedCustom || !options?.fromUrl,
            },
            overrideSource,
          );
        } catch (err) {
          if (!isCurrent()) return;
          rememberFailure();
          updatePaneRecord(paneId, (rec) => ({
            ...rec,
            paneState: 'error',
            paneError: err instanceof Error ? err.message : String(err),
          }));
        }
        return;
      }

      pendingManifestFetchTargetsRef.current.delete(paneId);
      updatePaneRecord(paneId, (rec) =>
        rec.pendingManifestFetchUrl ? { ...rec, pendingManifestFetchUrl: null } : rec,
      );

      let effectivePlugins = pluginsList;
      if (effectivePlugins.length === 0 && registryLoadPromiseRef.current) {
        try {
          effectivePlugins = await registryLoadPromiseRef.current;
        } catch {
          // fall through to not-found error below
        }
      }
      if (!isCurrent()) return;

      const found = pluginParam
        ? effectivePlugins.find((p) => p.id === pluginParam)
        : effectivePlugins[0];
      if (!found) {
        rememberFailure();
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
          identity: pluginApprovalIdentity(found),
          isCustom: !found.curated,
          registryUrl: pluginRegistrySourceUrl(found),
          pluginParam: found.id,
          settings: targetSettings,
          pluginState: targetPluginState,
          explicitPluginState: options?.pluginState !== undefined,
          pushHistory: options?.pushHistory,
          defaultRemember: !options?.fromUrl,
        },
        overrideSource,
      );
    },
    [
      allPluginsRef,
      allowLocalHttpNet,
      dataSourceRef,
      lastPluginTargetByPaneRef,
      localeRef,
      navigationRevisionRef,
      registryLoadPromiseRef,
      requestPluginActivationForPane,
      resolveSeqByPaneRef,
      settingsByPanePluginRef,
      singletons,
      updatePaneRecord,
    ],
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
      options?: { requireFetchConfirm?: boolean; fromUrl?: boolean },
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
            !hasExplicitLayoutOrPlugin
          ) {
            pluginParam = pickDefaultPluginForSlot(idx, pluginsList, used);
          }
          used.push(pluginParam);
          return resolveAndRequestPluginForPane(paneId, pluginParam, pluginsList, {
            overrideSource: { ds, rootId, selId },
            settings: explicit?.settings ?? existing?.settings,
            pluginState:
              explicit?.pluginState !== undefined
                ? explicit.pluginState
                : (existing?.pluginState ?? null),
            requireFetchConfirm: options?.requireFetchConfirm,
            fromUrl: options?.fromUrl,
          });
        }),
      );
    },
    [hasExplicitLayoutOrPlugin, layoutRef, panesByIdRef, resolveAndRequestPluginForPane],
  );

  const findPreApprovedFallbackPlugin = useCallback((): RegistryPluginEntry | undefined => {
    const plugins = registryPluginsRef.current;
    const datasetScope = currentDatasetScope();
    const isApproved = (p: RegistryPluginEntry) =>
      hasPluginApproval(extractPluginManifest(p), {
        identity: pluginApprovalIdentity(p),
        isCustom: !p.curated,
        datasetScope,
      });
    const topola = plugins.find((p) => p.id === 'topola-oaks');
    if (topola && isApproved(topola)) return topola;
    return plugins.find(isApproved);
  }, [currentDatasetScope, registryPluginsRef]);

  const fallbackOrReturnToLoader = useCallback(
    (paneId: PaneId) => {
      const hasSession = Boolean(getActiveSessionForPane(paneId));
      if (hasSession) return;
      // Only auto-fallback to a plugin that is already approved so canceling never re-opens SecurityGateModal in a loop.
      const fallback = findPreApprovedFallbackPlugin();
      if (dataSourceRef.current && fallback) {
        void requestPluginActivationForPane(paneId, extractPluginManifest(fallback), {
          manifestBaseUrl: fallback.manifestBaseUrl,
          identity: pluginApprovalIdentity(fallback),
          isCustom: !fallback.curated,
          registryUrl: pluginRegistrySourceUrl(fallback),
          pluginParam: fallback.id,
          settings: settingsByPanePluginRef.current[`${paneId}::${fallback.id}`] ?? {},
          pluginState: null,
        });
      } else if (!embed && !isStaticMode && getAllActivePaneSessions().length === 0) {
        onBackToDataLoader();
      }
    },
    [
      dataSourceRef,
      embed,
      findPreApprovedFallbackPlugin,
      getActiveSessionForPane,
      getAllActivePaneSessions,
      isStaticMode,
      onBackToDataLoader,
      requestPluginActivationForPane,
      settingsByPanePluginRef,
    ],
  );

  const handleConfirmManifestFetch = useCallback(
    (paneId: PaneId) => {
      const target = pendingManifestFetchTargetsRef.current.get(paneId);
      pendingManifestFetchTargetsRef.current.delete(paneId);
      if (!target) return;
      confirmedManifestUrlsRef.current.add(target.pluginParam);
      updatePaneRecord(paneId, (rec) => ({ ...rec, pendingManifestFetchUrl: null }));
      void resolveAndRequestPluginForPane(paneId, target.pluginParam, target.pluginsList, {
        ...target.options,
        requireFetchConfirm: false,
        fromUrl: target.options?.fromUrl ?? true,
      });
    },
    [resolveAndRequestPluginForPane, updatePaneRecord],
  );

  const handleCancelManifestFetch = useCallback(
    (paneId: PaneId) => {
      pendingManifestFetchTargetsRef.current.delete(paneId);
      updatePaneRecord(paneId, (rec) => ({ ...rec, pendingManifestFetchUrl: null }));
      fallbackOrReturnToLoader(paneId);
    },
    [fallbackOrReturnToLoader, updatePaneRecord],
  );

  const handleApproveGate = useCallback(
    (req: PendingGateRequest, options?: { remember: boolean }) => {
      const remember = options?.remember ?? req.defaultRemember ?? true;
      const updated = recordPluginApproval(req.manifest, {
        identity: req.identity,
        isCustom: req.isCustom,
        datasetScope: req.datasetScope,
        persist: remember,
        ...(req.registryUrl ? { registryUrl: req.registryUrl } : {}),
      });
      setApprovals(updated);
      const ctx = pendingGateCtx;
      setPendingGateQueue((prev) => prev.slice(1));
      if (!ctx) return;

      void activateApprovedPlugin(
        ctx.targetPaneId,
        req.manifest,
        {
          manifestBaseUrl: req.manifestBaseUrl,
          identity: req.identity,
          isCustom: req.isCustom,
          ...(req.registryUrl ? { registryUrl: req.registryUrl } : {}),
          pluginParam: ctx.pluginParam,
          settings: ctx.settings,
          pluginState: ctx.pluginState,
          explicitPluginState: ctx.explicitPluginState,
          pushHistory: true,
          saveToCatalog: remember,
        },
        ctx.overrideSource,
      );
    },
    [activateApprovedPlugin, pendingGateCtx],
  );

  const handleCancelGate = useCallback(() => {
    const ctx = pendingGateCtx;
    setPendingGateQueue((prev) => prev.slice(1));
    if (!ctx) return;
    fallbackOrReturnToLoader(ctx.targetPaneId);
  }, [fallbackOrReturnToLoader, pendingGateCtx]);

  const handleEvictRevokedActivePanes = useCallback(
    (evictedPaneIds: PaneId[]) => {
      if (evictedPaneIds.length === 0) return;
      const fallback = findPreApprovedFallbackPlugin();
      for (const paneId of evictedPaneIds) {
        mountSeqByPaneRef.current.set(paneId, (mountSeqByPaneRef.current.get(paneId) ?? 0) + 1);
        resolveSeqByPaneRef.current.set(paneId, (resolveSeqByPaneRef.current.get(paneId) ?? 0) + 1);
        updatePaneRecord(paneId, (rec) => ({
          ...rec,
          manifest: null,
          paneState: 'idle',
          paneError: null,
          settingsSchema: null,
          supportedExports: [],
        }));
        if (dataSourceRef.current && fallback) {
          void requestPluginActivationForPane(paneId, extractPluginManifest(fallback), {
            manifestBaseUrl: fallback.manifestBaseUrl,
            identity: pluginApprovalIdentity(fallback),
            isCustom: !fallback.curated,
            registryUrl: pluginRegistrySourceUrl(fallback),
            pluginParam: fallback.id,
            settings: settingsByPanePluginRef.current[`${paneId}::${fallback.id}`] ?? {},
            pluginState: null,
          });
        }
      }
    },
    [
      dataSourceRef,
      findPreApprovedFallbackPlugin,
      mountSeqByPaneRef,
      requestPluginActivationForPane,
      resolveSeqByPaneRef,
      settingsByPanePluginRef,
      updatePaneRecord,
    ],
  );

  const handleRevokeApproval = useCallback(
    (key: string) => {
      setApprovals(revokePluginApproval(key));
      const evicted = evictUnapprovedPanes(currentDatasetScope());
      handleEvictRevokedActivePanes(evicted);
    },
    [currentDatasetScope, evictUnapprovedPanes, handleEvictRevokedActivePanes],
  );

  const handleClearApprovals = useCallback(() => {
    setApprovals(clearAllPluginApprovals());
    const evicted = evictUnapprovedPanes(currentDatasetScope());
    handleEvictRevokedActivePanes(evicted);
  }, [currentDatasetScope, evictUnapprovedPanes, handleEvictRevokedActivePanes]);

  const handleExport = useCallback(
    async (paneId: PaneId, format: ExportFormat, options?: ExportOptions) => {
      const session = getActiveSessionForPane(paneId);
      if (!session) return;
      if (exportingPanesRef.current.has(paneId)) return;
      const operation = new AbortController();
      exportingPanesRef.current.set(paneId, operation);
      const ownsExport = () =>
        exportingPanesRef.current.get(paneId) === operation &&
        getActiveSessionForPane(paneId) === session;
      setExportingByPane((prev) => ({ ...prev, [paneId]: format }));
      setWorkspaceToastError(null);
      try {
        const result = await session.export(format, options, {
          signal: operation.signal,
          timeoutMs: exportTimeoutMs,
        });
        // Guard against stale exports resolving after the user switched plugins or datasets.
        if (!ownsExport()) return;
        if (format === 'print-html') {
          const html =
            typeof result.data === 'string' ? result.data : new TextDecoder().decode(result.data);
          await printIsolatedHtml(html);
        } else {
          const { blob, filename } = exportResultToBlob(format, result);
          triggerBlobDownload(blob, filename);
        }
      } catch (err) {
        if (!ownsExport()) return;
        const msg = err instanceof Error ? err.message : String(err);
        setWorkspaceToastError(`${i18n.t('errExportFailed', { lng: localeRef.current })}: ${msg}`);
      } finally {
        if (exportingPanesRef.current.get(paneId) === operation) {
          exportingPanesRef.current.delete(paneId);
          setExportingByPane((prev) => ({ ...prev, [paneId]: null }));
        }
      }
    },
    [exportTimeoutMs, getActiveSessionForPane, localeRef, setWorkspaceToastError],
  );

  const handleReloadPane = useCallback(
    (paneId: PaneId) => {
      const session = getActiveSessionForPane(paneId);
      const lastTarget = lastPluginTargetByPaneRef.current.get(paneId);
      // Resolution can fail while the previous session is still on screen.
      if (
        lastTarget &&
        !lastTarget.activation &&
        panesByIdRef.current[paneId]?.paneState === 'error' &&
        (registryPluginsRef.current.length > 0 || isCustomManifestUrl(lastTarget.pluginParam))
      ) {
        void resolveAndRequestPluginForPane(
          paneId,
          lastTarget.pluginParam,
          registryPluginsRef.current,
          {
            settings: lastTarget.settings,
            pluginState: lastTarget.pluginState,
          },
        );
        return;
      }
      cancelPaneExport(paneId);
      if (session) {
        void session.reload().catch((err: unknown) => {
          if (getActiveSessionForPane(paneId) !== session) return;
          const msg = err instanceof Error ? err.message : String(err);
          updatePaneRecord(paneId, (rec) => ({
            ...rec,
            paneState: 'error',
            paneError: msg,
          }));
        });
        return;
      }
      if (lastTarget?.activation) {
        const { manifest, options } = lastTarget.activation;
        void requestPluginActivationForPane(paneId, manifest, options);
        return;
      }
      if (registryPluginsRef.current.length === 0) {
        updatePaneRecord(paneId, (rec) => ({ ...rec, paneState: 'idle', paneError: null }));
        onBootstrapRetry();
        return;
      }
      const param = panesByIdRef.current[paneId]?.pluginParam;
      if (dataSourceRef.current && param) {
        void resolveAndRequestPluginForPane(paneId, param, registryPluginsRef.current);
      }
    },
    [
      cancelPaneExport,
      requestPluginActivationForPane,
      dataSourceRef,
      getActiveSessionForPane,
      lastPluginTargetByPaneRef,
      onBootstrapRetry,
      panesByIdRef,
      registryPluginsRef,
      resolveAndRequestPluginForPane,
      updatePaneRecord,
    ],
  );

  return {
    pendingGateCtx,
    setPendingGateQueue,
    approvals,
    exportingByPane,
    mountVerifiedPluginForPane,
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
    cancelPaneExport,
    handleExport,
    handleReloadPane,
  };
}
