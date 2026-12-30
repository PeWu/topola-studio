import type { PluginManifest } from '@oaksjs/plugin/types';
import type { DataSource, PaneSession } from '@oaksjs/shell';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkspaceLayout, type WorkspaceLayout } from '../../lib/layout.js';
import { parseStudioUrl } from '../../lib/url-state.js';
import {
  buildInitialPanesMap,
  createPaneRecord,
  paneHasConfigurableSettings,
  usePanePool,
  type WarmPaneEntry,
} from '../usePanePool.js';

function createHookInstance(layout: WorkspaceLayout) {
  let api!: ReturnType<typeof usePanePool>;
  const layoutRef = { current: layout };
  function Harness() {
    api = usePanePool(layoutRef);
    return null;
  }
  renderToStaticMarkup(createElement(Harness));
  return { api, layoutRef };
}

function makeFakeWarmEntry(
  key: string,
  paneId: string,
  overrides?: Partial<WarmPaneEntry>,
): WarmPaneEntry {
  const destroy = vi.fn();
  const remove = vi.fn();
  const manifest: PluginManifest = {
    id: `plugin-${key}`,
    protocolVersion: '1',
    title: `Plugin ${key}`,
    description: 'Test plugin',
    version: '1.0.0',
    author: 'Test',
    license: 'MIT',
    bundleUrl: 'https://example.com/bundle.js',
    sha256: 'a'.repeat(64),
    networkAccess: [],
    supportedFormats: ['simple'],
    capabilities: { queries: ['getAll'] },
  };
  return {
    key,
    paneId,
    pluginParam: manifest.id,
    wrapperEl: { style: { display: 'block' }, remove } as unknown as HTMLDivElement,
    session: { destroy } as unknown as PaneSession,
    manifest,
    manifestBaseUrl: 'https://example.com/manifest.json',
    identity: manifest.id,
    isCustom: false,
    dataSource: {} as DataSource,
    settingsSchema: null,
    supportedExports: [],
    locale: 'en',
    theme: 'light',
    rootPersonId: null,
    selectedPersonId: null,
    settings: {},
    pluginState: null,
    ...overrides,
  };
}

describe('usePanePool helpers', () => {
  it('builds initial panes map from parsed StudioUrlState', () => {
    const url = parseStudioUrl('?source=demo&layout=main-side&panes=topola-oaks,person-info-oaks');
    const panes = buildInitialPanesMap(url);
    expect(Object.keys(panes)).toEqual(['pane-1', 'pane-2']);
    expect(panes['pane-1']?.pluginParam).toBe('topola-oaks');
    expect(panes['pane-2']?.pluginParam).toBe('person-info-oaks');
    expect(panes['pane-1']?.paneState).toBe('idle');
  });

  it('detects whether a PaneRecord has configurable settings', () => {
    const empty = createPaneRecord('pane-1', 'person-info-oaks');
    expect(paneHasConfigurableSettings(empty)).toBe(false);
    expect(paneHasConfigurableSettings(undefined)).toBe(false);

    const withEmptySection = {
      ...empty,
      settingsSchema: { sections: [{ id: 's1', title: 'Empty', fields: [] }] },
    };
    expect(paneHasConfigurableSettings(withEmptySection)).toBe(false);

    const withField = {
      ...empty,
      settingsSchema: {
        sections: [
          {
            id: 's1',
            title: 'General',
            fields: [{ key: 'flag', type: 'boolean' as const, label: 'Flag', default: true }],
          },
        ],
      },
    };
    expect(paneHasConfigurableSettings(withField)).toBe(true);
  });
});

describe('usePanePool LRU pool & session management', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('evicts oldest unpinned entries when exceeding MAX_WARM_PANES while keeping active panes pinned', () => {
    const layout = createWorkspaceLayout('main-side');
    const { api } = createHookInstance(layout);

    const entries: WarmPaneEntry[] = [];
    for (let i = 1; i <= 8; i++) {
      const entry = makeFakeWarmEntry(`k${i}`, i <= 2 ? `pane-${i}` : 'pane-1');
      entries.push(entry);
      api.panePoolRef.current.set(entry.key, entry);
    }
    api.activePaneKeysRef.current.set('pane-1', 'k1');
    api.activePaneKeysRef.current.set('pane-2', 'k2');

    api.enforceWarmPoolLimit();

    expect(api.panePoolRef.current.size).toBe(6);
    expect(api.panePoolRef.current.has('k1')).toBe(true);
    expect(api.panePoolRef.current.has('k2')).toBe(true);
    // k3 and k4 were the oldest unpinned entries and should be evicted
    expect(api.panePoolRef.current.has('k3')).toBe(false);
    expect(api.panePoolRef.current.has('k4')).toBe(false);
    expect(entries[2]!.session.destroy).toHaveBeenCalledTimes(1);
    expect(entries[2]!.wrapperEl.remove).toHaveBeenCalledTimes(1);
    expect(entries[3]!.session.destroy).toHaveBeenCalledTimes(1);
  });

  it('caps warm pool at 3 entries on mobile viewports while preserving pinned active panes', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true }),
      innerWidth: 375,
    });
    const layout = createWorkspaceLayout('single');
    const { api } = createHookInstance(layout);

    for (let i = 1; i <= 5; i++) {
      const entry = makeFakeWarmEntry(`m${i}`, 'pane-1');
      api.panePoolRef.current.set(entry.key, entry);
    }
    api.activePaneKeysRef.current.set('pane-1', 'm1');

    api.enforceWarmPoolLimit();

    expect(api.panePoolRef.current.size).toBe(3);
    expect(api.panePoolRef.current.has('m1')).toBe(true);
    expect(api.panePoolRef.current.has('m2')).toBe(false);
    expect(api.panePoolRef.current.has('m3')).toBe(false);
    expect(api.panePoolRef.current.has('m4')).toBe(true);
    expect(api.panePoolRef.current.has('m5')).toBe(true);
  });

  it('prefers dev session over warm pool session and destroys dev panes cleanly', () => {
    const layout = createWorkspaceLayout('single');
    const { api } = createHookInstance(layout);

    const warm = makeFakeWarmEntry('k1', 'pane-1');
    api.panePoolRef.current.set('k1', warm);
    api.activePaneKeysRef.current.set('pane-1', 'k1');

    const devDestroy = vi.fn();
    const devRemove = vi.fn();
    const devSession = { destroy: devDestroy } as unknown as PaneSession;
    api.devSessionsRef.current.set('pane-1', {
      paneId: 'pane-1',
      url: 'http://localhost:5174',
      session: devSession,
      wrapperEl: { style: { display: 'block' }, remove: devRemove } as unknown as HTMLDivElement,
    });

    expect(api.getActiveSessionForPane('pane-1')).toBe(devSession);
    expect(api.getAllActivePaneSessions()).toHaveLength(1);
    expect(api.getAllActivePaneSessions()[0]?.session).toBe(devSession);

    api.destroyDevPane('pane-1');
    expect(devDestroy).toHaveBeenCalledTimes(1);
    expect(devRemove).toHaveBeenCalledTimes(1);
    expect(api.getActiveSessionForPane('pane-1')).toBe(warm.session);
  });

  it('evicts all warm panes for a specific paneId without touching other panes', () => {
    const layout = createWorkspaceLayout('main-side');
    const { api } = createHookInstance(layout);

    const p1a = makeFakeWarmEntry('p1a', 'pane-1');
    const p1b = makeFakeWarmEntry('p1b', 'pane-1');
    const p2 = makeFakeWarmEntry('p2', 'pane-2');
    api.panePoolRef.current.set(p1a.key, p1a);
    api.panePoolRef.current.set(p1b.key, p1b);
    api.panePoolRef.current.set(p2.key, p2);
    api.activePaneKeysRef.current.set('pane-1', 'p1a');
    api.activePaneKeysRef.current.set('pane-2', 'p2');

    api.evictWarmPanesForPane('pane-1');

    expect(api.panePoolRef.current.has('p1a')).toBe(false);
    expect(api.panePoolRef.current.has('p1b')).toBe(false);
    expect(api.panePoolRef.current.has('p2')).toBe(true);
    expect(api.activePaneKeysRef.current.has('pane-1')).toBe(false);
    expect(api.activePaneKeysRef.current.get('pane-2')).toBe('p2');
  });

  it('transfers a ready warm pane slot atomically when moveBefore is supported without destroying the session', () => {
    const layout = createWorkspaceLayout('main-side');
    const { api } = createHookInstance(layout);

    const slotRef = { paneId: 'pane-2', key: `pane-2::person-info-oaks::${'a'.repeat(64)}` };
    const entry = makeFakeWarmEntry(slotRef.key, 'pane-2', {
      pluginParam: 'person-info-oaks',
      slotRef,
      wrapperEl: {
        isConnected: true,
        style: { display: 'block' },
        remove: vi.fn(),
      } as unknown as HTMLDivElement,
      session: { currentState: 'ready', destroy: vi.fn() } as unknown as PaneSession,
    });
    api.panePoolRef.current.set(entry.key, entry);
    api.activePaneKeysRef.current.set('pane-2', entry.key);

    const moveBefore = vi.fn();
    const targetContainer = { moveBefore } as unknown as HTMLDivElement;
    api.paneContainersRef.current.set('pane-1', targetContainer);

    const transferred = api.transferWarmPaneSlot('pane-2', 'pane-1');
    const expectedNewKey = `pane-1::person-info-oaks::${'a'.repeat(64)}`;

    expect(transferred).toBe(entry);
    expect(moveBefore).toHaveBeenCalledWith(entry.wrapperEl, null);
    expect(entry.paneId).toBe('pane-1');
    expect(entry.key).toBe(expectedNewKey);
    expect(slotRef).toEqual({ paneId: 'pane-1', key: expectedNewKey });
    expect(api.activePaneKeysRef.current.get('pane-1')).toBe(expectedNewKey);
    expect(api.activePaneKeysRef.current.has('pane-2')).toBe(false);
    expect(api.panePoolRef.current.get(expectedNewKey)).toBe(entry);
    expect(entry.session.destroy).not.toHaveBeenCalled();
  });

  it('returns null from transferWarmPaneSlot when moveBefore is unavailable', () => {
    const layout = createWorkspaceLayout('main-side');
    const { api } = createHookInstance(layout);

    const entry = makeFakeWarmEntry(`pane-2::person-info-oaks::${'a'.repeat(64)}`, 'pane-2', {
      wrapperEl: {
        isConnected: true,
        style: { display: 'block' },
        remove: vi.fn(),
      } as unknown as HTMLDivElement,
      session: { currentState: 'ready', destroy: vi.fn() } as unknown as PaneSession,
    });
    api.panePoolRef.current.set(entry.key, entry);
    api.activePaneKeysRef.current.set('pane-2', entry.key);
    api.paneContainersRef.current.set('pane-1', {} as HTMLDivElement);

    expect(api.transferWarmPaneSlot('pane-2', 'pane-1')).toBeNull();
    expect(api.activePaneKeysRef.current.get('pane-2')).toBe(entry.key);
  });
});
