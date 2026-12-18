import { validatePluginManifest } from '@oaksjs/plugin/manifest';
import type { PluginManifest } from '@oaksjs/plugin/types';

/**
 * App-level display order for featured plugins in Topola Studio, overriding the
 * registry feed's default alphabetical ordering. Unlisted plugins follow in their
 * original registry order.
 */
const PREFERRED_PLUGIN_ORDER: readonly string[] = [
  'topola-oaks',
  'person-info-oaks',
  'arbre-o-matic-oaks',
];

/** Plugin manifest enriched with catalog metadata and URL resolution context. */
export interface RegistryPluginEntry extends PluginManifest {
  curated: boolean;
  githubStars?: number;
  /** Resolved base URL for relative `bundleUrl` entries. */
  manifestBaseUrl: string;
  /** Present when loaded from a user-supplied custom manifest URL. */
  customManifestUrl?: string;
}

/** Error thrown when fetching the plugin registry returns a non-OK HTTP response. */
export class RegistryFetchError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(status: number, url: string) {
    super(`Failed to fetch plugin registry (${status}): ${url}`);
    this.name = 'RegistryFetchError';
    this.status = status;
    this.url = url;
  }
}

/** Result of loading and validating a remote plugin registry feed. */
export interface LoadedRegistry {
  plugins: RegistryPluginEntry[];
  registryUrl: string;
}

const CUSTOM_PLUGINS_STORAGE_KEY = 'topola-studio:custom-plugins:v1';

/** Unique selection key matching `activePluginParam` (manifest URL for custom plugins, `id` for registry plugins). */
export function pluginEntryKey(entry: RegistryPluginEntry): string {
  return entry.customManifestUrl ?? entry.id;
}

/** Resolves a plugin image URL (previewImage or screenshot) against `manifestBaseUrl`. */
export function resolvePluginAssetUrl(
  rawUrl: string | undefined,
  manifestBaseUrl: string,
): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  try {
    return new URL(trimmed, manifestBaseUrl).href;
  } catch {
    return trimmed;
  }
}

/** Strips registry catalog metadata (`curated`, `githubStars`, `manifestBaseUrl`, `customManifestUrl`) to a strict `PluginManifest`. */
export function extractPluginManifest(entry: RegistryPluginEntry): PluginManifest {
  const {
    curated: _c,
    githubStars: _s,
    manifestBaseUrl: _b,
    customManifestUrl: _u,
    ...manifest
  } = entry;
  return manifest;
}

/** Loads and re-validates saved custom plugin entries from `localStorage`. */
export function loadSavedCustomPlugins(options?: {
  allowLocalHttpNetworkAccess?: boolean;
}): RegistryPluginEntry[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PLUGINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: RegistryPluginEntry[] = [];
    const seenUrls = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const customManifestUrl =
        typeof item.customManifestUrl === 'string' ? item.customManifestUrl.trim() : '';
      if (!customManifestUrl || seenUrls.has(customManifestUrl)) continue;
      const {
        curated: _c,
        githubStars: _s,
        manifestBaseUrl: _b,
        customManifestUrl: _u,
        ...manifestFields
      } = item as Record<string, unknown>;
      const check = validatePluginManifest(manifestFields, {
        allowLocalHttpNetworkAccess: options?.allowLocalHttpNetworkAccess,
      });
      if (check.valid && check.manifest) {
        seenUrls.add(customManifestUrl);
        entries.push({
          ...check.manifest,
          curated: false,
          manifestBaseUrl: customManifestUrl,
          customManifestUrl,
        });
      }
    }
    return entries;
  } catch {
    return [];
  }
}

/** Persists custom plugin entries to `localStorage`. */
export function saveCustomPlugins(entries: RegistryPluginEntry[]): void {
  try {
    window.localStorage.setItem(CUSTOM_PLUGINS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function preferredOrderIndex(id: string): number {
  const idx = PREFERRED_PLUGIN_ORDER.indexOf(id);
  return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
}

/** Fetches and validates the plugin registry from `overrideUrl`, `VITE_REGISTRY_URL`, or the default feed. */
export async function loadPluginRegistry(
  overrideUrl?: string,
  options?: { allowLocalHttpNetworkAccess?: boolean },
): Promise<LoadedRegistry> {
  const configured =
    overrideUrl ||
    (import.meta.env.VITE_REGISTRY_URL as string | undefined) ||
    'https://pewu.github.io/oaks-registry/registry.json';

  const resolvedUrl = new URL(configured, window.location.href).href;
  const resp = await fetch(resolvedUrl);
  if (!resp.ok) {
    throw new RegistryFetchError(resp.status, resolvedUrl);
  }
  const raw = (await resp.json()) as { plugins?: Array<Record<string, unknown>> };
  const plugins: RegistryPluginEntry[] = [];

  for (const item of raw.plugins ?? []) {
    const { curated, githubStars, ...manifestFields } = item;
    const validation = validatePluginManifest(manifestFields, {
      allowLocalHttpNetworkAccess: options?.allowLocalHttpNetworkAccess,
    });
    if (validation.valid && validation.manifest) {
      plugins.push({
        ...validation.manifest,
        curated: curated !== false,
        githubStars: typeof githubStars === 'number' ? githubStars : undefined,
        manifestBaseUrl: resolvedUrl,
      });
    } else {
      console.warn(
        `Skipping invalid registry plugin "${String(item.id ?? 'unknown')}":`,
        validation.errors,
      );
    }
  }

  plugins.sort((a, b) => preferredOrderIndex(a.id) - preferredOrderIndex(b.id));

  return { plugins, registryUrl: resolvedUrl };
}
