import type { PluginState, SettingsValues } from '@oaksjs/plugin/types';
import type { DataSource, PaneSession } from '@oaksjs/shell';
import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { i18n, type StudioLocale } from '../i18n.js';
import {
  createWorkspaceLayout,
  DEFAULT_SLOT_PLUGINS,
  PRESET_PANE_IDS,
  type PaneId,
  type WorkspaceLayout,
} from '../lib/layout.js';
import { rememberDatasetRootPerson, sourceSpecKey } from '../lib/recent-datasets.js';
import type { RegistryPluginEntry } from '../lib/registry.js';
import { isCustomManifestUrl, parseStudioUrl, type SourceSpec } from '../lib/url-state.js';
import type { ActivateSourceResult } from './useDatasetLoader.js';
import { buildInitialPanesMap, type PaneRecord, type WarmPaneEntry } from './usePanePool.js';

interface UsePopStateSyncOptions {
  navigationRevisionRef: MutableRefObject<number>;
  cancelSourceLoad: () => void;
  pendingHistoryPushRef: MutableRefObject<boolean>;
  syncUrl: (push: boolean) => void;
  isStaticMode: boolean;
  staticGedcomUrl: string | null;
  popStateSeqRef: MutableRefObject<number>;
  skipHistoryPushRef: MutableRefObject<boolean>;
  localeRef: MutableRefObject<StudioLocale>;
  setLocale: Dispatch<SetStateAction<StudioLocale>>;
  layoutRef: MutableRefObject<WorkspaceLayout>;
  setLayout: Dispatch<SetStateAction<WorkspaceLayout>>;
  dataSourceRef: MutableRefObject<DataSource | null>;
  sourceSpecRef: MutableRefObject<SourceSpec>;
  rootPersonIdRef: MutableRefObject<string | null>;
  setRootPersonId: Dispatch<SetStateAction<string | null>>;
  selectedPersonIdRef: MutableRefObject<string | null>;
  setSelectedPersonId: Dispatch<SetStateAction<string | null>>;
  panesByIdRef: MutableRefObject<Record<PaneId, PaneRecord>>;
  registryPluginsRef: MutableRefObject<RegistryPluginEntry[]>;
  settingsByPanePluginRef: MutableRefObject<Record<string, SettingsValues>>;
  activePaneKeysRef: MutableRefObject<Map<PaneId, string>>;
  panePoolRef: MutableRefObject<Map<string, WarmPaneEntry>>;
  mountSeqByPaneRef: MutableRefObject<Map<PaneId, number>>;
  resolveSeqByPaneRef: MutableRefObject<Map<PaneId, number>>;
  getActiveSessionForPane: (paneId: PaneId) => PaneSession | null;
  getAllActivePaneSessions: () => Array<{
    paneId: PaneId;
    session: PaneSession;
    entry?: WarmPaneEntry;
  }>;
  clearWarmPool: (exceptKeys?: Set<string>) => void;
  evictWarmPane: (key: string) => void;
  evictWarmPanesForPane: (paneId: PaneId) => void;
  destroyDevPane: (paneId?: PaneId) => void;
  resetWorkspaceForEmpty: (nextPanesOverride?: Record<PaneId, PaneRecord>) => void;
  activateSourceSpec: (
    spec: SourceSpec,
    preferredRoot?: string | null,
    preferredSelected?: string | null,
    options?: { openLoaderOnError?: boolean },
  ) => Promise<ActivateSourceResult | null>;
  mountVisiblePanes: (
    ds: DataSource,
    rootId: string | null,
    selId: string | null,
    pluginsList: RegistryPluginEntry[],
    explicitPanes?: Record<
      PaneId,
      { pluginParam: string; settings?: SettingsValues; pluginState?: PluginState }
    >,
    options?: { requireFetchConfirm?: boolean; fromUrl?: boolean },
  ) => Promise<void>;
  resolveAndRequestPluginForPane: (
    paneId: PaneId,
    pluginParam: string,
    pluginsList: RegistryPluginEntry[],
    options?: {
      settings?: SettingsValues;
      pluginState?: PluginState;
      requireFetchConfirm?: boolean;
      fromUrl?: boolean;
    },
  ) => Promise<void>;
  updatePaneRecord: (paneId: PaneId, updater: (prev: PaneRecord) => PaneRecord) => void;
}

/** Restores locale, layout, dataset, per-pane settings, and pluginState on browser Back/Forward (`popstate`). */
export function usePopStateSync({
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
}: UsePopStateSyncOptions) {
  useEffect(() => {
    const onPopState = () => {
      const popSeq = ++popStateSeqRef.current;
      // A same-source Forward also invalidates a still pending Back activation.
      cancelSourceLoad();
      pendingHistoryPushRef.current = false;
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

      const applyPresentation = () => {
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
      };

      if (shouldBeEmpty) {
        applyPresentation();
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
        const pluginParam = parsed.panes[idx] ?? DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks';
        const nextSettings = parsed.paneSettings[paneId] ?? {};

        explicitPanes[paneId] = {
          pluginParam,
          settings: nextSettings,
          pluginState: parsed.paneStates[paneId] ?? null,
        };
      });

      const commitPresentation = () => {
        applyPresentation();
        for (const [paneId, target] of Object.entries(explicitPanes)) {
          settingsByPanePluginRef.current[`${paneId}::${target.pluginParam}`] =
            target.settings ?? {};
        }
      };
      if (sourceChanged) {
        void (async () => {
          try {
            const res = await activateSourceSpec(
              parsed.source,
              parsed.rootPersonId,
              parsed.selectedPersonId,
              { openLoaderOnError: true },
            );
            if (popSeq !== popStateSeqRef.current) return;
            if (!res) {
              // Leave the working layout intact and display the loader error.
              finishPopState();
              if (dataSourceRef.current) syncUrl(false);
              return;
            }
            commitPresentation();
            clearWarmPool();
            destroyDevPane();
            activePaneKeysRef.current.clear();
            await mountVisiblePanes(
              res.ds,
              res.nextRoot,
              res.nextSelected,
              registryPluginsRef.current,
              explicitPanes,
              { requireFetchConfirm: true, fromUrl: true },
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
            commitPresentation();
            const targetSelected = parsed.selectedPersonId ?? targetRoot;
            navigationRevisionRef.current++;
            setRootPersonId(targetRoot);
            rootPersonIdRef.current = targetRoot;
            if (!isStaticMode && !parsed.embed) {
              rememberDatasetRootPerson(sourceSpecRef.current, targetRoot);
            }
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
                const nextSettings = target.settings ?? {};
                const targetPluginState = target.pluginState ?? null;
                const prevRec = panesByIdRef.current[paneId];
                const activeKey = activePaneKeysRef.current.get(paneId);
                const liveEntry = activeKey ? panePoolRef.current.get(activeKey) : undefined;
                const liveSession = getActiveSessionForPane(paneId);
                const pluginStateChanged =
                  JSON.stringify(liveEntry?.pluginState ?? prevRec?.pluginState ?? null) !==
                  JSON.stringify(targetPluginState);

                if (
                  liveSession &&
                  liveEntry?.wrapperEl.isConnected &&
                  prevRec?.pluginParam === target.pluginParam &&
                  !prevRec.devModeUrl &&
                  !pluginStateChanged
                ) {
                  liveEntry.settings = { ...nextSettings };
                  liveEntry.rootPersonId = targetRoot;
                  liveEntry.selectedPersonId = targetSelected;
                  liveSession.setSettings(nextSettings);
                  liveSession.setRootPerson(targetRoot);
                  liveSession.setSelectedPerson(targetSelected);
                  updatePaneRecord(paneId, (rec) => ({
                    ...rec,
                    settings: nextSettings,
                    pluginState: targetPluginState,
                  }));
                  return Promise.resolve();
                }

                if (pluginStateChanged && activeKey) {
                  evictWarmPane(activeKey);
                }

                return resolveAndRequestPluginForPane(
                  paneId,
                  target.pluginParam,
                  registryPluginsRef.current,
                  {
                    settings: nextSettings,
                    pluginState: targetPluginState,
                    requireFetchConfirm: true,
                    fromUrl: true,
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
    navigationRevisionRef,
    cancelSourceLoad,
    pendingHistoryPushRef,
    syncUrl,
    activePaneKeysRef,
    clearWarmPool,
    dataSourceRef,
    destroyDevPane,
    evictWarmPane,
    evictWarmPanesForPane,
    getActiveSessionForPane,
    getAllActivePaneSessions,
    isStaticMode,
    layoutRef,
    localeRef,
    mountSeqByPaneRef,
    mountVisiblePanes,
    panePoolRef,
    panesByIdRef,
    popStateSeqRef,
    registryPluginsRef,
    resetWorkspaceForEmpty,
    resolveAndRequestPluginForPane,
    resolveSeqByPaneRef,
    rootPersonIdRef,
    selectedPersonIdRef,
    setLayout,
    setLocale,
    setRootPersonId,
    setSelectedPersonId,
    settingsByPanePluginRef,
    skipHistoryPushRef,
    sourceSpecRef,
    staticGedcomUrl,
    updatePaneRecord,
  ]);
}
