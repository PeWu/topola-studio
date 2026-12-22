#!/usr/bin/env node
/**
 * Mirrors an OAKS plugin registry and all referenced plugin bundles + preview
 * images into a local directory (default: `public/plugins/`) with relative URLs
 * so Topola Studio can be self-hosted completely offline.
 *
 * Usage:
 *   node scripts/bundle-plugins.mjs [--registry <url>] [--out <dir>]
 */

import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validatePluginManifest } from '@oaksjs/plugin/manifest';

const DEFAULT_REGISTRY_URL = 'https://pewu.github.io/oaks-registry/registry.json';
const PREVIEWS = {
  previewImage: 'preview',
  previewImageDark: 'preview-dark',
  previewIcon: 'icon',
  previewIconDark: 'icon-dark',
};

function sourceUrl(value) {
  if (!/^https?:\/\/[^/]/i.test(value) || !URL.canParse(value)) {
    throw new Error('Registry source must be an absolute HTTP(S) URL');
  }
  return new URL(value).href;
}

function parseArgs(argv) {
  let registryUrl = process.env.BUNDLE_REGISTRY_URL?.trim();
  let outDir = 'public/plugins';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--registry' && argv[i + 1]) {
      registryUrl = argv[++i];
    } else if (arg === '--out' && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/bundle-plugins.mjs [--registry <url>] [--out <dir>]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  // Legacy absolute sources still work; browser-relative paths are runtime only.
  registryUrl ??=
    [process.env.REGISTRY_URL, process.env.VITE_REGISTRY_URL]
      .map((value) => value?.trim())
      .find((value) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) ?? DEFAULT_REGISTRY_URL;
  return { registryUrl: sourceUrl(registryUrl.trim()), outDir };
}

function inferImageExtension(urlString, contentType) {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  if (ct === 'image/png') return 'png';
  if (ct === 'image/jpeg' || ct === 'image/jpg') return 'jpg';
  if (ct === 'image/webp') return 'webp';
  if (ct === 'image/gif') return 'gif';
  try {
    const ext = path.extname(new URL(urlString).pathname).slice(1).toLowerCase();
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
      return ext === 'jpeg' ? 'jpg' : ext;
    }
  } catch {
    // ignore
  }
  return 'png';
}

async function fetchBytes(url) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ${resp.statusText} for ${url}`);
  }
  const bytes = Buffer.from(await resp.arrayBuffer());
  return { bytes, contentType: resp.headers.get('content-type') || '' };
}

async function downloadOptionalImage(rawUrl, baseUrl, pluginDir, baseName, relPrefix) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return undefined;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('data:image/')) return trimmed;
  let image;
  try {
    const resolved = new URL(trimmed, baseUrl).href;
    const { bytes, contentType } = await fetchBytes(resolved);
    if (!bytes.length || contentType.startsWith('text/html')) throw new Error('Not an image');
    image = { bytes, ext: inferImageExtension(resolved, contentType) };
  } catch (err) {
    console.warn(`  [warn] Skipping image ${trimmed}: ${err.message}`);
    return undefined;
  }
  // A failed download is optional, but a local write error aborts the refresh.
  const filename = `${baseName}.${image.ext}`;
  await writeFile(path.join(pluginDir, filename), image.bytes);
  return `${relPrefix}/${filename}`;
}

function preflight(plugins, registryUrl) {
  const ids = new Set();
  for (const plugin of plugins) {
    // Registry-only metadata is not part of the strict SDK manifest. Validate
    // optional image fields after mirroring so unavailable sources can fall back.
    const {
      curated,
      githubStars,
      previewImageDark,
      previewIcon,
      previewIconDark,
      previewImage,
      screenshots,
      ...manifest
    } = plugin ?? {};
    const { valid, errors } = validatePluginManifest(manifest);
    if (!valid) throw new Error(`Invalid plugin "${manifest.id}": ${errors.join('; ')}`);
    if (ids.has(manifest.id)) throw new Error(`Duplicate plugin id: ${manifest.id}`);
    ids.add(manifest.id);
    if (
      !URL.canParse(manifest.bundleUrl, registryUrl) ||
      !['http:', 'https:'].includes(new URL(manifest.bundleUrl, registryUrl).protocol)
    ) {
      throw new Error(`Invalid bundleUrl for "${manifest.id}"`);
    }
  }
}

async function main() {
  const { registryUrl, outDir } = parseArgs(process.argv.slice(2));
  const absOutDir = path.resolve(outDir);
  if (
    [process.cwd(), path.parse(absOutDir).root].includes(absOutDir) ||
    process.cwd().startsWith(absOutDir + path.sep)
  ) {
    throw new Error('Use a dedicated plugin output directory');
  }

  console.log(`Fetching plugin registry: ${registryUrl}`);
  const { bytes: registryBytes } = await fetchBytes(registryUrl);
  const registry = JSON.parse(registryBytes.toString('utf-8'));
  if (!registry || typeof registry !== 'object' || !Array.isArray(registry.plugins)) {
    throw new Error('Registry JSON must contain a top-level "plugins" array');
  }

  preflight(registry.plugins, registryUrl);
  await mkdir(path.dirname(absOutDir), { recursive: true });
  const work = await mkdtemp(`${absOutDir}.stage-`);
  const snapshot = path.join(work, 'snapshot');
  const backup = path.join(work, 'previous');
  let keepBackup = false;
  try {
    await mkdir(snapshot);
    await mirror(registry, registryUrl, snapshot);
    try {
      await rename(absOutDir, backup);
      keepBackup = true;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    try {
      await rename(snapshot, absOutDir);
    } catch (err) {
      if (keepBackup) {
        await rename(backup, absOutDir);
        keepBackup = false;
      }
      throw err;
    }
    keepBackup = false;
  } finally {
    if (keepBackup) console.error(`Restore previous snapshot from ${backup}`);
    else await rm(work, { recursive: true, force: true });
  }
  console.log(`Bundled ${registry.plugins.length} plugin(s) into ${absOutDir} (sha256 verified)`);
}

async function mirror(registry, registryUrl, snapshot) {
  const bundledPlugins = [];
  for (const plugin of registry.plugins) {
    const pluginDir = path.join(snapshot, plugin.id);
    await mkdir(pluginDir, { recursive: true });

    const resolvedBundleUrl = new URL(plugin.bundleUrl, registryUrl).href;
    const { bytes: bundleBytes } = await fetchBytes(resolvedBundleUrl);
    const actualSha = createHash('sha256').update(bundleBytes).digest('hex');
    if (actualSha !== plugin.sha256) {
      throw new Error(
        `SHA-256 mismatch for "${plugin.id}": expected ${plugin.sha256}, got ${actualSha}`,
      );
    }

    await writeFile(path.join(pluginDir, 'bundle.js'), bundleBytes);

    const rewritten = {
      ...plugin,
      bundleUrl: `./${plugin.id}/bundle.js`,
    };

    for (const [role, filename] of Object.entries(PREVIEWS)) {
      const local = await downloadOptionalImage(
        plugin[role],
        registryUrl,
        pluginDir,
        filename,
        `./${plugin.id}`,
      );
      if (local) rewritten[role] = local;
      else delete rewritten[role];
    }

    delete rewritten.screenshots;
    if (Array.isArray(plugin.screenshots) && plugin.screenshots.length > 0) {
      const localShots = [];
      for (let i = 0; i < plugin.screenshots.length; i++) {
        const shot = plugin.screenshots[i];
        if (!shot || typeof shot !== 'object') continue;
        const localUrl = await downloadOptionalImage(
          shot.url,
          registryUrl,
          pluginDir,
          `screenshot-${i + 1}`,
          `./${plugin.id}`,
        );
        if (localUrl) {
          localShots.push({ ...shot, url: localUrl });
        }
      }
      if (localShots.length > 0) {
        rewritten.screenshots = localShots;
      }
    }

    const { curated, githubStars, previewImageDark, previewIcon, previewIconDark, ...manifest } =
      rewritten;
    const { valid, errors } = validatePluginManifest(manifest);
    if (!valid) throw new Error(`Invalid mirrored plugin "${plugin.id}": ${errors.join('; ')}`);
    bundledPlugins.push(rewritten);
  }

  const outRegistry = {
    ...registry,
    plugins: bundledPlugins,
  };
  await writeFile(
    path.join(snapshot, 'registry.json'),
    `${JSON.stringify(outRegistry, null, 2)}\n`,
    'utf-8',
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
