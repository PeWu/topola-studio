import type { PluginManifest } from '@oaksjs/plugin/types';
import { isWikiTreeAuthHost } from './wikitree-auth.js';

const STORAGE_KEY = 'topola-studio:plugin-approvals:v1';

/** Persisted user approval allowing a custom or network-enabled plugin to run. */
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
    (r.registryUrl === undefined || typeof r.registryUrl === 'string')
  );
}

/** Loads all stored plugin approval records from storage. */
export function loadApprovals(): PluginApprovalRecord[] {
  try {
    const storage = getApprovalStorage();
    if (!storage) return [];
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidApprovalRecord) : [];
  } catch {
    return [];
  }
}

function saveApprovals(records: PluginApprovalRecord[]): void {
  try {
    getApprovalStorage()?.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

/** Returns `true` if the plugin either requires no security gate or already has a matching approval. */
export function hasPluginApproval(
  manifest: PluginManifest,
  options: { identity: string; isCustom: boolean },
): boolean {
  const needsGate = options.isCustom || manifest.networkAccess.length > 0;
  if (!needsGate) return true;
  const key = computeApprovalKey(options.identity, manifest.sha256, manifest.networkAccess);
  return loadApprovals().some((r) => r.approvalKey === key);
}

/** Records (or refreshes) approval for a plugin manifest and returns the updated approval list. */
export function recordPluginApproval(
  manifest: PluginManifest,
  options: { identity: string; isCustom: boolean; registryUrl?: string },
): PluginApprovalRecord[] {
  const key = computeApprovalKey(options.identity, manifest.sha256, manifest.networkAccess);
  const existing = loadApprovals().filter((r) => r.approvalKey !== key);
  const next: PluginApprovalRecord[] = [
    {
      approvalKey: key,
      identity: options.identity,
      title: manifest.title,
      bundleUrl: manifest.bundleUrl,
      sha256: manifest.sha256,
      networkAccess: [...manifest.networkAccess].sort(),
      isCustom: options.isCustom,
      approvedAt: Date.now(),
      ...(options.registryUrl ? { registryUrl: options.registryUrl } : {}),
    },
    ...existing,
  ];
  saveApprovals(next);
  return next;
}

/** Removes a single plugin approval record by its `approvalKey` and returns the remaining records. */
export function revokePluginApproval(approvalKey: string): PluginApprovalRecord[] {
  const next = loadApprovals().filter((r) => r.approvalKey !== approvalKey);
  saveApprovals(next);
  return next;
}

/** Clears all persisted plugin approvals from `localStorage`. */
export function clearAllPluginApprovals(): PluginApprovalRecord[] {
  saveApprovals([]);
  return [];
}
