import { validatePluginManifest } from '@oaksjs/plugin/manifest';
import type { PluginManifest } from '@oaksjs/plugin/types';
import { isWikiTreeAuthHost } from './wikitree-auth.js';

/**
 * App-level display order for featured plugins in Topola Studio, overriding the
 * registry feed's default alphabetical ordering. Unlisted plugins follow in their
 * original registry order.
 */
const PREFERRED_PLUGIN_ORDER: readonly string[] = [
  'topola-oaks',
  'person-info-oaks',
  'person-list-oaks',
];

/** Plugin manifest enriched with catalog metadata and URL resolution context. */
export interface RegistryPluginEntry extends PluginManifest {
  curated: boolean;
  githubStars?: number;
  /** Optional dark-theme variant of `previewImage` (2:1 card thumbnail). */
  previewImageDark?: string;
  /** Optional square (1:1) detail-crop thumbnail for compact/collapsed rails. */
  previewIcon?: string;
  /** Optional dark-theme variant of `previewIcon`. */
  previewIconDark?: string;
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

/** Error thrown when a registry or custom manifest URL uses a disallowed protocol. */
export class RegistryUrlProtocolError extends Error {
  readonly protocol: string;

  constructor(protocol: string) {
    super(`Unsupported registry URL protocol: ${protocol}`);
    this.name = 'RegistryUrlProtocolError';
    this.protocol = protocol;
  }
}

/** Result of loading and validating a remote plugin registry feed. */
interface LoadedRegistry {
  plugins: RegistryPluginEntry[];
  registryUrl: string;
}

const DEFAULT_REGISTRY_URL = 'https://pewu.github.io/oaks-registry/registry.json';
const REGISTRY_URL_META_NAME = 'topola-registry-url';
const CUSTOM_PLUGINS_STORAGE_KEY = 'topola-studio:custom-plugins:v1';
const SAFE_RASTER_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;

function normalizeMetaUrlValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Ignore unexpanded Caddy template placeholders (e.g. when served outside Docker/Caddy).
  if (trimmed.includes('{{') || trimmed.includes('}}')) return null;
  return trimmed;
}

/**
 * Reads the configured default plugin registry URL.
 *
 * Precedence:
 * 1. Runtime `<meta name="topola-registry-url" content="...">` (populated by Caddy's `templates`
 *    directive from `REGISTRY_URL` in Docker deployments).
 * 2. Build-time `VITE_REGISTRY_URL` environment variable.
 * 3. Built-in default (`https://pewu.github.io/oaks-registry/registry.json`).
 */
export function getConfiguredRegistryUrl(): string {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector(`meta[name="${REGISTRY_URL_META_NAME}"]`);
    const fromMeta = normalizeMetaUrlValue(meta?.getAttribute('content'));
    if (fromMeta) return fromMeta;
  }
  const fromEnv = normalizeMetaUrlValue(import.meta.env.VITE_REGISTRY_URL as string | undefined);
  return fromEnv ?? DEFAULT_REGISTRY_URL;
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function isSameOriginHttp(url: URL): boolean {
  if (url.protocol !== 'http:' || typeof window === 'undefined') return false;
  try {
    return url.origin === new URL(window.location.href).origin;
  } catch {
    return false;
  }
}

function isLocalHttpAllowedByHost(): boolean {
  return (
    Boolean(import.meta.env.DEV) ||
    (typeof window !== 'undefined' && isLoopbackHost(window.location.hostname))
  );
}

function getCustomPluginStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  // On shared-origin apps.wikitree.com, isolate custom plugin entries to sessionStorage so
  // other third-party WikiTree apps on the same origin cannot inject catalog entries.
  return isWikiTreeAuthHost() ? window.sessionStorage : window.localStorage;
}

function isAllowedRegistryUrl(url: URL, allowLocalHttp: boolean): boolean {
  if (url.protocol === 'https:') return true;
  if (isSameOriginHttp(url)) return true;
  if (allowLocalHttp && url.protocol === 'http:' && isLoopbackHost(url.hostname)) return true;
  return false;
}

/** Returns `true` when a custom manifest or registry URL uses `https://` (or loopback `http://` when permitted). */
export function isAllowedPluginUrl(
  rawUrl: string,
  options?: { allowLocalHttp?: boolean },
): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const allowLocalHttp = options?.allowLocalHttp ?? isLocalHttpAllowedByHost();
  try {
    const parsed = new URL(trimmed);
    return isAllowedRegistryUrl(parsed, allowLocalHttp);
  } catch {
    return false;
  }
}

/** Unique selection key matching `activePluginParam` (manifest URL for custom plugins, `id` for registry plugins). */
export function pluginEntryKey(entry: RegistryPluginEntry): string {
  return entry.customManifestUrl ?? entry.id;
}

/** Resolves a plugin image URL (previewImage or screenshot) against `manifestBaseUrl`. */
export function resolvePluginAssetUrl(
  rawUrl: string | undefined,
  manifestBaseUrl: string,
  options?: { allowLocalHttp?: boolean },
): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (SAFE_RASTER_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }
  const allowLocalHttp = options?.allowLocalHttp ?? isLocalHttpAllowedByHost();
  try {
    const resolved = new URL(trimmed, manifestBaseUrl);
    if (resolved.protocol === 'https:' || isSameOriginHttp(resolved)) {
      return resolved.href;
    }
    if (allowLocalHttp && resolved.protocol === 'http:' && isLoopbackHost(resolved.hostname)) {
      return resolved.href;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** Resolves a plugin preview thumbnail for the active theme and layout variant (`card` 2:1 or `icon` 1:1). */
export function resolvePluginPreviewUrl(
  plugin: Pick<
    RegistryPluginEntry,
    'previewImage' | 'previewImageDark' | 'previewIcon' | 'previewIconDark' | 'manifestBaseUrl'
  >,
  effectiveTheme: 'light' | 'dark',
  variant: 'card' | 'icon' = 'card',
  options?: { allowLocalHttp?: boolean },
): { url: string | undefined; isDarkAsset: boolean } {
  const resolve = (raw: string | undefined) =>
    resolvePluginAssetUrl(raw, plugin.manifestBaseUrl, options);

  if (variant === 'icon') {
    if (effectiveTheme === 'dark') {
      const darkIcon = resolve(plugin.previewIconDark);
      if (darkIcon) return { url: darkIcon, isDarkAsset: true };
      const darkCard = resolve(plugin.previewImageDark);
      if (darkCard) return { url: darkCard, isDarkAsset: true };
    }
    const lightIcon = resolve(plugin.previewIcon);
    if (lightIcon) return { url: lightIcon, isDarkAsset: false };
    return { url: resolve(plugin.previewImage), isDarkAsset: false };
  }

  if (effectiveTheme === 'dark') {
    const darkCard = resolve(plugin.previewImageDark);
    if (darkCard) return { url: darkCard, isDarkAsset: true };
  }
  return { url: resolve(plugin.previewImage), isDarkAsset: false };
}

/** Strips registry catalog metadata and Studio-only preview fields to a strict `PluginManifest`. */
export function extractPluginManifest(entry: RegistryPluginEntry): PluginManifest {
  const {
    curated: _c,
    githubStars: _s,
    previewImageDark: _pd,
    previewIcon: _pi,
    previewIconDark: _pid,
    manifestBaseUrl: _b,
    customManifestUrl: _u,
    ...manifest
  } = entry;
  return manifest;
}

/** Loads and re-validates saved custom plugin entries from browser storage. */
export function loadSavedCustomPlugins(options?: {
  allowLocalHttpNetworkAccess?: boolean;
}): RegistryPluginEntry[] {
  try {
    const storage = getCustomPluginStorage();
    if (!storage) return [];
    const raw = storage.getItem(CUSTOM_PLUGINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: RegistryPluginEntry[] = [];
    const seenUrls = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const customManifestUrl =
        typeof item.customManifestUrl === 'string' ? item.customManifestUrl.trim() : '';
      if (
        !customManifestUrl ||
        seenUrls.has(customManifestUrl) ||
        !isAllowedPluginUrl(customManifestUrl, {
          allowLocalHttp: options?.allowLocalHttpNetworkAccess,
        })
      ) {
        continue;
      }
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

/** Persists custom plugin entries to browser storage. */
export function saveCustomPlugins(entries: RegistryPluginEntry[]): void {
  try {
    getCustomPluginStorage()?.setItem(CUSTOM_PLUGINS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function preferredOrderIndex(id: string): number {
  const idx = PREFERRED_PLUGIN_ORDER.indexOf(id);
  return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
}

/** Fetches and validates the plugin registry from `overrideUrl`, runtime/build-time config, or the default feed. */
export async function loadPluginRegistry(
  overrideUrl?: string,
  options?: { allowLocalHttpNetworkAccess?: boolean },
): Promise<LoadedRegistry> {
  const defaultConfigured = getConfiguredRegistryUrl();
  const trimmedOverride = overrideUrl?.trim() || undefined;
  const configured = trimmedOverride || defaultConfigured;
  const allowLocalHttp = Boolean(options?.allowLocalHttpNetworkAccess);

  const baseHref = typeof window !== 'undefined' ? window.location.href : DEFAULT_REGISTRY_URL;
  const parsedUrl = new URL(configured, baseHref);
  if (!isAllowedRegistryUrl(parsedUrl, allowLocalHttp)) {
    throw new RegistryUrlProtocolError(parsedUrl.protocol);
  }
  const resolvedUrl = parsedUrl.href;
  const trustedDefaultUrl = new URL(defaultConfigured, baseHref).href;
  const isTrustedRegistry = resolvedUrl === trustedDefaultUrl;

  const fetchInit: RequestInit | undefined =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? { signal: AbortSignal.timeout(15_000) }
      : undefined;
  const resp = fetchInit ? await fetch(resolvedUrl, fetchInit) : await fetch(resolvedUrl);
  if (!resp.ok) {
    throw new RegistryFetchError(resp.status, resolvedUrl);
  }
  const raw = (await resp.json()) as unknown;
  const rawPlugins =
    raw && typeof raw === 'object' && Array.isArray((raw as { plugins?: unknown }).plugins)
      ? ((raw as { plugins: unknown[] }).plugins as unknown[])
      : [];
  const plugins: RegistryPluginEntry[] = [];

  for (const item of rawPlugins) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const {
      curated,
      githubStars,
      previewImageDark,
      previewIcon,
      previewIconDark,
      ...manifestFields
    } = record;
    const validation = validatePluginManifest(manifestFields, {
      allowLocalHttpNetworkAccess: options?.allowLocalHttpNetworkAccess,
    });
    if (validation.valid && validation.manifest) {
      plugins.push({
        ...validation.manifest,
        ...(typeof previewImageDark === 'string' ? { previewImageDark } : {}),
        ...(typeof previewIcon === 'string' ? { previewIcon } : {}),
        ...(typeof previewIconDark === 'string' ? { previewIconDark } : {}),
        // Never allow an untrusted ?registry= override to mark plugins as curated (bypassing Security Gate).
        curated: isTrustedRegistry ? curated !== false : false,
        githubStars: typeof githubStars === 'number' ? githubStars : undefined,
        manifestBaseUrl: resolvedUrl,
      });
    } else {
      console.warn(
        `Skipping invalid registry plugin "${String(record.id ?? 'unknown')}":`,
        validation.errors,
      );
    }
  }

  plugins.sort((a, b) => preferredOrderIndex(a.id) - preferredOrderIndex(b.id));

  return { plugins, registryUrl: resolvedUrl };
}
