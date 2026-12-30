import type { PluginManifest } from '@oaksjs/plugin/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllPluginApprovals,
  getApprovalDatasetScope,
  hasPluginApproval,
  loadApprovals,
  recordPluginApproval,
  revokePluginApproval,
} from '../approvals.js';
import {
  createSafePluginFetch,
  isSameOriginUrl,
  PluginResponseTooLargeError,
} from '../plugin-fetch.js';
import {
  getConfiguredRegistryUrl,
  getCustomRegistryDisplayUrl,
  isAllowedBundleUrl,
  isAllowedPluginUrl,
  isRegistryOverrideAllowed,
  loadPluginRegistry,
  loadSavedCustomPlugins,
  MAX_REGISTRY_BYTES,
  MAX_REGISTRY_PLUGINS,
  pluginApprovalIdentity,
  pluginRegistrySourceUrl,
  RegistryTooLargeError,
  resolvePluginAssetUrl,
  resolvePluginPreviewUrl,
} from '../registry.js';
import {
  GedcomUrlValidationError,
  getConfiguredStaticUrl,
  resolveGedcomUrl,
} from '../static-url.js';
import { loadStoredWikiTreeUser, saveStoredWikiTreeUser } from '../wikitree-auth.js';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

const VALID_SHA = 'a'.repeat(64);

function makeManifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id: 'test-plugin',
    protocolVersion: '1',
    version: '1.0.0',
    title: 'Test Plugin',
    description: 'A test plugin',
    author: 'Tester',
    bundleUrl: './plugin.js',
    sha256: VALID_SHA,
    networkAccess: [],
    supportedFormats: ['simple'],
    capabilities: { queries: ['getAll'] },
    ...overrides,
  };
}

describe('security, registry, approvals, and static URL resolution', () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    const localStorage = createMemoryStorage();
    const sessionStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        location: {
          href: 'https://pewu.github.io/topola-studio/',
          hostname: 'pewu.github.io',
          pathname: '/topola-studio/',
        },
        localStorage,
        sessionStorage,
      },
    });
  });

  afterEach(() => {
    clearAllPluginApprovals();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: originalWindow,
    });
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('resolvePluginAssetUrl', () => {
    it('allows https and safe raster data URIs and resolves relative paths against https base', () => {
      expect(
        resolvePluginAssetUrl('https://cdn.example/img.png', 'https://reg.example/reg.json'),
      ).toBe('https://cdn.example/img.png');
      expect(resolvePluginAssetUrl('./thumb.png', 'https://reg.example/dir/reg.json')).toBe(
        'https://reg.example/dir/thumb.png',
      );
      expect(
        resolvePluginAssetUrl('data:image/png;base64,AAAA', 'https://reg.example/reg.json'),
      ).toBe('data:image/png;base64,AAAA');
    });

    it('rejects svg data URIs, javascript:, file:, and non-loopback http:', () => {
      expect(
        resolvePluginAssetUrl('data:image/svg+xml;base64,PHN2Zz4=', 'https://reg.example/reg.json'),
      ).toBeUndefined();
      expect(
        resolvePluginAssetUrl('javascript:alert(1)', 'https://reg.example/reg.json'),
      ).toBeUndefined();
      expect(
        resolvePluginAssetUrl('http://insecure.example/a.png', 'https://reg.example/reg.json'),
      ).toBeUndefined();
      expect(
        resolvePluginAssetUrl('file:///etc/passwd', 'https://reg.example/reg.json'),
      ).toBeUndefined();
    });

    it('gates http://localhost and http://127.0.0.1 asset URLs on allowLocalHttp', () => {
      expect(
        resolvePluginAssetUrl('http://127.0.0.1:8080/thumb.png', 'https://reg.example/reg.json', {
          allowLocalHttp: false,
        }),
      ).toBeUndefined();
      expect(
        resolvePluginAssetUrl('http://localhost:8080/thumb.png', 'https://reg.example/reg.json', {
          allowLocalHttp: false,
        }),
      ).toBeUndefined();
      expect(
        resolvePluginAssetUrl('http://127.0.0.1:8080/thumb.png', 'https://reg.example/reg.json', {
          allowLocalHttp: true,
        }),
      ).toBe('http://127.0.0.1:8080/thumb.png');
    });
  });

  describe('loadPluginRegistry', () => {
    it('forces curated: false when loading from an untrusted ?registry= override URL', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          plugins: [{ ...makeManifest({ id: 'topola-oaks' }), curated: true }],
        }),
      }) as unknown as typeof fetch;

      const loaded = await loadPluginRegistry('https://attacker.example/registry.json');
      expect(loaded.plugins).toHaveLength(1);
      expect(loaded.plugins[0]!.curated).toBe(false);
      // Must NOT bypass Security Gate
      expect(
        hasPluginApproval(loaded.plugins[0]!, {
          identity: loaded.plugins[0]!.id,
          isCustom: !loaded.plugins[0]!.curated,
        }),
      ).toBe(false);
    });

    it('rejects data: and non-loopback http: registry override URLs', async () => {
      await expect(loadPluginRegistry('data:application/json,{"plugins":[]}')).rejects.toThrow(
        /Unsupported registry URL protocol/,
      );
      await expect(loadPluginRegistry('http://attacker.example/registry.json')).rejects.toThrow(
        /Unsupported registry URL protocol/,
      );
    });

    it('allows same-origin http: registry, assets, and custom manifests on LAN HTTP hosts while still blocking third-party http:', async () => {
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: {
          href: 'http://192.168.1.50:8080/topola-studio/',
          hostname: '192.168.1.50',
          pathname: '/topola-studio/',
        },
      });

      const origDocument = globalThis.document;
      try {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: {
            querySelector: (selector: string) =>
              selector === 'meta[name="topola-registry-url"]'
                ? { getAttribute: () => './plugins/registry.json' }
                : null,
          },
        });

        expect(getConfiguredRegistryUrl()).toBe('./plugins/registry.json');

        globalThis.fetch = vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            plugins: [
              {
                ...makeManifest({
                  id: 'topola-oaks',
                  bundleUrl: './topola-oaks/bundle.js',
                  previewImage: './topola-oaks/preview.png',
                }),
                curated: true,
              },
            ],
          }),
        }) as unknown as typeof fetch;

        const loaded = await loadPluginRegistry(undefined, { allowLocalHttpNetworkAccess: false });
        expect(loaded.registryUrl).toBe(
          'http://192.168.1.50:8080/topola-studio/plugins/registry.json',
        );
        expect(loaded.plugins).toHaveLength(1);
        expect(loaded.plugins[0]!.curated).toBe(true);
        expect(
          resolvePluginAssetUrl(
            loaded.plugins[0]!.previewImage,
            loaded.plugins[0]!.manifestBaseUrl,
            { allowLocalHttp: false },
          ),
        ).toBe('http://192.168.1.50:8080/topola-studio/plugins/topola-oaks/preview.png');

        // Same-origin HTTP custom manifest is allowed, but third-party HTTP is still blocked
        expect(
          isAllowedPluginUrl('http://192.168.1.50:8080/custom/manifest.json', {
            allowLocalHttp: false,
          }),
        ).toBe(true);
        expect(
          isAllowedPluginUrl('http://192.168.1.99:8080/custom/manifest.json', {
            allowLocalHttp: false,
          }),
        ).toBe(false);
        expect(
          resolvePluginAssetUrl(
            'http://attacker.example/leak.png',
            loaded.plugins[0]!.manifestBaseUrl,
            { allowLocalHttp: false },
          ),
        ).toBeUndefined();
        await expect(
          loadPluginRegistry('http://attacker.example/registry.json', {
            allowLocalHttpNetworkAccess: false,
          }),
        ).rejects.toThrow(/Unsupported registry URL protocol/);
      } finally {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: origDocument,
        });
      }
    });

    it('ignores unexpanded Caddy template placeholders in topola-registry-url meta tag', () => {
      const origDocument = globalThis.document;
      try {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: {
            querySelector: () => ({ getAttribute: () => '{{ env `REGISTRY_URL` | html }}' }),
          },
        });
        expect(getConfiguredRegistryUrl()).toBe(
          'https://pewu.github.io/oaks-registry/registry.json',
        );
      } finally {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: origDocument,
        });
      }
    });

    it('fetches registries with credentials: omit and sets isCustom flag', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ plugins: [] }),
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const custom = await loadPluginRegistry('https://custom.example/registry.json');
      expect(custom.isCustom).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://custom.example/registry.json',
        expect.objectContaining({ credentials: 'omit' }),
      );

      const trusted = await loadPluginRegistry(
        'https://pewu.github.io/oaks-registry/registry.json',
      );
      expect(trusted.isCustom).toBe(false);
    });

    it('ignores overrideUrl when allowRegistryOverride is false', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ plugins: [] }),
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const loaded = await loadPluginRegistry('https://attacker.example/registry.json', {
        allowRegistryOverride: false,
      });
      expect(loaded.registryUrl).toBe('https://pewu.github.io/oaks-registry/registry.json');
      expect(loaded.isCustom).toBe(false);
    });

    it('evaluates isRegistryOverrideAllowed from meta tag, static mode, and default', () => {
      const origDocument = globalThis.document;
      try {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: { querySelector: () => null },
        });
        expect(isRegistryOverrideAllowed()).toBe(true);
        expect(isRegistryOverrideAllowed({ isStaticMode: true })).toBe(false);

        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: {
            querySelector: (sel: string) =>
              sel === 'meta[name="topola-allow-registry-override"]'
                ? { getAttribute: () => '{{ env `ALLOW_REGISTRY_OVERRIDE` | html }}' }
                : null,
          },
        });
        expect(isRegistryOverrideAllowed()).toBe(true);

        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: {
            querySelector: (sel: string) =>
              sel === 'meta[name="topola-allow-registry-override"]'
                ? { getAttribute: () => '0' }
                : null,
          },
        });
        expect(isRegistryOverrideAllowed()).toBe(false);

        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: {
            querySelector: (sel: string) =>
              sel === 'meta[name="topola-allow-registry-override"]'
                ? { getAttribute: () => '1' }
                : null,
          },
        });
        expect(isRegistryOverrideAllowed({ isStaticMode: true })).toBe(true);
      } finally {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: origDocument,
        });
      }
    });

    it('computes getCustomRegistryDisplayUrl relative to the default registry', () => {
      expect(getCustomRegistryDisplayUrl(undefined)).toBeNull();
      expect(getCustomRegistryDisplayUrl('   ')).toBeNull();
      expect(
        getCustomRegistryDisplayUrl('https://pewu.github.io/oaks-registry/registry.json'),
      ).toBeNull();
      expect(getCustomRegistryDisplayUrl('https://custom.example/reg.json')).toBe(
        'https://custom.example/reg.json',
      );
      expect(getCustomRegistryDisplayUrl('./local-reg.json')).toBe(
        'https://pewu.github.io/topola-studio/local-reg.json',
      );
    });

    it('rejects oversized registries by Content-Length and streamed body', async () => {
      const cancel = vi.fn().mockResolvedValue(undefined);
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ 'content-length': String(MAX_REGISTRY_BYTES + 1) }),
        body: { cancel },
      }) as unknown as typeof fetch;

      await expect(loadPluginRegistry('https://big.example/reg.json')).rejects.toBeInstanceOf(
        RegistryTooLargeError,
      );
      expect(cancel).toHaveBeenCalled();

      const chunk = new Uint8Array(MAX_REGISTRY_BYTES / 2 + 10);
      let reads = 0;
      const readerCancel = vi.fn().mockResolvedValue(undefined);
      const releaseLock = vi.fn();
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers(),
        body: {
          getReader: () => ({
            read: async () => (reads++ < 2 ? { done: false, value: chunk } : { done: true }),
            cancel: readerCancel,
            releaseLock,
          }),
        },
      }) as unknown as typeof fetch;

      await expect(loadPluginRegistry('https://stream.example/reg.json')).rejects.toBeInstanceOf(
        RegistryTooLargeError,
      );
      expect(readerCancel).toHaveBeenCalled();
      expect(releaseLock).toHaveBeenCalled();
    });

    it('truncates registries above MAX_REGISTRY_PLUGINS and deduplicates plugin IDs', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const many = Array.from({ length: MAX_REGISTRY_PLUGINS + 10 }, (_, i) =>
        makeManifest({ id: `plugin-${String(i).padStart(3, '0')}`, title: `Plugin ${i}` }),
      );
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ plugins: many }),
      }) as unknown as typeof fetch;
      const truncated = await loadPluginRegistry('https://many.example/reg.json');
      expect(truncated.plugins).toHaveLength(MAX_REGISTRY_PLUGINS);

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          plugins: [
            makeManifest({ id: 'dup-plugin', title: 'First' }),
            makeManifest({ id: 'dup-plugin', title: 'Second' }),
          ],
        }),
      }) as unknown as typeof fetch;
      const deduped = await loadPluginRegistry('https://dup.example/reg.json');
      expect(deduped.plugins).toHaveLength(1);
      expect(deduped.plugins[0]!.title).toBe('First');
    });

    it('validates resolved bundleUrl and skips registry entries with disallowed bundle URLs', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(
        isAllowedBundleUrl('./plugin.js', 'https://example.org/reg.json', {
          allowLocalHttp: false,
        }),
      ).toBe(true);
      expect(
        isAllowedBundleUrl('data:text/javascript,alert(1)', 'https://example.org/reg.json', {
          allowLocalHttp: true,
        }),
      ).toBe(false);
      expect(
        isAllowedBundleUrl('http://evil.example/p.js', 'https://example.org/reg.json', {
          allowLocalHttp: true,
        }),
      ).toBe(false);
      expect(
        isAllowedBundleUrl('http://127.0.0.1:4173/p.js', 'https://example.org/reg.json', {
          allowLocalHttp: false,
        }),
      ).toBe(false);
      expect(
        isAllowedBundleUrl('http://127.0.0.1:4173/p.js', 'https://example.org/reg.json', {
          allowLocalHttp: true,
        }),
      ).toBe(true);

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          plugins: [
            makeManifest({ id: 'bad-data', bundleUrl: 'data:text/javascript,1' }),
            makeManifest({ id: 'bad-http', bundleUrl: 'http://evil.example/bundle.js' }),
            makeManifest({ id: 'good-https', bundleUrl: 'https://cdn.example/bundle.js' }),
          ],
        }),
      }) as unknown as typeof fetch;
      const loaded = await loadPluginRegistry('https://reg.example/reg.json', {
        allowLocalHttpNetworkAccess: false,
      });
      expect(loaded.plugins.map((p) => p.id)).toEqual(['good-https']);
    });

    it('accepts forward-compatible unknown optional manifest fields in registry entries', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          registryVersion: '1',
          plugins: [
            {
              ...makeManifest({ id: 'future-plugin', bundleUrl: 'https://cdn.example/bundle.js' }),
              category: 'trees',
              supportedExports: ['svg', 'png'],
            },
          ],
        }),
      }) as unknown as typeof fetch;
      const loaded = await loadPluginRegistry('https://reg.example/reg.json');
      expect(loaded.plugins.map((p) => p.id)).toEqual(['future-plugin']);
    });
  });

  describe('resolveGedcomUrl', () => {
    it('resolves relative paths and accepts http(s) URLs', () => {
      expect(resolveGedcomUrl('family.ged')).toBe(
        'https://pewu.github.io/topola-studio/family.ged',
      );
      expect(resolveGedcomUrl('https://example.org/tree.gdz')).toBe('https://example.org/tree.gdz');
    });

    it('rejects javascript:, data:, file:, and protocol-relative URLs', () => {
      expect(() => resolveGedcomUrl('javascript:alert(1)')).toThrow(/Unsupported URL protocol/);
      expect(() => resolveGedcomUrl('data:text/plain,0 HEAD')).toThrow(/Unsupported URL protocol/);
      expect(() => resolveGedcomUrl('file:///etc/passwd')).toThrow(/Unsupported URL protocol/);
      expect(() => resolveGedcomUrl('//attacker.example/tree.ged')).toThrow(
        /Unsupported URL protocol/,
      );
    });
  });

  describe('approvals', () => {
    it('re-prompts when sha256 or networkAccess changes and survives corrupted localStorage', () => {
      window.localStorage.setItem('topola-studio:plugin-approvals:v1', '[null, {"bad":true}]');
      expect(loadApprovals()).toEqual([]);

      const m1 = makeManifest({ sha256: 'a'.repeat(64), networkAccess: ['https://a.example'] });
      expect(hasPluginApproval(m1, { identity: 'custom', isCustom: true })).toBe(false);

      const saved = recordPluginApproval(m1, { identity: 'custom', isCustom: true });
      expect(saved).toHaveLength(1);
      expect(hasPluginApproval(m1, { identity: 'custom', isCustom: true })).toBe(true);

      // Changed sha256 invalidates approval
      const m2 = makeManifest({ sha256: 'b'.repeat(64), networkAccess: ['https://a.example'] });
      expect(hasPluginApproval(m2, { identity: 'custom', isCustom: true })).toBe(false);

      // Added networkAccess origin invalidates approval
      const m3 = makeManifest({
        sha256: 'a'.repeat(64),
        networkAccess: ['https://a.example', 'https://b.example'],
      });
      expect(hasPluginApproval(m3, { identity: 'custom', isCustom: true })).toBe(false);

      expect(revokePluginApproval(saved[0]!.approvalKey)).toHaveLength(0);
      expect(hasPluginApproval(m1, { identity: 'custom', isCustom: true })).toBe(false);

      recordPluginApproval(m1, { identity: 'custom', isCustom: true });
      expect(clearAllPluginApprovals()).toHaveLength(0);
    });

    it('scopes approval identity for untrusted registries and persists registryUrl', () => {
      const curatedEntry = {
        ...makeManifest({ id: 'topola-oaks', networkAccess: ['https://api.example'] }),
        curated: true,
        manifestBaseUrl: 'https://pewu.github.io/oaks-registry/registry.json',
      };
      const evilEntry = {
        ...makeManifest({
          id: 'topola-oaks',
          bundleUrl: './evil.js',
          networkAccess: ['https://api.example'],
        }),
        curated: false,
        manifestBaseUrl: 'https://evil.example/registry.json',
      };
      const evilRedirectedBundle = {
        ...evilEntry,
        bundleUrl: 'https://other.example/evil.js',
      };
      const directCustom = {
        ...evilEntry,
        manifestBaseUrl: 'https://dev.example/manifest.json',
        customManifestUrl: 'https://dev.example/manifest.json',
      };

      expect(pluginApprovalIdentity(curatedEntry)).toBe('topola-oaks');
      expect(pluginRegistrySourceUrl(curatedEntry)).toBeUndefined();
      expect(pluginApprovalIdentity(directCustom)).toBe('https://dev.example/manifest.json');
      expect(pluginRegistrySourceUrl(directCustom)).toBeUndefined();
      expect(pluginRegistrySourceUrl(evilEntry)).toBe('https://evil.example/registry.json');
      expect(pluginApprovalIdentity(evilEntry)).not.toBe('topola-oaks');
      expect(pluginApprovalIdentity(evilEntry)).not.toBe(
        pluginApprovalIdentity(evilRedirectedBundle),
      );

      recordPluginApproval(curatedEntry, {
        identity: pluginApprovalIdentity(curatedEntry),
        isCustom: false,
      });
      // Approval for curated network plugin must NOT authorize the spoofed untrusted-registry entry
      expect(
        hasPluginApproval(evilEntry, {
          identity: pluginApprovalIdentity(evilEntry),
          isCustom: true,
        }),
      ).toBe(false);

      const saved = recordPluginApproval(evilEntry, {
        identity: pluginApprovalIdentity(evilEntry),
        isCustom: true,
        registryUrl: pluginRegistrySourceUrl(evilEntry),
      });
      expect(saved[0]!.registryUrl).toBe('https://evil.example/registry.json');
      expect(loadApprovals()[0]!.registryUrl).toBe('https://evil.example/registry.json');
      expect(
        hasPluginApproval(evilRedirectedBundle, {
          identity: pluginApprovalIdentity(evilRedirectedBundle),
          isCustom: true,
        }),
      ).toBe(false);
    });

    it('isolates approvals and WikiTree user metadata to sessionStorage on apps.wikitree.com', () => {
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: {
          href: 'https://apps.wikitree.com/apps/wiech13/topola-studio/',
          hostname: 'apps.wikitree.com',
          pathname: '/apps/wiech13/topola-studio/',
        },
      });
      const m1 = makeManifest({ sha256: 'c'.repeat(64) });
      recordPluginApproval(m1, { identity: 'custom', isCustom: true });
      expect(window.sessionStorage.getItem('topola-studio:plugin-approvals:v1')).toBeTruthy();
      expect(window.localStorage.getItem('topola-studio:plugin-approvals:v1')).toBeNull();

      saveStoredWikiTreeUser({ userId: 42, userName: 'Smith-1' });
      expect(loadStoredWikiTreeUser()?.userName).toBe('Smith-1');
      expect(window.sessionStorage.getItem('topola-studio:wikitree-user:v1')).toBeTruthy();
      expect(window.localStorage.getItem('topola-studio:wikitree-user:v1')).toBeNull();
    });
  });

  describe('custom manifest URL validation & static meta URL', () => {
    it('enforces https (or loopback http when allowed) for custom manifest URLs', () => {
      expect(isAllowedPluginUrl('https://example.org/manifest.json')).toBe(true);
      expect(
        isAllowedPluginUrl('http://attacker.example/manifest.json', { allowLocalHttp: true }),
      ).toBe(false);
      expect(
        isAllowedPluginUrl('http://127.0.0.1:4173/manifest.json', { allowLocalHttp: false }),
      ).toBe(false);
      expect(
        isAllowedPluginUrl('http://127.0.0.1:4173/manifest.json', { allowLocalHttp: true }),
      ).toBe(true);
      expect(isAllowedPluginUrl('javascript:alert(1)')).toBe(false);

      window.localStorage.setItem(
        'topola-studio:custom-plugins:v1',
        JSON.stringify([
          { ...makeManifest(), customManifestUrl: 'http://insecure.example/manifest.json' },
          { ...makeManifest(), customManifestUrl: 'https://safe.example/manifest.json' },
        ]),
      );
      const saved = loadSavedCustomPlugins({ allowLocalHttpNetworkAccess: false });
      expect(saved).toHaveLength(1);
      expect(saved[0]!.customManifestUrl).toBe('https://safe.example/manifest.json');
    });

    it('throws typed GedcomUrlValidationError and ignores unexpanded Caddy template placeholders', () => {
      try {
        resolveGedcomUrl('//evil.example/tree.ged');
        expect.unreachable();
      } catch (err) {
        expect(err).toBeInstanceOf(GedcomUrlValidationError);
        expect((err as GedcomUrlValidationError).code).toBe('PROTOCOL_RELATIVE');
      }

      const origDocument = globalThis.document;
      try {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: {
            querySelector: () => ({ getAttribute: () => '{{ env `STATIC_URL` | html }}' }),
          },
        });
        expect(getConfiguredStaticUrl()).toBeNull();

        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: {
            querySelector: () => ({ getAttribute: () => ' ./data/family.gdz ' }),
          },
        });
        expect(getConfiguredStaticUrl()).toBe('./data/family.gdz');
      } finally {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          writable: true,
          value: origDocument,
        });
      }
    });

    it('resolves light/dark card and icon preview thumbnails with clean fallbacks', () => {
      const base = 'https://pewu.github.io/oaks-registry/registry.json';
      const full = {
        previewImage: './assets/p/preview.png',
        previewImageDark: './assets/p/preview-dark.png',
        previewIcon: './assets/p/preview-icon.png',
        previewIconDark: './assets/p/preview-icon-dark.png',
        manifestBaseUrl: base,
      };
      expect(resolvePluginPreviewUrl(full, 'light', 'card')).toEqual({
        url: 'https://pewu.github.io/oaks-registry/assets/p/preview.png',
        isDarkAsset: false,
      });
      expect(resolvePluginPreviewUrl(full, 'dark', 'card')).toEqual({
        url: 'https://pewu.github.io/oaks-registry/assets/p/preview-dark.png',
        isDarkAsset: true,
      });
      expect(resolvePluginPreviewUrl(full, 'light', 'icon')).toEqual({
        url: 'https://pewu.github.io/oaks-registry/assets/p/preview-icon.png',
        isDarkAsset: false,
      });
      expect(resolvePluginPreviewUrl(full, 'dark', 'icon')).toEqual({
        url: 'https://pewu.github.io/oaks-registry/assets/p/preview-icon-dark.png',
        isDarkAsset: true,
      });

      const lightOnly = { previewImage: './assets/p/preview.png', manifestBaseUrl: base };
      expect(resolvePluginPreviewUrl(lightOnly, 'dark', 'icon')).toEqual({
        url: 'https://pewu.github.io/oaks-registry/assets/p/preview.png',
        isDarkAsset: false,
      });
    });
  });

  describe('session-only approvals and dataset scope', () => {
    it('classifies demo/preset as public and local/url/wikitree/gramps as private', () => {
      expect(getApprovalDatasetScope({ kind: 'demo' })).toBe('public');
      expect(getApprovalDatasetScope({ kind: 'preset', presetId: 'bach' })).toBe('public');
      expect(getApprovalDatasetScope({ kind: 'local', treeId: 't1' })).toBe('private');
      expect(getApprovalDatasetScope({ kind: 'url', url: 'https://example.com/a.ged' })).toBe(
        'private',
      );
      expect(getApprovalDatasetScope({ kind: 'wikitree', wikitreeId: 'Smith-1' })).toBe('private');
      expect(getApprovalDatasetScope({ kind: 'gramps', url: 'http://127.0.0.1:5000' })).toBe(
        'private',
      );
    });

    it('keeps persist: false approvals in memory only and supports revocation', () => {
      const manifest = makeManifest();
      const identity = 'https://custom.example/manifest.json';
      recordPluginApproval(manifest, { identity, isCustom: true, persist: false });

      expect(window.localStorage.getItem('topola-studio:plugin-approvals:v1')).toBeNull();
      expect(hasPluginApproval(manifest, { identity, isCustom: true })).toBe(true);
      const list = loadApprovals();
      expect(list).toHaveLength(1);
      expect(list[0]?.sessionOnly).toBe(true);

      revokePluginApproval(list[0]!.approvalKey);
      expect(hasPluginApproval(manifest, { identity, isCustom: true })).toBe(false);
    });

    it('re-prompts network-enabled plugins when moving from public to private dataset', () => {
      const netManifest = makeManifest({ networkAccess: ['https://api.example'] });
      const offlineManifest = makeManifest({ id: 'offline-p', networkAccess: [] });
      const identity = 'https://custom.example/manifest.json';

      recordPluginApproval(netManifest, {
        identity,
        isCustom: true,
        datasetScope: 'public',
        persist: true,
      });
      recordPluginApproval(offlineManifest, {
        identity: 'offline-p',
        isCustom: true,
        datasetScope: 'public',
        persist: true,
      });

      expect(
        hasPluginApproval(netManifest, { identity, isCustom: true, datasetScope: 'public' }),
      ).toBe(true);
      expect(
        hasPluginApproval(netManifest, { identity, isCustom: true, datasetScope: 'private' }),
      ).toBe(false);
      // Offline plugins do not require re-prompting for dataset scope changes.
      expect(
        hasPluginApproval(offlineManifest, {
          identity: 'offline-p',
          isCustom: true,
          datasetScope: 'private',
        }),
      ).toBe(true);

      // Upgrading with a session-only private approval satisfies private without upgrading storage.
      recordPluginApproval(netManifest, {
        identity,
        isCustom: true,
        datasetScope: 'private',
        persist: false,
      });
      expect(
        hasPluginApproval(netManifest, { identity, isCustom: true, datasetScope: 'private' }),
      ).toBe(true);
      const stored = JSON.parse(window.localStorage.getItem('topola-studio:plugin-approvals:v1')!);
      expect(stored.find((r: { identity: string }) => r.identity === identity).datasetScope).toBe(
        'public',
      );
    });
  });

  describe('createSafePluginFetch', () => {
    it('sets credentials omit for cross-origin and same-origin for same-origin URLs', async () => {
      expect(isSameOriginUrl('https://pewu.github.io/other.json')).toBe(true);
      expect(isSameOriginUrl('./local.json')).toBe(true);
      expect(isSameOriginUrl('https://evil.example/manifest.json')).toBe(false);

      const calls: Array<{ url: string; init?: RequestInit }> = [];
      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        return new Response('{"ok":true}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      });
      const safeFetch = createSafePluginFetch({ baseFetch: mockFetch as typeof fetch });

      await safeFetch('https://evil.example/manifest.json');
      await safeFetch('https://pewu.github.io/topola-studio/plugins/manifest.json');

      expect(calls[0]?.init?.credentials).toBe('omit');
      expect(calls[0]?.init?.signal).toBeDefined();
      expect(calls[1]?.init?.credentials).toBe('same-origin');
    });

    it('rejects oversized manifests and bundles via streaming cap and Content-Length', async () => {
      const mockFetch = vi
        .fn()
        .mockResolvedValueOnce(
          new Response('x'.repeat(200), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response('x'.repeat(50), {
            status: 200,
            headers: { 'content-type': 'text/javascript', 'content-length': '500' },
          }),
        )
        .mockResolvedValueOnce(
          new Response('console.log(1);', {
            status: 200,
            headers: { 'content-type': 'text/javascript' },
          }),
        );

      const safeFetch = createSafePluginFetch({
        baseFetch: mockFetch as typeof fetch,
        maxManifestBytes: 100,
        maxBundleBytes: 200,
      });

      await expect(safeFetch('https://cdn.example/manifest.json')).rejects.toThrow(
        PluginResponseTooLargeError,
      );
      await expect(safeFetch('https://cdn.example/bundle.js')).rejects.toThrow(
        PluginResponseTooLargeError,
      );
      const ok = await safeFetch('https://cdn.example/small.js');
      expect(await ok.text()).toBe('console.log(1);');
    });
  });
});
