import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolvePluginPreviewUrl } from '../registry.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'studio-deploy-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const plugin = {
  id: 'test-plugin',
  protocolVersion: '1',
  version: '1.0.0',
  title: 'Test',
  description: 'Fixture',
  author: 'Test',
  bundleUrl: './bundle.js',
  sha256: createHash('sha256').update('bundle').digest('hex'),
  networkAccess: [],
  supportedFormats: ['simple'],
  capabilities: { queries: ['getAll'] },
};
const card =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNITEoGIgAIDQJN0fbCwQAAAABJRU5ErkJggg==';
const icon =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNITEoGAAJOASfAYZ4ZAAAAAElFTkSuQmCC';
function mirror(plugins: unknown[], env = {}, args: string[] = [], failure = '') {
  return spawnSync(
    process.execPath,
    [
      '--import',
      resolve('tests/fixtures/mirror-fetch.mjs'),
      resolve('scripts/bundle-plugins.mjs'),
      '--out',
      'plugins',
      ...args,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...env, FIXTURE: JSON.stringify({ plugins, failure, card, icon }) },
    },
  );
}

describe('offline plugin mirror', () => {
  it('resolves both themes and rail modes under a subpath, with fallback', () => {
    const first = {
      ...plugin,
      previewImage: 'card.png',
      previewImageDark: 'card-dark.png',
      previewIcon: 'icon.png',
      previewIconDark: 'icon-dark.png',
      screenshots: [{ url: 'shot.png' }, { url: 'missing' }],
    };
    const result = mirror([first, { ...first, id: 'fallback', previewIconDark: 'missing' }]);
    expect(result.status, result.stderr).toBe(0);
    const { plugins } = JSON.parse(readFileSync(join(root, 'plugins/registry.json'), 'utf8'));
    const manifestBaseUrl = 'https://host/sub/plugins/registry.json';
    const entry = { ...plugins[0], manifestBaseUrl };
    expect(readFileSync(join(root, 'plugins', entry.bundleUrl), 'utf8')).toBe('bundle');
    expect(entry.screenshots).toHaveLength(1);
    expect(readFileSync(join(root, 'plugins', entry.screenshots[0].url), 'base64')).toBe(card);
    const urls = new Set();
    for (const theme of ['light', 'dark'] as const) {
      for (const variant of ['icon', 'card'] as const) {
        const { url } = resolvePluginPreviewUrl(entry, theme, variant);
        expect(url).toMatch(/^https:\/\/host\/sub\/plugins\/test-plugin\//);
        urls.add(url);
        expect(readFileSync(join(root, new URL(url!).pathname.slice(5)), 'base64')).toBe(
          variant === 'icon' ? icon : card,
        );
      }
    }
    expect(urls.size).toBe(4);
    expect(plugins[1]).not.toHaveProperty('previewIconDark');
    expect(resolvePluginPreviewUrl({ ...plugins[1], manifestBaseUrl }, 'dark', 'icon').url).toBe(
      new URL(plugins[1].previewImageDark, manifestBaseUrl).href,
    );
  });
  it.each([undefined, 123, 'abc', 'A'.repeat(64), '0'.repeat(64)])(
    'rejects digest %s without claiming success',
    (sha256) => {
      const result = mirror([{ ...plugin, sha256 }]);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(plugin.id);
      expect(result.stdout).not.toContain('verified');
    },
  );
  it('rejects duplicates and missing required fields before bundle requests', () => {
    for (const invalid of [plugin, { ...plugin, id: 'second', bundleUrl: '' }]) {
      const result = mirror([plugin, invalid]);
      expect(result.status).not.toBe(0);
      expect(result.stdout).not.toContain('bundle.js');
    }
  });
  it.each(['fetch', 'write', 'promotion', 'success'])(
    'refresh handles %s and cleans up staging',
    (failure) => {
      const output = join(root, 'plugins');
      mkdirSync(output);
      writeFileSync(join(output, 'registry.json'), 'previous');
      writeFileSync(join(output, 'old.js'), 'old');
      if (failure !== 'success') {
        const result = mirror(
          [
            plugin,
            { ...plugin, id: 'late', bundleUrl: failure === 'fetch' ? 'missing' : 'bundle.js' },
          ],
          {},
          [],
          failure,
        );
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain(failure === 'fetch' ? '404' : failure);
        expect(readFileSync(join(output, 'registry.json'), 'utf8')).toBe('previous');
        expect(readFileSync(join(output, 'old.js'), 'utf8')).toBe('old');
      } else {
        expect(mirror([plugin]).status).toBe(0);
        expect(readdirSync(output)).not.toContain('old.js');
      }
      expect(readdirSync(root)).toEqual(['plugins']);
    },
  );
  describe('download source', () => {
    const defaultUrl = 'https://pewu.github.io/oaks-registry/registry.json';
    const privateUrl = 'https://private.invalid/feed.json';
    const relative = './plugins/registry.json';
    it.each([
      [{}, [], defaultUrl],
      [{ REGISTRY_URL: relative }, [], defaultUrl],
      [{ REGISTRY_URL: privateUrl }, [], privateUrl],
      [{ REGISTRY_URL: relative, VITE_REGISTRY_URL: privateUrl }, [], privateUrl],
      [{ BUNDLE_REGISTRY_URL: privateUrl, REGISTRY_URL: defaultUrl }, [], privateUrl],
      [{ BUNDLE_REGISTRY_URL: defaultUrl }, ['--registry', privateUrl], privateUrl],
    ] as const)('resolves source %#', (env, args, url) => {
      const result = mirror([plugin], env, [...args]);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain(`GET ${url}`);
    });
    it.each([
      [{ BUNDLE_REGISTRY_URL: relative }, []],
      [{ REGISTRY_URL: 'https://' }, []],
      [{}, ['--registry', 'file:///feed.json']],
    ] as const)('rejects invalid source %# before fetch', (env, args) => {
      const result = mirror([], env, [...args]);
      expect(result.status).not.toBe(0);
      expect(result.stdout).not.toContain('GET');
    });
  });
});

it('excludes existing mirrors and staging directories from the Docker context', () => {
  const ignored = readFileSync('.dockerignore', 'utf8').split('\n');
  expect(ignored).toContain('public/plugins');
  expect(ignored).toContain('public/plugins.stage-*');
});

describe('WikiTree release swap', () => {
  const live = 'topola-studio';
  function seed(dir: string, text: string) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, 'index.html'), text);
  }
  function deploy(fail = '') {
    return spawnSync(
      'bash',
      [
        '-c',
        'lftp() { bash "$FAKE_LFTP"; }; source "$1"',
        'fixture',
        resolve('deploy-wikitree.sh'),
      ],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          FAKE_LFTP: resolve('tests/fixtures/fake-lftp.sh'),
          LFTP_PASSWORD: 'fixture',
          FAIL: fail,
        },
      },
    );
  }
  beforeEach(() => {
    mkdirSync(join(root, 'www'));
    seed('dist', 'new');
  });
  it('publishes for the first time', () => {
    expect(deploy().status).toBe(0);
    expect(readFileSync(join(root, 'www', live, 'index.html'), 'utf8')).toBe('new');
  });
  it.each(['mirror', live, `${live}.new`, 'verify'])(
    'keeps live usable after %s failure',
    (failure) => {
      seed(`www/${live}`, 'old');
      expect(deploy(failure).status).not.toBe(0);
      expect(readFileSync(join(root, 'www', live, 'index.html'), 'utf8')).toBe('old');
    },
  );
  it('retains both releases if live entry point is empty when a backup exists', () => {
    seed(`www/${live}`, '');
    seed(`www/${live}.old`, 'old');
    expect(deploy().status).not.toBe(0);
    expect(readFileSync(join(root, 'www', live, 'index.html'), 'utf8')).toBe('');
    expect(readFileSync(join(root, 'www', `${live}.old`, 'index.html'), 'utf8')).toBe('old');
  });
  it('replaces a stale legacy backup when live has a non-empty entry point', () => {
    seed(`www/${live}`, 'previous');
    seed(`www/${live}.old`, 'older');
    expect(deploy().status).toBe(0);
    expect(readdirSync(join(root, 'www'))).toEqual([live]);
    expect(readFileSync(join(root, 'www', live, 'index.html'), 'utf8')).toBe('new');
  });
  it('restores a lone backup before retrying the upload', () => {
    seed(`www/${live}.old`, 'old');
    expect(deploy('mirror').status).not.toBe(0);
    expect(readFileSync(join(root, 'www', live, 'index.html'), 'utf8')).toBe('old');
    expect(deploy().status).toBe(0);
    expect(readdirSync(join(root, 'www'))).toEqual([live]);
    expect(readFileSync(join(root, 'www', live, 'index.html'), 'utf8')).toBe('new');
  });
});
