import type { PluginManifest } from '@oaksjs/plugin/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllPluginApprovals,
  hasPluginApproval,
  loadApprovals,
  recordPluginApproval,
  revokePluginApproval,
} from '../approvals.js';
import {
  getConfiguredRegistryUrl,
  isAllowedPluginUrl,
  loadPluginRegistry,
  loadSavedCustomPlugins,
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
});
