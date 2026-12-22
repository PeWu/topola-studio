import { isLoopbackUrl } from './gramps-bridge.js';
import type { SourceSpec } from './url-state.js';
import { isWikiTreeAuthHost } from './wikitree-auth.js';

const STORAGE_KEY = 'topola-studio:recent-datasets:v1';
const MAX_RECENT = 6;
const SENSITIVE_QUERY_PARAM_RE =
  /^(token|access_token|auth|authcode|key|api_?key|sig|signature|secret|password|pwd|code|x-amz-.*|googleaccessid)$/i;

function getRecentStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  // On shared-origin apps.wikitree.com, isolate recent dataset history to sessionStorage so
  // other third-party WikiTree apps on the same origin cannot read local filenames or URLs.
  return isWikiTreeAuthHost() ? window.sessionStorage : window.localStorage;
}

/** Metadata for a recently opened non-sample genealogy dataset persisted in `localStorage`. */
export interface RecentDatasetEntry {
  key: string;
  spec: SourceSpec;
  label: string;
  personCount?: number;
  usedAt: number;
}

/** Returns a unique string key identifying a dataset `SourceSpec`. */
export function sourceSpecKey(spec: SourceSpec): string {
  switch (spec.kind) {
    case 'demo':
      return 'demo';
    case 'preset':
      return `preset:${spec.presetId}`;
    case 'local':
      return `local:${spec.treeId}`;
    case 'url':
      return `url:${spec.url}`;
    case 'wikitree':
      return `wikitree:${spec.wikitreeId}`;
    case 'gramps':
      return `gramps:${spec.url}`;
    case 'invalid':
      return `invalid:${spec.raw}`;
  }
}

function isSampleSpec(spec: SourceSpec): boolean {
  return spec.kind === 'demo' || spec.kind === 'preset' || spec.kind === 'invalid';
}

function isEphemeralLoopbackSpec(spec: SourceSpec): boolean {
  if (spec.kind === 'gramps') {
    return isLoopbackUrl(spec.url);
  }
  if (spec.kind === 'url' && isLoopbackUrl(spec.url)) {
    try {
      const parsed = new URL(spec.url);
      // Skip ephemeral tokenized local bridge URLs (e.g. Gramps Tier 1 `/s/<token>/tree.ged`)
      return /^\/s\/[^/]+\//i.test(parsed.pathname);
    } catch {
      return false;
    }
  }
  return false;
}

function sanitizeSpecForStorage(spec: SourceSpec): SourceSpec | null {
  if (spec.kind !== 'url' && spec.kind !== 'gramps') return spec;
  if (isEphemeralLoopbackSpec(spec)) {
    return null;
  }
  try {
    const parsed = new URL(spec.url);
    if (parsed.username || parsed.password) {
      return null;
    }
    for (const key of parsed.searchParams.keys()) {
      if (SENSITIVE_QUERY_PARAM_RE.test(key)) {
        return null;
      }
    }
    parsed.hash = '';
    return { ...spec, url: parsed.toString() };
  } catch {
    return spec;
  }
}

function isValidStoredSpec(spec: unknown): spec is SourceSpec {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return false;
  const s = spec as Record<string, unknown>;
  switch (s.kind) {
    case 'local':
      return typeof s.treeId === 'string' && s.treeId.length > 0;
    case 'url':
    case 'gramps':
      return typeof s.url === 'string' && s.url.length > 0;
    case 'wikitree':
      return typeof s.wikitreeId === 'string' && s.wikitreeId.length > 0;
    default:
      return false;
  }
}

function isValidRecentEntry(item: unknown): item is RecentDatasetEntry {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const e = item as Record<string, unknown>;
  return (
    typeof e.key === 'string' &&
    e.key.length > 0 &&
    typeof e.label === 'string' &&
    typeof e.usedAt === 'number' &&
    Number.isFinite(e.usedAt) &&
    isValidStoredSpec(e.spec) &&
    !isSampleSpec(e.spec)
  );
}

/** Loads recently used non-sample datasets from browser storage. */
export function loadRecentDatasets(): RecentDatasetEntry[] {
  try {
    const storage = getRecentStorage();
    if (!storage) return [];
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidRecentEntry);
  } catch {
    return [];
  }
}

function saveRecentDatasets(entries: RecentDatasetEntry[]): void {
  try {
    getRecentStorage()?.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

/** Adds or promotes a dataset in the recent list (ignoring built-in samples and credentialed URLs) and returns the updated list. */
export function recordRecentDataset(
  spec: SourceSpec,
  label: string,
  personCount?: number,
): RecentDatasetEntry[] {
  if (spec.kind === 'local' && isWikiTreeAuthHost()) return loadRecentDatasets();
  if (isSampleSpec(spec)) {
    return loadRecentDatasets();
  }
  const sanitizedSpec = sanitizeSpecForStorage(spec);
  if (!sanitizedSpec) {
    return loadRecentDatasets();
  }
  const key = sourceSpecKey(sanitizedSpec);
  const existing = loadRecentDatasets().filter((e) => e.key !== key);
  const next: RecentDatasetEntry[] = [
    { key, spec: sanitizedSpec, label, personCount, usedAt: Date.now() },
    ...existing,
  ].slice(0, MAX_RECENT);
  saveRecentDatasets(next);
  return next;
}

/** Removes a recent dataset entry by its key and returns the updated list. */
export function removeRecentDatasetByKey(key: string): RecentDatasetEntry[] {
  const next = loadRecentDatasets().filter((e) => e.key !== key);
  saveRecentDatasets(next);
  return next;
}

/** Only prune on a successful storage listing. A failed read is not evidence of deletion. */
export function pruneMissingLocalTrees(treeIds: readonly string[]): RecentDatasetEntry[] {
  const ids = new Set(treeIds);
  const current = loadRecentDatasets();
  const next = current.filter(({ spec }) => spec.kind !== 'local' || ids.has(spec.treeId));
  if (next.length !== current.length) saveRecentDatasets(next);
  return next;
}
