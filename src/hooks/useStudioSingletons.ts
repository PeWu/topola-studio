import {
  extractGedcomOrGedzip,
  GedcomDataSource,
  LocalTreeStore,
  type StoredTreeMetadata,
} from '@oaksjs/datasource';
import { MediaProxy, PluginBundleLoader, QueryCache } from '@oaksjs/shell';
import { useRef } from 'react';
import { PersonSearchEngine } from '../lib/person-search.js';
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

/**
 * Ephemeral in-memory tree store used on shared-origin `apps.wikitree.com` so uploaded
 * local GEDCOM/GEDZIP files are never persisted in origin-shared IndexedDB.
 */
export class MemoryTreeStore implements StudioTreeStore {
  private readonly trees = new Map<string, { metadata: StoredTreeMetadata; buffer: ArrayBuffer }>();

  async listStoredTrees(): Promise<StoredTreeMetadata[]> {
    return Array.from(this.trees.values())
      .map((entry) => entry.metadata)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async saveFile(
    filename: string,
    payload: ArrayBuffer | Uint8Array | string,
    customId?: string,
  ): Promise<{ metadata: StoredTreeMetadata; dataSource: GedcomDataSource }> {
    const bytes =
      typeof payload === 'string'
        ? new TextEncoder().encode(payload)
        : payload instanceof Uint8Array
          ? payload
          : new Uint8Array(payload);
    const buffer = bytes.slice().buffer;
    const id = customId ?? `mem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const extracted = extractGedcomOrGedzip(buffer);
    const dataSource = new GedcomDataSource({
      id,
      label: filename,
      gedcomText: extracted.gedcomText,
      mediaFiles: extracted.mediaFiles,
    });
    const metadata: StoredTreeMetadata = {
      id,
      filename,
      byteSize: buffer.byteLength,
      individualCount: dataSource.individualCount,
      mediaCount: extracted.mediaFiles.size,
      updatedAt: Date.now(),
    };
    this.trees.set(id, { metadata, buffer });
    return { metadata, dataSource };
  }

  async loadTree(
    id: string,
  ): Promise<{ metadata: StoredTreeMetadata; dataSource: GedcomDataSource } | null> {
    const entry = this.trees.get(id);
    if (!entry) return null;
    const dataSource = GedcomDataSource.fromBuffer(
      entry.metadata.id,
      entry.metadata.filename,
      entry.buffer,
    );
    return { metadata: entry.metadata, dataSource };
  }

  async deleteTree(id: string): Promise<void> {
    this.trees.delete(id);
  }
}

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
      bundleLoader: new PluginBundleLoader({ allowLocalHttpNetworkAccess }),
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
