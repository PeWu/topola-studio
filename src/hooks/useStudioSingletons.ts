import {
  GedcomDataSource,
  LocalTreeStore,
  MemoryTreeStore,
  type StoredTreeMetadata,
} from '@oaksjs/datasource';
import { MediaProxy, PluginBundleLoader, QueryCache } from '@oaksjs/shell';
import { useRef } from 'react';
import { PersonSearchEngine } from '../lib/person-search.js';
import { createSafePluginFetch } from '../lib/plugin-fetch.js';
import { isWikiTreeAuthHost } from '../lib/wikitree-auth.js';

interface StudioTreeStore {
  listStoredTrees(): Promise<StoredTreeMetadata[]>;
  saveFile(
    filename: string,
    payload: ArrayBuffer | Uint8Array | string,
    customId?: string,
  ): Promise<{ metadata: StoredTreeMetadata; dataSource: GedcomDataSource }>;
  loadTree(
    id: string,
  ): Promise<{ metadata: StoredTreeMetadata; dataSource: GedcomDataSource } | null>;
  deleteTree(id: string): Promise<void>;
}

export { MemoryTreeStore };

export interface StudioSingletons {
  bundleLoader: PluginBundleLoader;
  queryCache: QueryCache;
  mediaProxy: MediaProxy;
  searchEngine: PersonSearchEngine;
  treeStore: StudioTreeStore;
  resetQueryCache: () => QueryCache;
}

/** Lazily instantiates long-lived Studio runtime singletons once per mount instead of every render. */
export function useStudioSingletons(allowLocalHttpNetworkAccess: boolean): StudioSingletons {
  const ref = useRef<StudioSingletons | null>(null);
  if (!ref.current) {
    const instance: StudioSingletons = {
      bundleLoader: new PluginBundleLoader({
        allowLocalHttpNetworkAccess,
        fetchImpl: createSafePluginFetch(),
      }),
      queryCache: new QueryCache(),
      mediaProxy: new MediaProxy(),
      searchEngine: new PersonSearchEngine(),
      treeStore: isWikiTreeAuthHost()
        ? new MemoryTreeStore()
        : new LocalTreeStore('topola-studio-trees'),
      resetQueryCache: () => {
        instance.queryCache = new QueryCache();
        return instance.queryCache;
      },
    };
    ref.current = instance;
  }
  return ref.current;
}
