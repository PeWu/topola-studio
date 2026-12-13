import type { PluginManifest } from '@oaksjs/plugin/types';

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
}

/** Builds a deterministic cache key from plugin identity, bundle hash, and sorted network domains. */
export function computeApprovalKey(
  identity: string,
  sha256: string,
  networkAccess: readonly string[],
): string {
  const sortedNet = [...networkAccess].sort().join(',');
  return `${identity}::${sha256}::${sortedNet}`;
}

/** Loads all stored plugin approval records from `localStorage`. */
export function loadApprovals(): PluginApprovalRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PluginApprovalRecord[]) : [];
  } catch {
    return [];
  }
}

function saveApprovals(records: PluginApprovalRecord[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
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
  options: { identity: string; isCustom: boolean },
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
