import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildWikiTreeStudioHref, WIKITREE_STUDIO_URL } from '../links.js';
import {
  getRememberedRootPersonId,
  loadRecentDatasets,
  pruneMissingLocalTrees,
  recordRecentDataset,
  rememberDatasetRootPerson,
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

  it('remembers and restores last root person for local and URL datasets', () => {
    const localSpec = { kind: 'local', treeId: 'tree-1' } as const;
    const urlSpec = { kind: 'url', url: 'https://example.org/family.ged?dl=1#top' } as const;

    expect(getRememberedRootPersonId(localSpec)).toBeNull();

    rememberDatasetRootPerson(localSpec, 'I42');
    rememberDatasetRootPerson(urlSpec, 'I9');

    expect(getRememberedRootPersonId(localSpec)).toBe('I42');
    expect(
      getRememberedRootPersonId({ kind: 'url', url: 'https://example.org/family.ged?dl=1' }),
    ).toBe('I9');

    // Updating an existing dataset overwrites the remembered root
    rememberDatasetRootPerson(localSpec, 'I77');
    expect(getRememberedRootPersonId(localSpec)).toBe('I77');

    // Opening >6 other recent datasets does not evict a saved local tree's remembered root
    for (let i = 1; i <= 8; i++) {
      recordRecentDataset({ kind: 'wikitree', wikitreeId: `Person-${i}` }, `Person ${i}`);
    }
    expect(getRememberedRootPersonId(localSpec)).toBe('I77');
  });

  it('ignores non-GEDCOM, sample, credentialed, and ephemeral sources for root history and prunes deleted local trees', () => {
    rememberDatasetRootPerson({ kind: 'demo' }, 'I5');
    rememberDatasetRootPerson({ kind: 'preset', presetId: 'curie' }, 'I5');
    rememberDatasetRootPerson({ kind: 'wikitree', wikitreeId: 'Windsor-1' }, 'Windsor-2');
    rememberDatasetRootPerson({ kind: 'gramps', url: 'https://gramps.example.org/api' }, 'I5');
    rememberDatasetRootPerson(
      { kind: 'url', url: 'https://user:pass@example.org/private.ged' },
      'I5',
    );
    rememberDatasetRootPerson(
      { kind: 'url', url: 'https://example.org/private.ged?token=abc' },
      'I5',
    );
    rememberDatasetRootPerson(
      { kind: 'url', url: 'http://127.0.0.1:8156/s/tok123/tree.ged' },
      'I5',
    );

    expect(getRememberedRootPersonId({ kind: 'demo' })).toBeNull();
    expect(getRememberedRootPersonId({ kind: 'preset', presetId: 'curie' })).toBeNull();
    expect(getRememberedRootPersonId({ kind: 'wikitree', wikitreeId: 'Windsor-1' })).toBeNull();
    expect(
      getRememberedRootPersonId({ kind: 'gramps', url: 'https://gramps.example.org/api' }),
    ).toBeNull();
    expect(window.localStorage.getItem('topola-studio:dataset-roots:v1')).toBeNull();

    const gone = { kind: 'local', treeId: 'gone' } as const;
    const keep = { kind: 'local', treeId: 'keep' } as const;
    const remote = { kind: 'url', url: 'https://example.org/keep.ged' } as const;
    rememberDatasetRootPerson(gone, 'I10');
    rememberDatasetRootPerson(keep, 'I20');
    rememberDatasetRootPerson(remote, 'I30');

    pruneMissingLocalTrees(['keep']);
    expect(getRememberedRootPersonId(gone)).toBeNull();
    expect(getRememberedRootPersonId(keep)).toBe('I20');
    expect(getRememberedRootPersonId(remote)).toBe('I30');

    removeRecentDatasetByKey(sourceSpecKey(remote));
    expect(getRememberedRootPersonId(remote)).toBeNull();
  });

  it('isolates remembered roots to sessionStorage on apps.wikitree.com and recovers from corrupted storage', () => {
    window.localStorage.setItem('topola-studio:dataset-roots:v1', '{not-json');
    expect(getRememberedRootPersonId({ kind: 'local', treeId: 'x' })).toBeNull();

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        href: 'https://apps.wikitree.com/apps/wiech13/topola-studio/',
        hostname: 'apps.wikitree.com',
        pathname: '/apps/wiech13/topola-studio/',
      },
    });

    rememberDatasetRootPerson({ kind: 'local', treeId: 'local-1' }, 'I2');
    expect(getRememberedRootPersonId({ kind: 'local', treeId: 'local-1' })).toBeNull();

    const remoteUrl = { kind: 'url', url: 'https://example.org/tree.ged' } as const;
    rememberDatasetRootPerson(remoteUrl, 'I8');
    expect(getRememberedRootPersonId(remoteUrl)).toBe('I8');
    expect(window.sessionStorage.getItem('topola-studio:dataset-roots:v1')).toContain('I8');
    expect(window.localStorage.getItem('topola-studio:dataset-roots:v1')).toBe('{not-json');
  });
});
