import type { SettingsValues } from '@oaksjs/plugin/types';
import type { DataSource } from '@oaksjs/shell';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkspaceLayout } from '../../lib/layout.js';
import type { RegistryPluginEntry } from '../../lib/registry.js';
import { createPaneRecord, usePanePool, type PaneRecord } from '../usePanePool.js';
import { usePluginLifecycle } from '../usePluginLifecycle.js';
import type { StudioSingletons } from '../useStudioSingletons.js';

const shell = vi.hoisted(() => ({
  init: vi.fn(),
  mount: vi.fn(),
  export: vi.fn(),
  download: vi.fn(),
}));
vi.mock('@oaksjs/shell', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oaksjs/shell')>()),
  PaneSession: class {
    currentState = 'ready';
    constructor(options: unknown) {
      shell.init(options);
    }
    mountBundle = shell.mount;
    export = shell.export;
    destroy = vi.fn();
  },
  exportResultToBlob: () => ({ blob: new Blob(), filename: 'tree.svg' }),
  triggerBlobDownload: shell.download,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const pane = 'pane-1';
const plugins: RegistryPluginEntry[] = ['a', 'b'].map((id) => ({
  id,
  title: id,
  protocolVersion: '1',
  description: '',
  author: 'test',
  version: '1.0.0',
  license: 'MIT',
  manifestBaseUrl: `https://example.com/${id}/`,
  bundleUrl: 'index.js',
  sha256: id.repeat(64),
  supportedFormats: ['simple'],
  networkAccess: [],
  capabilities: { queries: ['getAll'] },
  curated: true,
}));

function harness() {
  const layoutRef = { current: createWorkspaceLayout('single') };
  const dataSourceRef = { current: {} as DataSource };
  const panesByIdRef = {
    current: { [pane]: createPaneRecord(pane, 'a') } as Record<string, PaneRecord>,
  };
  const rootPersonIdRef = { current: 'root' as string | null };
  const selectedPersonIdRef = { current: 'selected' as string | null };
  const navigationRevisionRef = { current: 0 };
  const settingsByPanePluginRef = { current: {} as Record<string, SettingsValues> };
  const load = vi.fn().mockResolvedValue({});
  const fetchManifest = vi.fn().mockRejectedValue(new Error('offline'));
  const toast = vi.fn();
  let api!: ReturnType<typeof usePluginLifecycle> & ReturnType<typeof usePanePool>;
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, isConnected: true, remove: vi.fn() }),
  });
  function Harness() {
    const pool = usePanePool(layoutRef);
    const lifecycle = usePluginLifecycle({
      ...pool,
      layoutRef,
      dataSourceRef,
      panesByIdRef,
      rootPersonIdRef,
      selectedPersonIdRef,
      navigationRevisionRef,
      settingsByPanePluginRef,
      exportTimeoutMs: 1234,
      singletons: {
        bundleLoader: { hasCached: () => false, loadVerifiedBundle: load, fetchManifest },
      } as unknown as StudioSingletons,
      allowLocalHttpNet: false,
      embed: false,
      isStaticMode: false,
      hasExplicitLayoutOrPlugin: true,
      localeRef: { current: 'en' },
      effectiveThemeRef: { current: 'light' },
      registryPluginsRef: { current: plugins },
      allPluginsRef: { current: plugins },
      registryLoadPromiseRef: { current: null },
      lastPluginTargetByPaneRef: { current: new Map() },
      resolveSeqByPaneRef: { current: new Map() },
      pendingHistoryPushRef: { current: false },
      updatePaneRecord(id, fn) {
        panesByIdRef.current[id] = fn(panesByIdRef.current[id]!);
      },
      focusPane: vi.fn(),
      broadcastSelectedPerson: vi.fn(),
      broadcastRootPerson: vi.fn(),
      setCustomPlugins: vi.fn(),
      setPopupToast: vi.fn(),
      setWorkspaceToastError: toast,
      onBackToDataLoader: vi.fn(),
      onBootstrapRetry: vi.fn(),
    });
    api = { ...pool, ...lifecycle };
    return null;
  }
  renderToStaticMarkup(createElement(Harness));
  api.registerPaneContainer(pane, {
    appendChild(el: HTMLDivElement) {
      Object.defineProperty(el, 'parentElement', { value: this });
    },
  } as HTMLDivElement);
  const pick = (id: string) => {
    const plugin = plugins.find((p) => p.id === id)!;
    return api.requestPluginActivationForPane(pane, plugin, {
      manifestBaseUrl: plugin.manifestBaseUrl,
      identity: id,
      isCustom: false,
      pluginParam: id,
      settings: { color: id },
      pluginState: null,
    });
  };
  return {
    api,
    pick,
    load,
    fetchManifest,
    toast,
    rootPersonIdRef,
    selectedPersonIdRef,
    navigationRevisionRef,
    dataSourceRef,
    settingsByPanePluginRef,
    record: () => panesByIdRef.current[pane]!,
  };
}

function deferred() {
  let resolve!: (value: object) => void;
  const promise = new Promise<object>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

describe('plugin lifecycle', () => {
  it('reconciles the session and warm entry with navigation during bundle loading, including null', async () => {
    const h = harness();
    const bundle = deferred();
    h.load.mockReturnValueOnce(bundle.promise);
    const mounting = h.api.mountVisiblePanes(h.dataSourceRef.current, 'old', 'old', plugins);
    await Promise.resolve();
    expect(h.load).toHaveBeenCalledOnce();
    h.rootPersonIdRef.current = 'new';
    h.selectedPersonIdRef.current = null;
    h.navigationRevisionRef.current++;
    bundle.resolve({});
    await mounting;
    const ids = { rootPersonId: 'new', selectedPersonId: null };
    expect(shell.init).toHaveBeenCalledWith(expect.objectContaining(ids));
    expect(h.api.getAllActivePaneSessions()[0]?.entry).toMatchObject(ids);
  });

  it('does not mount a verified bundle against a replaced data source', async () => {
    const h = harness();
    const bundle = deferred();
    h.load.mockReturnValueOnce(bundle.promise);
    const mounting = h.pick('a');
    await Promise.resolve();
    h.dataSourceRef.current = {} as DataSource;
    bundle.resolve({});
    await mounting;
    expect(shell.init).not.toHaveBeenCalled();
  });

  it('retries a failed manifest resolution while the previous session remains mounted', async () => {
    const h = harness();
    await h.pick('a');
    const url = 'https://example.com/b/manifest.json';
    await h.api.resolveAndRequestPluginForPane(pane, url, plugins);
    expect(h.record().paneState).toBe('error');
    h.api.handleReloadPane(pane);
    expect(h.fetchManifest.mock.calls).toEqual([[url], [url]]);
  });

  it.each(['download', 'boot'])(
    'retries the direct pick after %s fails instead of the initial plugin',
    async (stage) => {
      const h = harness();
      await h.api.resolveAndRequestPluginForPane(pane, 'a', plugins);
      (stage === 'download' ? h.load : shell.mount).mockRejectedValueOnce(new Error('failed'));
      await h.pick('b');
      expect(h.record().paneState).toBe('error');
      h.api.handleReloadPane(pane);
      await vi.waitFor(() => expect(h.api.getActiveSessionForPane(pane)).not.toBeNull());
      expect(h.load.mock.calls.map(([plugin]) => plugin.id)).toEqual(['a', 'b', 'b']);
      expect(shell.init).toHaveBeenLastCalledWith(
        expect.objectContaining({ settings: { color: 'b' } }),
      );
    },
  );

  it('honors explicit null state and history IDs, and seeds settings for the destination', async () => {
    const h = harness();
    h.record().pluginState = { filter: 'other tree' };
    const settings = { font: 14 };
    await h.api.mountVisiblePanes(h.dataSourceRef.current, 'history', null, plugins, {
      [pane]: { pluginParam: 'a', settings, pluginState: null },
    });
    expect(shell.init).toHaveBeenCalledWith(
      expect.objectContaining({
        rootPersonId: 'history',
        selectedPersonId: null,
        pluginState: null,
      }),
    );
    expect(h.settingsByPanePluginRef.current[`${pane}::a`]).toEqual(settings);
  });

  it('keeps state for warm picks but not explicit null restoration', async () => {
    const h = harness();
    await h.pick('a');
    h.api.getAllActivePaneSessions()[0]!.entry!.pluginState = { filter: 'cached' };
    await h.pick('b');
    await h.pick('a');
    expect(h.record().pluginState).toEqual({ filter: 'cached' });
    expect(shell.init).toHaveBeenCalledTimes(2);
    await h.pick('b');
    await h.api.resolveAndRequestPluginForPane(pane, 'a', plugins, { pluginState: null });
    expect(shell.init).toHaveBeenCalledTimes(3);
    expect(h.record().pluginState).toBeNull();
  });

  it('aborts hidden exports and ignores late completions even after warm return', async () => {
    const h = harness();
    await h.pick('a');
    const old = deferred(),
      next = deferred(),
      current = deferred();
    shell.export
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(next.promise)
      .mockReturnValueOnce(current.promise);
    const a = h.api.handleExport(pane, 'svg');
    const call = shell.export.mock.calls[0]![2];
    expect(call.timeoutMs).toBe(1234);
    await h.pick('b');
    expect(call.signal.aborted).toBe(true);
    const b = h.api.handleExport(pane, 'svg');
    await h.pick('a');
    const returned = h.api.handleExport(pane, 'svg');
    old.resolve({});
    next.resolve({});
    await Promise.all([a, b]);
    expect(shell.download).not.toHaveBeenCalled();
    await h.api.handleExport(pane, 'svg');
    expect(shell.export).toHaveBeenCalledTimes(3);
    current.resolve({});
    await returned;
    expect(shell.download).toHaveBeenCalledOnce();
    expect(h.toast.mock.calls.every(([message]) => message === null)).toBe(true);
  });

  it('rejects disallowed bundleUrl schemes before fetching the bundle', async () => {
    const h = harness();
    const manifestUrl = 'https://example.com/bad/manifest.json';
    h.fetchManifest.mockResolvedValueOnce({
      ...plugins[0]!,
      bundleUrl: 'data:text/javascript,alert(1)',
    });
    await h.api.resolveAndRequestPluginForPane(pane, manifestUrl, plugins);
    expect(h.record().paneState).toBe('error');
    expect(h.record().paneError).toMatch(/bundle URLs must use HTTPS/i);
    expect(h.load).not.toHaveBeenCalled();

    const badBundle = { ...plugins[0]!, bundleUrl: 'http://evil.example/bundle.js' };
    await h.api.mountVerifiedPluginForPane(
      pane,
      badBundle,
      'https://example.com/reg.json',
      h.dataSourceRef.current,
      'root',
      'root',
      {},
      null,
      { pluginParam: badBundle.id, identity: badBundle.id, isCustom: false },
    );
    expect(h.record().paneState).toBe('error');
    expect(h.load).not.toHaveBeenCalled();
  });

  it('pauses before fetching an unfamiliar cross-origin manifest when requireFetchConfirm is true', async () => {
    const h = harness();
    vi.stubGlobal('window', {
      location: { href: 'https://studio.example/' },
    });
    const manifestUrl = 'https://third-party.example/manifest.json';
    h.fetchManifest.mockResolvedValueOnce({ ...plugins[0]!, id: 'ext-plugin' });

    await h.api.resolveAndRequestPluginForPane(pane, manifestUrl, plugins, {
      requireFetchConfirm: true,
      fromUrl: true,
    });
    expect(h.fetchManifest).not.toHaveBeenCalled();
    expect(h.record().pendingManifestFetchUrl).toBe(manifestUrl);

    h.api.handleConfirmManifestFetch(pane);
    await Promise.resolve();
    expect(h.fetchManifest).toHaveBeenCalledWith(manifestUrl);
    expect(h.record().pendingManifestFetchUrl).toBeNull();
  });
});
