import {
  GedcomDataSource,
  loadGedcomFromUrl,
  WikiTreeDataSource,
  type StoredTreeMetadata,
} from '@oaksjs/datasource';
import type { WikiTreePerson } from '@oaksjs/plugin/types';
import type { DataSource, SearchCandidate } from '@oaksjs/shell';
import {
  useCallback,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { createDemoDataSource } from '../demo-tree.js';
import { i18n, type StudioLocale } from '../i18n.js';
import { trackSourceLoad, type SourceCacheStatus } from '../lib/analytics.js';
import {
  getGrampsCapabilities,
  isLoopbackUrl,
  loadGrampsDataSource,
} from '../lib/gramps-bridge.js';
import { localMediaOnly } from '../lib/local-media.js';
import { PersonSearchEngine } from '../lib/person-search.js';
import type { PaneId } from '../lib/layout.js';
import {
  getRememberedRootPersonId,
  loadRecentDatasets,
  pruneMissingLocalTrees,
  recordRecentDataset,
  rememberDatasetRootPerson,
  type RecentDatasetEntry,
} from '../lib/recent-datasets.js';
import { GedcomUrlValidationError, resolveGedcomUrl } from '../lib/static-url.js';
import type { SourceSpec } from '../lib/url-state.js';
import {
  createCredentialedWikiTreeFetch,
  isWikiTreeAuthHost,
  watchlistToSearchCandidates,
  type WikiTreeUser,
  type WikiTreeWatchlistItem,
} from '../lib/wikitree-auth.js';
import { getPredefinedDataset } from '../predefined-datasets.js';
import type { PaneRecord } from './usePanePool.js';
import type { StudioSingletons } from './useStudioSingletons.js';

const DEFAULT_STUDIO_CORS_PROXY_URL = 'https://topolaproxy.bieda.it/';
export const CORS_PROXY_URL =
  (import.meta.env.VITE_CORS_PROXY_URL as string | undefined) || DEFAULT_STUDIO_CORS_PROXY_URL;

class CodedError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'CodedError';
    this.code = code;
  }
}

function formatSourceError(
  spec: SourceSpec,
  err: unknown,
  lng: StudioLocale,
  wtSignedIn = false,
): string {
  if (err instanceof GedcomUrlValidationError) {
    if (err.code === 'PROTOCOL_RELATIVE') {
      return i18n.t('errProtocolRelativeUrl', { lng });
    }
    if (err.code === 'INVALID_URL') {
      return i18n.t('errInvalidGedcomUrl', { lng, url: err.detail });
    }
    return i18n.t('errUnsupportedUrlProtocol', { lng, protocol: err.detail });
  }
  const code = (err as { code?: string })?.code;
  const msg = err instanceof Error ? err.message : String(err);
  if (spec.kind === 'wikitree') {
    if (code === 'PRIVATE_PROFILE') {
      return i18n.t(
        wtSignedIn ? 'errWikiTreePrivateProfileSignedIn' : 'errWikiTreePrivateProfile',
        { lng, id: spec.wikitreeId },
      );
    }
    if (code === 'NOT_FOUND') {
      return i18n.t('errWikiTreeNotFound', { lng, id: spec.wikitreeId });
    }
    if (code === 'RATE_LIMITED') {
      return i18n.t('errWikiTreeRateLimited', { lng });
    }
  }
  return msg;
}

function shouldOfferCorsProxy(spec: SourceSpec, err: unknown): boolean {
  if (spec.kind !== 'url' || spec.useCorsProxy) {
    return false;
  }
  if (isLoopbackUrl(spec.url)) {
    return false;
  }
  if (err instanceof GedcomUrlValidationError) {
    return false;
  }
  const code = (err as { code?: string })?.code;
  if (
    code === 'RATE_LIMITED' ||
    code === 'PRIVATE_PROFILE' ||
    code === 'NOT_FOUND' ||
    code === 'NO_INDIVIDUALS'
  ) {
    return false;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (
    /Invalid GEDCOM|Unsupported URL protocol|Invalid WikiTree ID|was not found or is private|is private and cannot be opened|was not found|HTTP \d{3}|invalid zip data|GEDCOM \(\.ged\) file not found/i.test(
      msg,
    )
  ) {
    return false;
  }
  return true;
}

export interface ActivateSourceResult {
  ds: DataSource;
  prevDs: DataSource | null;
  nextRoot: string | null;
  nextSelected: string | null;
}

interface UseDatasetLoaderOptions {
  isStaticMode: boolean;
  embed: boolean;
  onWikiTreeAuthHost: boolean;
  singletons: StudioSingletons;
  sourceSeqRef: MutableRefObject<number>;
  dataSourceRef: MutableRefObject<DataSource | null>;
  setDataSource: Dispatch<SetStateAction<DataSource | null>>;
  sourceSpecRef: MutableRefObject<SourceSpec>;
  setSourceSpec: Dispatch<SetStateAction<SourceSpec>>;
  localeRef: MutableRefObject<StudioLocale>;
  rootPersonIdRef: MutableRefObject<string | null>;
  setRootPersonId: Dispatch<SetStateAction<string | null>>;
  selectedPersonIdRef: MutableRefObject<string | null>;
  setSelectedPersonId: Dispatch<SetStateAction<string | null>>;
  panesByIdRef: MutableRefObject<Record<PaneId, PaneRecord>>;
  setPanesById: Dispatch<SetStateAction<Record<PaneId, PaneRecord>>>;
  pendingHistoryPushRef: MutableRefObject<boolean>;
  wtUserRef: MutableRefObject<WikiTreeUser | null>;
  wtWatchlistRef: MutableRefObject<WikiTreeWatchlistItem[]>;
  setDataLoaderOpen: Dispatch<SetStateAction<boolean>>;
  setDismissedWikiTreeProxyBanner: Dispatch<SetStateAction<boolean>>;
  setWorkspaceToastError: Dispatch<SetStateAction<string | null>>;
  resetDrag: () => void;
}

/** Manages dataset loading, local GEDCOM/GEDZIP upload & storage, recent history, and error state. */
export function useDatasetLoader({
  isStaticMode,
  embed,
  onWikiTreeAuthHost,
  singletons,
  sourceSeqRef,
  dataSourceRef,
  setDataSource,
  sourceSpecRef,
  setSourceSpec,
  localeRef,
  rootPersonIdRef,
  setRootPersonId,
  selectedPersonIdRef,
  setSelectedPersonId,
  panesByIdRef,
  setPanesById,
  pendingHistoryPushRef,
  wtUserRef,
  wtWatchlistRef,
  setDataLoaderOpen,
  setDismissedWikiTreeProxyBanner,
  setWorkspaceToastError,
  resetDrag,
}: UseDatasetLoaderOptions) {
  const [storedTrees, setStoredTrees] = useState<StoredTreeMetadata[]>([]);
  const [recentDatasets, setRecentDatasets] = useState<RecentDatasetEntry[]>(() =>
    loadRecentDatasets(),
  );
  const [grampsCapabilities, setGrampsCapabilities] = useState(() => getGrampsCapabilities());
  const [sourceLoading, setSourceLoading] = useState(false);
  const [failedSource, setFailedSource] = useState<SourceSpec | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [corsRetrySpec, setCorsRetrySpec] = useState<SourceSpec | null>(null);
  const [wtAuthPromptForError, setWtAuthPromptForError] = useState(false);

  const clearSourceErrors = useCallback(() => {
    setSourceError(null);
    setFailedSource(null);
    setCorsRetrySpec(null);
    setWtAuthPromptForError(false);
  }, []);

  const cancelSourceLoad = useCallback(() => {
    ++sourceSeqRef.current;
    setSourceLoading(false);
    clearSourceErrors();
  }, [sourceSeqRef, clearSourceErrors]);

  const refreshStoredTrees = useCallback(async () => {
    try {
      const list = await singletons.treeStore.listStoredTrees();
      setStoredTrees(list);
      setRecentDatasets(pruneMissingLocalTrees(list.map((tree) => tree.id)));
    } catch {
      setStoredTrees([]);
    }
  }, [singletons]);

  const activateSourceSpec = useCallback(
    async (
      spec: SourceSpec,
      preferredRoot?: string | null,
      preferredSelected?: string | null,
      options?: {
        openLoaderOnError?: boolean;
        pushHistory?: boolean;
        resetPluginState?: boolean;
        fromUpload?: boolean;
        preloadedDataSource?: DataSource;
        allowLinkedImages?: boolean;
        deferPrevDispose?: boolean;
      },
    ): Promise<ActivateSourceResult | null> => {
      const seq = ++sourceSeqRef.current;
      setSourceLoading(true);
      setSourceError(null);
      setFailedSource(null);
      setCorsRetrySpec(null);
      setWtAuthPromptForError(false);
      setWorkspaceToastError(null);
      let candidate: DataSource | undefined;
      try {
        let ds: DataSource;
        let wtRootProfile: WikiTreePerson | null = null;
        if (options?.preloadedDataSource) {
          ds = options.preloadedDataSource;
        } else if (spec.kind === 'invalid') {
          throw new Error(i18n.t('errUnknownSource', { lng: localeRef.current, source: spec.raw }));
        } else if (spec.kind === 'demo') {
          ds = createDemoDataSource();
        } else if (spec.kind === 'preset') {
          const preset = getPredefinedDataset(spec.presetId);
          if (!preset) {
            throw new Error(
              i18n.t('errUnknownPreset', { lng: localeRef.current, id: spec.presetId }),
            );
          }
          ds = preset.createDataSource();
        } else if (spec.kind === 'local') {
          const loaded = await singletons.treeStore.loadTree(spec.treeId);
          if (!loaded) {
            throw new Error(i18n.t('errSavedTreeMissing', { lng: localeRef.current }));
          }
          ds = loaded.dataSource;
        } else if (spec.kind === 'url') {
          const loaded = await loadGedcomFromUrl({
            url: resolveGedcomUrl(spec.url),
            useCorsProxy: Boolean(spec.useCorsProxy),
            allowCorsProxyFallback: false,
            corsProxyUrl: CORS_PROXY_URL,
          });
          ds = loaded.dataSource;
        } else if (spec.kind === 'gramps') {
          ds = await loadGrampsDataSource(spec.url, {
            rootPersonId: preferredRoot,
          });
        } else {
          const onWt = isWikiTreeAuthHost();
          const wt = new WikiTreeDataSource({
            rootWikiTreeId: spec.wikitreeId,
            appId: 'topola-studio',
            useCorsProxy: !onWt,
            onWikiTreeDomain: onWt,
            allowCorsProxyFallback: false,
            corsProxyUrl: CORS_PROXY_URL,
            ...(onWt ? { fetchImpl: createCredentialedWikiTreeFetch() } : {}),
          });
          candidate = wt;
          wtRootProfile = await wt.validateRoot();
          ds = wt;
        }

        if (spec.kind === 'local' && !options?.allowLinkedImages) ds = localMediaOnly(ds);
        candidate = ds;
        if (seq !== sourceSeqRef.current) {
          ds.dispose();
          return null;
        }

        const info = ds.getSourceInfo();
        const defaultRoot = await ds.getDefaultRootPersonId();
        if (seq !== sourceSeqRef.current) {
          ds.dispose();
          return null;
        }

        if (info.personCount === 0 || (ds.isEager && defaultRoot === null)) {
          throw new CodedError(
            i18n.t('errNoIndividuals', { lng: localeRef.current }),
            'NO_INDIVIDUALS',
          );
        }

        const canUseRootHistory = !isStaticMode && !embed;
        const rememberedRoot =
          !preferredRoot && canUseRootHistory ? getRememberedRootPersonId(spec) : null;
        const requestedRoot = preferredRoot ?? rememberedRoot;
        let validRoot = requestedRoot ?? defaultRoot;
        let validSelected = preferredSelected ?? validRoot;
        let preloadedPeople: SearchCandidate[] | undefined;
        if (ds.isEager && ds.getSearchablePeople && (requestedRoot || preferredSelected)) {
          preloadedPeople = await ds.getSearchablePeople();
          if (seq !== sourceSeqRef.current) {
            ds.dispose();
            return null;
          }
          const knownIds = new Set(preloadedPeople.map((p) => p.id));
          if (validRoot && !knownIds.has(validRoot)) {
            validRoot = defaultRoot;
          }
          if (validSelected && !knownIds.has(validSelected)) {
            validSelected = validRoot;
          }
        }

        const nextRoot = validRoot;
        const nextSelected = validSelected;

        // Never clear or populate the visible tree's search index during a speculative load.
        const nextSearch = new PersonSearchEngine();
        await nextSearch.indexFromDataSource(
          ds,
          preloadedPeople,
          () => seq === sourceSeqRef.current,
        );
        if (seq !== sourceSeqRef.current) {
          ds.dispose();
          return null;
        }
        if (wtRootProfile) {
          nextSearch.indexWikiTreePeople([wtRootProfile]);
        }
        if (spec.kind === 'wikitree' && wtWatchlistRef.current.length > 0) {
          nextSearch.upsert(watchlistToSearchCandidates(wtWatchlistRef.current));
        }
        // The search proxy has a different identity from the registered bridge.
        const capabilities = getGrampsCapabilities(ds);
        ds = nextSearch.observeDataSource(ds);

        if (!isStaticMode) {
          setRecentDatasets(recordRecentDataset(spec, info.label, info.personCount));
          if (canUseRootHistory && nextRoot) {
            rememberDatasetRootPerson(spec, nextRoot);
          }
        }

        if (options?.resetPluginState) {
          setPanesById((prev) => {
            const next: Record<PaneId, PaneRecord> = {};
            for (const [id, rec] of Object.entries(prev)) {
              next[id] = { ...rec, pluginState: null };
            }
            panesByIdRef.current = next;
            return next;
          });
        }
        if (options?.pushHistory) {
          pendingHistoryPushRef.current = true;
        }

        const prevDs = dataSourceRef.current;
        singletons.searchEngine.clear();
        singletons.searchEngine = nextSearch;
        dataSourceRef.current = ds;
        candidate = undefined;
        setGrampsCapabilities(capabilities);
        setDataSource(ds);
        if (!options?.deferPrevDispose) {
          prevDs?.dispose();
        }
        singletons.mediaProxy.clear();
        singletons.resetQueryCache();
        setSourceSpec(spec);
        sourceSpecRef.current = spec;
        setDismissedWikiTreeProxyBanner(false);
        setRootPersonId(nextRoot);
        rootPersonIdRef.current = nextRoot;
        setSelectedPersonId(nextSelected);
        selectedPersonIdRef.current = nextSelected;
        setDataLoaderOpen(false);
        const sourceCache: SourceCacheStatus =
          spec.kind === 'url' || spec.kind === 'wikitree' || spec.kind === 'gramps'
            ? 'fetched'
            : spec.kind === 'local'
              ? options?.fromUpload
                ? 'uploaded'
                : 'cached'
              : 'bundled';
        if (spec.kind !== 'invalid') {
          trackSourceLoad(spec.kind, sourceCache);
        }
        return { ds, prevDs, nextRoot, nextSelected };
      } catch (err) {
        candidate?.dispose();
        if (seq !== sourceSeqRef.current) return null;
        setFailedSource(spec);
        const msg = formatSourceError(spec, err, localeRef.current, Boolean(wtUserRef.current));
        setSourceError(msg);
        if (
          spec.kind === 'wikitree' &&
          (err as { code?: string })?.code === 'PRIVATE_PROFILE' &&
          onWikiTreeAuthHost &&
          !wtUserRef.current
        ) {
          setWtAuthPromptForError(true);
        }
        if (shouldOfferCorsProxy(spec, err) && spec.kind === 'url') {
          setCorsRetrySpec({ ...spec, useCorsProxy: true });
        }
        if (
          !isStaticMode &&
          options?.openLoaderOnError !== false &&
          dataSourceRef.current &&
          spec.kind !== 'demo'
        ) {
          setDataLoaderOpen(true);
        }
        return null;
      } finally {
        if (seq === sourceSeqRef.current) {
          setSourceLoading(false);
        }
      }
    },
    [
      dataSourceRef,
      embed,
      isStaticMode,
      localeRef,
      onWikiTreeAuthHost,
      panesByIdRef,
      pendingHistoryPushRef,
      rootPersonIdRef,
      selectedPersonIdRef,
      setDataLoaderOpen,
      setDataSource,
      setDismissedWikiTreeProxyBanner,
      setPanesById,
      setRootPersonId,
      setSelectedPersonId,
      setSourceSpec,
      setWorkspaceToastError,
      singletons,
      sourceSeqRef,
      sourceSpecRef,
      wtUserRef,
      wtWatchlistRef,
    ],
  );

  const handleUploadFileToStore = useCallback(
    async (file: File, uploadSeq: number) => {
      const buf = await file.arrayBuffer();
      if (buf.byteLength === 0) {
        throw new CodedError(
          i18n.t('errNoIndividuals', { lng: localeRef.current }),
          'NO_INDIVIDUALS',
        );
      }
      const existing = (await singletons.treeStore.listStoredTrees()).find(
        (t) => t.filename === file.name,
      );
      if (uploadSeq !== sourceSeqRef.current) return null;
      // Published 0.2.6 persists before returning metadata. Check a replacement before
      // handing the store an existing ID: deleting an invalid save cannot roll it back.
      if (existing) {
        const preview = GedcomDataSource.fromBuffer(existing.id, file.name, buf);
        try {
          if (!preview.individualCount || !(await preview.getDefaultRootPersonId())) {
            throw new CodedError(
              i18n.t('errNoIndividuals', { lng: localeRef.current }),
              'NO_INDIVIDUALS',
            );
          }
        } finally {
          preview.dispose();
        }
      }
      if (uploadSeq !== sourceSeqRef.current) return null;
      const saved = await singletons.treeStore.saveFile(file.name, buf, existing?.id);
      if (saved.metadata.individualCount === 0) {
        saved.dataSource.dispose();
        try {
          if (!existing) await singletons.treeStore.deleteTree(saved.metadata.id);
        } catch {
          // ignore cleanup failure
        }
        await refreshStoredTrees();
        throw new CodedError(
          i18n.t('errNoIndividuals', { lng: localeRef.current }),
          'NO_INDIVIDUALS',
        );
      }
      await refreshStoredTrees();
      return {
        id: saved.metadata.id,
        filename: saved.metadata.filename,
        count: saved.metadata.individualCount,
        dataSource: saved.dataSource,
      };
    },
    [localeRef, refreshStoredTrees, singletons, sourceSeqRef],
  );

  const createUploadHandler = useCallback(
    (
      onSwitchSource: (
        spec: SourceSpec,
        options?: {
          openLoaderOnError?: boolean;
          fromUpload?: boolean;
          preloadedDataSource?: DataSource;
          allowLinkedImages?: boolean;
        },
      ) => Promise<void>,
    ) =>
      async (file: File, options?: { fromGlobalDrop?: boolean; allowLinkedImages?: boolean }) => {
        const uploadSeq = ++sourceSeqRef.current;
        resetDrag();
        setSourceLoading(true);
        setSourceError(null);
        setFailedSource(null);
        setWorkspaceToastError(null);
        try {
          const saved = await handleUploadFileToStore(file, uploadSeq);
          if (!saved) return;
          if (uploadSeq !== sourceSeqRef.current) {
            saved.dataSource.dispose();
            return;
          }
          await onSwitchSource(
            { kind: 'local', treeId: saved.id },
            {
              openLoaderOnError: Boolean(dataSourceRef.current),
              fromUpload: true,
              allowLinkedImages: options?.allowLinkedImages,
              preloadedDataSource: saved.dataSource,
            },
          );
        } catch (err) {
          if (uploadSeq !== sourceSeqRef.current) return;
          const msg = err instanceof Error ? err.message : String(err);
          setSourceError(msg);
          if (options?.fromGlobalDrop && dataSourceRef.current) {
            setWorkspaceToastError(
              `${i18n.t('errUploadFailed', { lng: localeRef.current })}: ${msg}`,
            );
          }
          setSourceLoading(false);
        }
      },
    [
      dataSourceRef,
      handleUploadFileToStore,
      localeRef,
      resetDrag,
      setWorkspaceToastError,
      sourceSeqRef,
    ],
  );

  const handleDeleteStoredTree = useCallback(
    async (id: string, onActiveTreeDeleted: () => void) => {
      try {
        await singletons.treeStore.deleteTree(id);
        await refreshStoredTrees();
        if (sourceSpecRef.current.kind === 'local' && sourceSpecRef.current.treeId === id) {
          onActiveTreeDeleted();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setSourceError(msg);
        setWorkspaceToastError(msg);
      }
    },
    [refreshStoredTrees, setWorkspaceToastError, singletons, sourceSpecRef],
  );

  return {
    storedTrees,
    grampsCapabilities,
    recentDatasets,
    sourceLoading,
    sourceError,
    failedSource,
    corsRetrySpec,
    wtAuthPromptForError,
    setWtAuthPromptForError,
    clearSourceErrors,
    cancelSourceLoad,
    refreshStoredTrees,
    activateSourceSpec,
    createUploadHandler,
    handleDeleteStoredTree,
  };
}
