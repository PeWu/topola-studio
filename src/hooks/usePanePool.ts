import type {
  ExportFormat,
  PluginManifest,
  PluginState,
  SettingsSchema,
  SettingsValues,
  ThemeMode,
} from '@oaksjs/plugin/types';
import type { DataSource, PaneSession, PaneSessionState } from '@oaksjs/shell';
import { useCallback, useRef, type MutableRefObject } from 'react';
import type { PendingGateRequest } from '../components/SecurityGateModal.js';
import type { StudioLocale } from '../i18n.js';
import { hasPluginApproval, type ApprovalDatasetScope } from '../lib/approvals.js';
import {
  DEFAULT_SLOT_PLUGINS,
  getLeafPaneIds,
  isMobileViewport,
  PRESET_PANE_IDS,
  type PaneId,
  type WorkspaceLayout,
} from '../lib/layout.js';
import type { StudioUrlState } from '../lib/url-state.js';

const MAX_WARM_PANES = 6;
const MOBILE_MAX_WARM_PANES = 3;

export interface PaneRecord {
  paneId: PaneId;
  pluginParam: string;
  manifest: PluginManifest | null;
  manifestBaseUrl: string;
  devModeUrl: string | null;
  paneState: PaneSessionState;
  paneError: string | null;
  pendingManifestFetchUrl: string | null;
  settings: SettingsValues;
  pluginState: PluginState;
  settingsSchema: SettingsSchema | null;
  supportedExports: ExportFormat[];
}

export interface WarmPaneEntry {
  key: string;
  paneId: PaneId;
  /** Mutable slot reference shared with live `PaneSession` callbacks so slot transfers stay coherent. */
  slotRef?: { paneId: PaneId; key: string };
  pluginParam: string;
  wrapperEl: HTMLDivElement;
  session: PaneSession;
  cancelExport?: () => void;
  manifest: PluginManifest;
  manifestBaseUrl: string;
  identity: string;
  isCustom: boolean;
  dataSource: DataSource;
  settingsSchema: SettingsSchema | null;
  supportedExports: ExportFormat[];
  locale: StudioLocale;
  theme: ThemeMode;
  rootPersonId: string | null;
  selectedPersonId: string | null;
  settings: SettingsValues;
  pluginState: PluginState;
}

export interface DevPaneEntry {
  cancelExport?: () => void;
  paneId: PaneId;
  url: string;
  session: PaneSession;
  wrapperEl: HTMLDivElement;
}

export interface SourceSnapshot {
  ds: DataSource;
  rootId: string | null;
  selId: string | null;
  navigationRevision?: number;
}

export interface PendingGateContext {
  targetPaneId: PaneId;
  request: PendingGateRequest;
  pluginParam: string;
  settings: SettingsValues;
  pluginState: PluginState;
  overrideSource?: SourceSnapshot;
  explicitPluginState?: boolean;
}

export function paneHasConfigurableSettings(rec: PaneRecord | undefined): boolean {
  return Boolean(
    rec?.settingsSchema && rec.settingsSchema.sections.some((sec) => sec.fields.length > 0),
  );
}

export function createPaneRecord(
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
    pendingManifestFetchUrl: null,
    settings,
    pluginState,
    settingsSchema: null,
    supportedExports: [],
  };
}

export function buildInitialPanesMap(url: StudioUrlState): Record<PaneId, PaneRecord> {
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

/** Manages warm LRU iframe pool, dev-mode sessions, and live DOM pane containers across multi-pane layouts. */
export function usePanePool(layoutRef: MutableRefObject<WorkspaceLayout>) {
  const paneContainersRef = useRef<Map<PaneId, HTMLDivElement>>(new Map());
  const panePoolRef = useRef<Map<string, WarmPaneEntry>>(new Map());
  const activePaneKeysRef = useRef<Map<PaneId, string>>(new Map());
  const devSessionsRef = useRef<Map<PaneId, DevPaneEntry>>(new Map());
  const mountSeqByPaneRef = useRef<Map<PaneId, number>>(new Map());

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
  }, [layoutRef]);

  const destroyDevPane = useCallback((paneId?: PaneId) => {
    if (paneId) {
      const dev = devSessionsRef.current.get(paneId);
      if (!dev) return;
      dev.cancelExport?.();
      dev.session.destroy();
      dev.wrapperEl.remove();
      devSessionsRef.current.delete(paneId);
      return;
    }
    for (const dev of devSessionsRef.current.values()) {
      dev.cancelExport?.();
      dev.session.destroy();
      dev.wrapperEl.remove();
    }
    devSessionsRef.current.clear();
  }, []);

  const evictWarmPane = useCallback((key: string) => {
    const entry = panePoolRef.current.get(key);
    if (!entry) return;
    panePoolRef.current.delete(key);
    if (activePaneKeysRef.current.get(entry.paneId) === key) {
      activePaneKeysRef.current.delete(entry.paneId);
      entry.cancelExport?.();
    }
    entry.session.destroy();
    entry.wrapperEl.remove();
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

  /**
   * Evicts all warm panes (active AND inactive) whose plugin no longer has approval.
   * Returns the list of active `PaneId`s that were evicted so the caller can fall back cleanly.
   */
  const evictUnapprovedPanes = useCallback(
    (datasetScope?: ApprovalDatasetScope): PaneId[] => {
      const evictedActivePaneIds: PaneId[] = [];
      for (const [key, entry] of Array.from(panePoolRef.current.entries())) {
        if (
          !hasPluginApproval(entry.manifest, {
            identity: entry.identity,
            isCustom: entry.isCustom,
            datasetScope,
          })
        ) {
          const wasActive = activePaneKeysRef.current.get(entry.paneId) === key;
          evictWarmPane(key);
          if (wasActive && !evictedActivePaneIds.includes(entry.paneId)) {
            evictedActivePaneIds.push(entry.paneId);
          }
        }
      }
      return evictedActivePaneIds;
    },
    [evictWarmPane],
  );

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
    const limit = isMobileViewport() ? MOBILE_MAX_WARM_PANES : MAX_WARM_PANES;
    while (panePoolRef.current.size > limit) {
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

  const transferWarmPaneSlot = useCallback(
    (oldPaneId: PaneId, newPaneId: PaneId): WarmPaneEntry | null => {
      if (oldPaneId === newPaneId) {
        const key = activePaneKeysRef.current.get(oldPaneId);
        return key ? (panePoolRef.current.get(key) ?? null) : null;
      }
      const oldKey = activePaneKeysRef.current.get(oldPaneId);
      if (!oldKey) return null;
      const entry = panePoolRef.current.get(oldKey);
      if (!entry || entry.session.currentState !== 'ready' || !entry.wrapperEl.isConnected) {
        return null;
      }
      const targetContainer = paneContainersRef.current.get(newPaneId) as
        (HTMLDivElement & { moveBefore?: (node: Node, child: Node | null) => void }) | undefined;
      // Only re-parent live iframes when the browser supports atomic `moveBefore`, which
      // preserves the iframe browsing context and live MessagePort without reloading.
      if (!targetContainer || typeof targetContainer.moveBefore !== 'function') {
        return null;
      }

      const newKey = `${newPaneId}::${entry.pluginParam}::${entry.manifest.sha256}`;
      const existingAtTarget = panePoolRef.current.get(newKey);
      if (existingAtTarget && existingAtTarget !== entry) {
        evictWarmPane(newKey);
      }

      try {
        targetContainer.moveBefore(entry.wrapperEl, null);
      } catch {
        return null;
      }

      panePoolRef.current.delete(oldKey);
      activePaneKeysRef.current.delete(oldPaneId);

      entry.paneId = newPaneId;
      entry.key = newKey;
      if (entry.slotRef) {
        entry.slotRef.paneId = newPaneId;
        entry.slotRef.key = newKey;
      }
      panePoolRef.current.set(newKey, entry);
      activePaneKeysRef.current.set(newPaneId, newKey);
      entry.wrapperEl.style.display = 'block';
      return entry;
    },
    [evictWarmPane],
  );

  return {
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
  };
}
