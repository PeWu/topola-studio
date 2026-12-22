import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildWikiTreeStudioHref, WIKITREE_STUDIO_URL } from '../links.js';
import {
  loadRecentDatasets,
  pruneMissingLocalTrees,
  recordRecentDataset,
  removeRecentDatasetByKey,
  sourceSpecKey,
} from '../recent-datasets.js';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('recent-datasets and links', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const localStorage = createMemoryStorage();
    const sessionStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        location: {
          href: 'https://pewu.github.io/topola-studio/',
          hostname: 'pewu.github.io',
          pathname: '/topola-studio/',
        },
        localStorage,
        sessionStorage,
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: originalWindow,
    });
  });

  it('forgets labels for missing local trees but keeps available and remote sources', () => {
    recordRecentDataset({ kind: 'local', treeId: 'gone' }, 'Lost.ged');
    recordRecentDataset({ kind: 'local', treeId: 'keep' }, 'Keep.ged');
    recordRecentDataset({ kind: 'wikitree', wikitreeId: 'Windsor-1' }, 'Windsor');
    expect(pruneMissingLocalTrees(['keep']).map((e) => e.label)).toEqual(['Windsor', 'Keep.ged']);
    expect(JSON.stringify(loadRecentDatasets())).not.toContain('Lost.ged');
  });

  it('preserves benign URL query params, strips hash, and skips credentialed/token URLs', () => {
    const benign = recordRecentDataset(
      { kind: 'url', url: 'https://example.org/tree.ged?dl=1#section' },
      'tree.ged',
      10,
    );
    expect(benign).toHaveLength(1);
    expect(benign[0]!.spec).toEqual({
      kind: 'url',
      url: 'https://example.org/tree.ged?dl=1',
    });

    const withCreds = recordRecentDataset(
      { kind: 'url', url: 'https://user:pass@example.org/private.ged' },
      'private.ged',
    );
    expect(withCreds).toHaveLength(1);

    const withToken = recordRecentDataset(
      { kind: 'url', url: 'https://example.org/private.ged?token=secret123' },
      'private.ged',
    );
    expect(withToken).toHaveLength(1);

    const removed = removeRecentDatasetByKey(sourceSpecKey(benign[0]!.spec));
    expect(removed).toHaveLength(0);
  });

  it('ignores sample specs and recovers cleanly from corrupted storage', () => {
    window.localStorage.setItem('topola-studio:recent-datasets:v1', '{bad json');
    expect(loadRecentDatasets()).toEqual([]);
    expect(recordRecentDataset({ kind: 'demo' }, 'Demo')).toEqual([]);
    expect(recordRecentDataset({ kind: 'preset', presetId: 'curie' }, 'Curie')).toEqual([]);
  });

  it('isolates recent datasets to sessionStorage on apps.wikitree.com', () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        href: 'https://apps.wikitree.com/apps/wiech13/topola-studio/',
        hostname: 'apps.wikitree.com',
        pathname: '/apps/wiech13/topola-studio/',
      },
    });

    const entries = recordRecentDataset({ kind: 'wikitree', wikitreeId: 'Windsor-1' }, 'Windsor-1');
    expect(entries).toHaveLength(1);
    expect(window.sessionStorage.getItem('topola-studio:recent-datasets:v1')).toBeTruthy();
    expect(window.localStorage.getItem('topola-studio:recent-datasets:v1')).toBeNull();
  });

  it('builds WikiTree Studio deep links cleanly', () => {
    expect(buildWikiTreeStudioHref()).toBe(WIKITREE_STUDIO_URL);
    expect(buildWikiTreeStudioHref('Skłodowska-2')).toContain(
      'source=wikitree%3ASk%C5%82odowska-2',
    );
  });
});
