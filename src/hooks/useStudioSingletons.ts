import { LocalTreeStore } from '@oaksjs/datasource';
import { MediaProxy, PluginBundleLoader, QueryCache } from '@oaksjs/shell';
import { useRef } from 'react';
import { PersonSearchEngine } from '../lib/person-search.js';

export interface StudioSingletons {
  bundleLoader: PluginBundleLoader;
  queryCache: QueryCache;
  mediaProxy: MediaProxy;
  searchEngine: PersonSearchEngine;
  treeStore: LocalTreeStore;
  resetQueryCache: () => QueryCache;
}

/** Lazily instantiates long-lived Studio runtime singletons once per mount instead of every render. */
export function useStudioSingletons(allowLocalHttpNetworkAccess: boolean): StudioSingletons {
  const ref = useRef<StudioSingletons | null>(null);
  if (!ref.current) {
    const instance: StudioSingletons = {
      bundleLoader: new PluginBundleLoader({ allowLocalHttpNetworkAccess }),
      queryCache: new QueryCache(),
      mediaProxy: new MediaProxy(),
      searchEngine: new PersonSearchEngine(),
      treeStore: new LocalTreeStore('topola-studio-trees'),
      resetQueryCache: () => {
        instance.queryCache = new QueryCache();
        return instance.queryCache;
      },
    };
    ref.current = instance;
  }
  return ref.current;
}
