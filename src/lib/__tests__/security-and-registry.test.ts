import type { PluginManifest } from '@oaksjs/plugin/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllPluginApprovals,
  hasPluginApproval,
  loadApprovals,
  recordPluginApproval,
  revokePluginApproval,
} from '../approvals.js';
import { loadPluginRegistry, resolvePluginAssetUrl } from '../registry.js';
import { resolveGedcomUrl } from '../static-url.js';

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
  });
});
