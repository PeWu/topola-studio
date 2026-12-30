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

/** Error thrown when a plugin registry response exceeds `MAX_REGISTRY_BYTES`. */
export class RegistryTooLargeError extends Error {
  readonly url: string;
  readonly maxBytes: number;

  constructor(url: string, maxBytes: number) {
    super(`Plugin registry exceeds maximum size (${maxBytes} bytes): ${url}`);
    this.name = 'RegistryTooLargeError';
    this.url = url;
    this.maxBytes = maxBytes;
  }
}

/** Result of loading and validating a remote plugin registry feed. */
interface LoadedRegistry {
  plugins: RegistryPluginEntry[];
  registryUrl: string;
  isCustom: boolean;
}

const DEFAULT_REGISTRY_URL = 'https://pewu.github.io/oaks-registry/registry.json';
const REGISTRY_URL_META_NAME = 'topola-registry-url';
const ALLOW_REGISTRY_OVERRIDE_META_NAME = 'topola-allow-registry-override';
const CUSTOM_PLUGINS_STORAGE_KEY = 'topola-studio:custom-plugins:v1';
const SAFE_RASTER_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;
export const MAX_REGISTRY_BYTES = 2 * 1024 * 1024;
export const MAX_REGISTRY_PLUGINS = 200;

function normalizeMetaUrlValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Ignore unexpanded Caddy template placeholders (e.g. when served outside Docker/Caddy).
  if (trimmed.includes('{{') || trimmed.includes('}}')) return null;
  return trimmed;
}

function parseBooleanFlag(raw: string | null | undefined): boolean | null {
  const normalized = normalizeMetaUrlValue(raw)?.toLowerCase();
  if (!normalized) return null;
  if (normalized === '0' || normalized === 'false') return false;
  if (normalized === '1' || normalized === 'true') return true;
  return null;
}

/**
 * Returns `true` when the `?registry=` query-parameter override is permitted.
 *
 * Precedence:
 * 1. Runtime `<meta name="topola-allow-registry-override" content="...">` (`ALLOW_REGISTRY_OVERRIDE`).
 * 2. Build-time `VITE_ALLOW_REGISTRY_OVERRIDE` (`0`/`false` disables, set in offline builds).
 * 3. Automatically disabled in single-tree static mode (`isStaticMode`).
 * 4. Enabled by default.
 */
export function isRegistryOverrideAllowed(options?: { isStaticMode?: boolean }): boolean {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector(`meta[name="${ALLOW_REGISTRY_OVERRIDE_META_NAME}"]`);
    const fromMeta = parseBooleanFlag(meta?.getAttribute('content'));
    if (fromMeta !== null) return fromMeta;
  }
  const fromEnv = parseBooleanFlag(
    import.meta.env.VITE_ALLOW_REGISTRY_OVERRIDE as string | undefined,
  );
  if (fromEnv !== null) return fromEnv;
  if (options?.isStaticMode) return false;
  return true;
}

/**
 * Returns the normalized override URL when `overrideUrl` points to a registry other than the
 * configured default, or `null` when empty or identical to the configured default.
 */
export function getCustomRegistryDisplayUrl(overrideUrl: string | undefined): string | null {
  const trimmed = overrideUrl?.trim();
  if (!trimmed) return null;
  const baseHref = typeof window !== 'undefined' ? window.location.href : DEFAULT_REGISTRY_URL;
  try {
    const resolved = new URL(trimmed, baseHref).href;
    const trustedDefault = new URL(getConfiguredRegistryUrl(), baseHref).href;
    return resolved === trustedDefault ? null : resolved;
  } catch {
    return trimmed;
  }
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

/** Returns `true` when a resolved plugin `bundleUrl` uses an allowed protocol/origin. */
export function isAllowedBundleUrl(
  bundleUrl: string,
  manifestBaseUrl: string,
  options?: { allowLocalHttp?: boolean },
): boolean {
  const trimmed = bundleUrl.trim();
  if (!trimmed) return false;
  const allowLocalHttp = options?.allowLocalHttp ?? isLocalHttpAllowedByHost();
  try {
    const resolved = new URL(trimmed, manifestBaseUrl);
    return isAllowedRegistryUrl(resolved, allowLocalHttp);
  } catch {
    return false;
  }
}

/** Unique selection key matching `activePluginParam` (manifest URL for custom plugins, `id` for registry plugins). */
export function pluginEntryKey(entry: RegistryPluginEntry): string {
  return entry.customManifestUrl ?? entry.id;
}

/**
 * Stable approval identity for a plugin entry.
 * - Direct custom manifest URLs: the manifest URL itself.
 * - Curated registry plugins: bare `id` (preserves existing default-registry approvals).
 * - Non-curated registry plugins: scoped to `(manifestBaseUrl, id, resolvedBundleUrl)` so an
 *   untrusted registry cannot reuse approvals granted to another registry or redirect bundle fetches.
 */
export function pluginApprovalIdentity(
  entry: Pick<
    RegistryPluginEntry,
    'id' | 'curated' | 'manifestBaseUrl' | 'customManifestUrl' | 'bundleUrl'
  >,
): string {
  if (entry.customManifestUrl) return entry.customManifestUrl;
  if (entry.curated) return entry.id;
  let resolvedBundle = entry.bundleUrl;
  try {
    resolvedBundle = new URL(entry.bundleUrl, entry.manifestBaseUrl).href;
  } catch {
    // keep raw bundleUrl when unparseable
  }
  return JSON.stringify(['registry', entry.manifestBaseUrl, entry.id, resolvedBundle]);
}

/** Returns the originating registry URL for non-curated registry plugins (not direct custom manifests). */
export function pluginRegistrySourceUrl(
  entry: Pick<RegistryPluginEntry, 'curated' | 'manifestBaseUrl' | 'customManifestUrl'>,
): string | undefined {
  return !entry.curated && !entry.customManifestUrl ? entry.manifestBaseUrl : undefined;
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

/** Strips registry catalog metadata to a strict `PluginManifest`. */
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
        strict: false,
        allowLocalHttpNetworkAccess: options?.allowLocalHttpNetworkAccess,
      });
      if (
        check.valid &&
        check.manifest &&
        isAllowedBundleUrl(check.manifest.bundleUrl, customManifestUrl, {
          allowLocalHttp: options?.allowLocalHttpNetworkAccess,
        })
      ) {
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

async function readRegistryJson(resp: Response, url: string, maxBytes: number): Promise<unknown> {
  const contentLengthHeader = resp.headers?.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await resp.body?.cancel?.().catch(() => {});
      throw new RegistryTooLargeError(url, maxBytes);
    }
  }

  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new RegistryTooLargeError(url, maxBytes);
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    const combined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8').decode(combined)) as unknown;
  }

  if (typeof resp.text === 'function') {
    const text = await resp.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new RegistryTooLargeError(url, maxBytes);
    }
    return JSON.parse(text) as unknown;
  }

  return (await resp.json()) as unknown;
}

/** Fetches and validates the plugin registry from `overrideUrl`, runtime/build-time config, or the default feed. */
export async function loadPluginRegistry(
  overrideUrl?: string,
  options?: { allowLocalHttpNetworkAccess?: boolean; allowRegistryOverride?: boolean },
): Promise<LoadedRegistry> {
  const defaultConfigured = getConfiguredRegistryUrl();
  const trimmedOverride =
    options?.allowRegistryOverride === false ? undefined : overrideUrl?.trim() || undefined;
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

  const fetchInit: RequestInit = {
    credentials: 'omit',
    ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? { signal: AbortSignal.timeout(15_000) }
      : {}),
  };
  const resp = await fetch(resolvedUrl, fetchInit);
  if (!resp.ok) {
    throw new RegistryFetchError(resp.status, resolvedUrl);
  }
  const raw = await readRegistryJson(resp, resolvedUrl, MAX_REGISTRY_BYTES);
  const rawPlugins =
    raw && typeof raw === 'object' && Array.isArray((raw as { plugins?: unknown }).plugins)
      ? ((raw as { plugins: unknown[] }).plugins as unknown[])
      : [];
  if (rawPlugins.length > MAX_REGISTRY_PLUGINS) {
    console.warn(
      `Registry "${resolvedUrl}" contains ${rawPlugins.length} entries; truncating to ${MAX_REGISTRY_PLUGINS}.`,
    );
  }
  const plugins: RegistryPluginEntry[] = [];
  const seenIds = new Set<string>();

  for (const item of rawPlugins.slice(0, MAX_REGISTRY_PLUGINS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const { curated, githubStars, ...manifestFields } = record;
    const validation = validatePluginManifest(manifestFields, {
      strict: false,
      allowLocalHttpNetworkAccess: options?.allowLocalHttpNetworkAccess,
    });
    if (!validation.valid || !validation.manifest) {
      console.warn(
        `Skipping invalid registry plugin "${String(record.id ?? 'unknown')}":`,
        validation.errors,
      );
      continue;
    }
    if (seenIds.has(validation.manifest.id)) {
      console.warn(`Skipping duplicate registry plugin "${validation.manifest.id}".`);
      continue;
    }
    if (!isAllowedBundleUrl(validation.manifest.bundleUrl, resolvedUrl, { allowLocalHttp })) {
      console.warn(
        `Skipping registry plugin "${validation.manifest.id}" with disallowed bundleUrl "${validation.manifest.bundleUrl}".`,
      );
      continue;
    }
    seenIds.add(validation.manifest.id);
    plugins.push({
      ...validation.manifest,
      // Never allow an untrusted ?registry= override to mark plugins as curated (bypassing Security Gate).
      curated: isTrustedRegistry ? curated !== false : false,
      githubStars: typeof githubStars === 'number' ? githubStars : undefined,
      manifestBaseUrl: resolvedUrl,
    });
  }

  plugins.sort((a, b) => preferredOrderIndex(a.id) - preferredOrderIndex(b.id));

  return { plugins, registryUrl: resolvedUrl, isCustom: !isTrustedRegistry };
}
