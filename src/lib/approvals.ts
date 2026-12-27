import type { PluginManifest } from '@oaksjs/plugin/types';
import type { SourceSpec } from './url-state.js';
import { isWikiTreeAuthHost } from './wikitree-auth.js';

const STORAGE_KEY = 'topola-studio:plugin-approvals:v1';

/** Dataset sensitivity tier used to avoid carrying demo approvals into private/user datasets. */
export type ApprovalDatasetScope = 'public' | 'private';

/** Persisted or session-scoped user approval allowing a custom or network-enabled plugin to run. */
export interface PluginApprovalRecord {
  /** Keyed by (manifestIdentity, sha256, sortedNetworkAccess) so any hash or domain change re-prompts. */
  approvalKey: string;
  identity: string;
  title: string;
  bundleUrl: string;
  sha256: string;
  networkAccess: string[];
  isCustom: boolean;
  approvedAt: number;
  /** Originating registry URL when approved from a non-curated registry feed. */
  registryUrl?: string;
  /** Highest dataset tier approved (`public` = demo/preset only; `private` = any dataset). */
  datasetScope?: ApprovalDatasetScope;
  /** `true` for in-memory approvals that are not persisted across reloads. */
  sessionOnly?: boolean;
}

const sessionApprovals = new Map<string, PluginApprovalRecord>();

/** Classifies a dataset source as `public` (built-in demo/preset) or `private` (user-supplied/remote/auth). */
export function getApprovalDatasetScope(source: SourceSpec): ApprovalDatasetScope {
  return source.kind === 'demo' || source.kind === 'preset' ? 'public' : 'private';
}

function getApprovalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  // On shared-origin apps.wikitree.com, isolate plugin approvals to sessionStorage so other
  // third-party WikiTree apps on the same origin cannot persistently pre-approve untrusted plugins.
  return isWikiTreeAuthHost() ? window.sessionStorage : window.localStorage;
}

/** Builds a deterministic, collision-free cache key from plugin identity, bundle hash, and sorted network domains. */
function computeApprovalKey(
  identity: string,
  sha256: string,
  networkAccess: readonly string[],
): string {
  const sortedNet = [...networkAccess].sort();
  return JSON.stringify([identity, sha256, sortedNet]);
}

function isValidDatasetScope(value: unknown): value is ApprovalDatasetScope {
  return value === 'public' || value === 'private';
}

function isValidApprovalRecord(item: unknown): item is PluginApprovalRecord {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.approvalKey === 'string' &&
    typeof r.identity === 'string' &&
    typeof r.title === 'string' &&
    typeof r.bundleUrl === 'string' &&
    typeof r.sha256 === 'string' &&
    Array.isArray(r.networkAccess) &&
    r.networkAccess.every((n) => typeof n === 'string') &&
    typeof r.isCustom === 'boolean' &&
    typeof r.approvedAt === 'number' &&
    Number.isFinite(r.approvedAt) &&
    (r.registryUrl === undefined || typeof r.registryUrl === 'string') &&
    (r.datasetScope === undefined || isValidDatasetScope(r.datasetScope))
  );
}

function loadPersistedApprovals(): PluginApprovalRecord[] {
  try {
    const storage = getApprovalStorage();
    if (!storage) return [];
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(isValidApprovalRecord).map(({ sessionOnly: _s, ...rec }) => rec)
      : [];
  } catch {
    return [];
  }
}

function saveApprovals(records: PluginApprovalRecord[]): void {
  try {
    const persisted = records.map(({ sessionOnly: _s, ...rec }) => rec);
    getApprovalStorage()?.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // ignore storage quota errors
  }
}

function isScopeSufficient(
  approvedScope: ApprovalDatasetScope | undefined,
  requestedScope: ApprovalDatasetScope | undefined,
  hasNetwork: boolean,
): boolean {
  if (!hasNetwork) return true;
  if (requestedScope !== 'private') return true;
  // Legacy records without datasetScope remain valid; explicit `public` approvals re-prompt on private data.
  return approvedScope !== 'public';
}

function scopeRank(scope: ApprovalDatasetScope | undefined): number {
  return scope === 'public' ? 1 : 2;
}

/** Loads all stored plugin approval records (merging in-memory session-only approvals). */
export function loadApprovals(): PluginApprovalRecord[] {
  const byKey = new Map<string, PluginApprovalRecord>();
  for (const rec of loadPersistedApprovals()) {
    byKey.set(rec.approvalKey, rec);
  }
  for (const [key, rec] of sessionApprovals.entries()) {
    const existing = byKey.get(key);
    if (!existing || scopeRank(rec.datasetScope) > scopeRank(existing.datasetScope)) {
      byKey.set(key, rec);
    }
  }
  return Array.from(byKey.values()).sort((a, b) => b.approvedAt - a.approvedAt);
}

/** Returns `true` if the plugin either requires no security gate or already has a matching approval. */
export function hasPluginApproval(
  manifest: PluginManifest,
  options: { identity: string; isCustom: boolean; datasetScope?: ApprovalDatasetScope },
): boolean {
  const needsGate = options.isCustom || manifest.networkAccess.length > 0;
  if (!needsGate) return true;
  const key = computeApprovalKey(options.identity, manifest.sha256, manifest.networkAccess);
  const hasNetwork = manifest.networkAccess.length > 0;
  const candidates: PluginApprovalRecord[] = [];
  const sessionRec = sessionApprovals.get(key);
  if (sessionRec) candidates.push(sessionRec);
  for (const rec of loadPersistedApprovals()) {
    if (rec.approvalKey === key) candidates.push(rec);
  }
  return candidates.some((r) =>
    isScopeSufficient(r.datasetScope, options.datasetScope, hasNetwork),
  );
}

/** Records (or refreshes) approval for a plugin manifest and returns the updated approval list. */
export function recordPluginApproval(
  manifest: PluginManifest,
  options: {
    identity: string;
    isCustom: boolean;
    registryUrl?: string;
    datasetScope?: ApprovalDatasetScope;
    persist?: boolean;
  },
): PluginApprovalRecord[] {
  const key = computeApprovalKey(options.identity, manifest.sha256, manifest.networkAccess);
  const persist = options.persist !== false;
  const requestedScope: ApprovalDatasetScope = options.datasetScope ?? 'private';

  if (persist) {
    const persisted = loadPersistedApprovals();
    const prev = persisted.find((r) => r.approvalKey === key);
    const mergedScope: ApprovalDatasetScope =
      prev && scopeRank(prev.datasetScope) > scopeRank(requestedScope)
        ? (prev.datasetScope ?? 'private')
        : requestedScope;
    const record: PluginApprovalRecord = {
      approvalKey: key,
      identity: options.identity,
      title: manifest.title,
      bundleUrl: manifest.bundleUrl,
      sha256: manifest.sha256,
      networkAccess: [...manifest.networkAccess].sort(),
      isCustom: options.isCustom,
      approvedAt: Date.now(),
      datasetScope: mergedScope,
      ...(options.registryUrl ? { registryUrl: options.registryUrl } : {}),
    };
    saveApprovals([record, ...persisted.filter((r) => r.approvalKey !== key)]);
    sessionApprovals.delete(key);
    return loadApprovals();
  }

  const prevSession = sessionApprovals.get(key);
  const mergedScope: ApprovalDatasetScope =
    prevSession && scopeRank(prevSession.datasetScope) > scopeRank(requestedScope)
      ? (prevSession.datasetScope ?? 'private')
      : requestedScope;
  sessionApprovals.set(key, {
    approvalKey: key,
    identity: options.identity,
    title: manifest.title,
    bundleUrl: manifest.bundleUrl,
    sha256: manifest.sha256,
    networkAccess: [...manifest.networkAccess].sort(),
    isCustom: options.isCustom,
    approvedAt: Date.now(),
    datasetScope: mergedScope,
    sessionOnly: true,
    ...(options.registryUrl ? { registryUrl: options.registryUrl } : {}),
  });
  return loadApprovals();
}

/** Removes a single plugin approval record (persisted and session-only) by its `approvalKey`. */
export function revokePluginApproval(approvalKey: string): PluginApprovalRecord[] {
  sessionApprovals.delete(approvalKey);
  const next = loadPersistedApprovals().filter((r) => r.approvalKey !== approvalKey);
  saveApprovals(next);
  return loadApprovals();
}

/** Clears all persisted and session-only plugin approvals. */
export function clearAllPluginApprovals(): PluginApprovalRecord[] {
  sessionApprovals.clear();
  saveApprovals([]);
  return [];
}
