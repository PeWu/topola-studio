import type { SourceSpec } from './url-state.js';

const STORAGE_KEY = 'topola-studio:recent-datasets:v1';
const MAX_RECENT = 6;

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
    case 'invalid':
      return `invalid:${spec.raw}`;
  }
}

function isSampleSpec(spec: SourceSpec): boolean {
  return spec.kind === 'demo' || spec.kind === 'preset' || spec.kind === 'invalid';
}

/** Loads recently used non-sample datasets from `localStorage`. */
export function loadRecentDatasets(): RecentDatasetEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as RecentDatasetEntry[]).filter((e) => e && e.spec && !isSampleSpec(e.spec));
  } catch {
    return [];
  }
}

function saveRecentDatasets(entries: RecentDatasetEntry[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

/** Adds or promotes a dataset in the recent list (ignoring built-in samples) and returns the updated list. */
export function recordRecentDataset(
  spec: SourceSpec,
  label: string,
  personCount?: number,
): RecentDatasetEntry[] {
  if (isSampleSpec(spec)) {
    return loadRecentDatasets();
  }
  const key = sourceSpecKey(spec);
  const existing = loadRecentDatasets().filter((e) => e.key !== key);
  const next: RecentDatasetEntry[] = [
    { key, spec, label, personCount, usedAt: Date.now() },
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
