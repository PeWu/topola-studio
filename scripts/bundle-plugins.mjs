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
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_REGISTRY_URL = 'https://pewu.github.io/oaks-registry/registry.json';
const VALID_PLUGIN_ID = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

function isHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

function parseArgs(argv) {
  const envRegistryUrl = [process.env.REGISTRY_URL, process.env.VITE_REGISTRY_URL]
    .map((v) => v?.trim())
    .find((v) => isHttpUrl(v));
  let registryUrl = envRegistryUrl || DEFAULT_REGISTRY_URL;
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

  return { registryUrl, outDir };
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
  if (trimmed.startsWith('data:')) return trimmed;
  const resolved = new URL(trimmed, baseUrl).href;
  try {
    const { bytes, contentType } = await fetchBytes(resolved);
    const ext = inferImageExtension(resolved, contentType);
    const filename = `${baseName}.${ext}`;
    await writeFile(path.join(pluginDir, filename), bytes);
    return `${relPrefix}/${filename}`;
  } catch (err) {
    console.warn(
      `  [warn] Skipping image ${resolved}: ${err instanceof Error ? err.message : err}`,
    );
    return undefined;
  }
}

async function main() {
  const { registryUrl, outDir } = parseArgs(process.argv.slice(2));
  const absOutDir = path.resolve(outDir);

  console.log(`Fetching plugin registry: ${registryUrl}`);
  const { bytes: registryBytes } = await fetchBytes(registryUrl);
  const registry = JSON.parse(registryBytes.toString('utf-8'));
  if (!registry || typeof registry !== 'object' || !Array.isArray(registry.plugins)) {
    throw new Error('Registry JSON must contain a top-level "plugins" array');
  }

  await rm(absOutDir, { recursive: true, force: true });
  await mkdir(absOutDir, { recursive: true });

  const bundledPlugins = [];

  for (const plugin of registry.plugins) {
    if (!plugin || typeof plugin !== 'object' || typeof plugin.id !== 'string') continue;
    if (!VALID_PLUGIN_ID.test(plugin.id)) {
      throw new Error(`Invalid plugin id in registry: "${plugin.id}"`);
    }

    const pluginDir = path.join(absOutDir, plugin.id);
    await mkdir(pluginDir, { recursive: true });

    const resolvedBundleUrl = new URL(plugin.bundleUrl, registryUrl).href;
    const { bytes: bundleBytes } = await fetchBytes(resolvedBundleUrl);
    const actualSha = createHash('sha256').update(bundleBytes).digest('hex');
    if (typeof plugin.sha256 === 'string' && actualSha !== plugin.sha256) {
      throw new Error(
        `SHA-256 mismatch for "${plugin.id}": expected ${plugin.sha256}, got ${actualSha}`,
      );
    }

    await writeFile(path.join(pluginDir, 'bundle.js'), bundleBytes);

    const rewritten = {
      ...plugin,
      bundleUrl: `./${plugin.id}/bundle.js`,
    };

    if (plugin.previewImage) {
      const localPreview = await downloadOptionalImage(
        plugin.previewImage,
        registryUrl,
        pluginDir,
        'preview',
        `./${plugin.id}`,
      );
      if (localPreview) {
        rewritten.previewImage = localPreview;
      } else {
        delete rewritten.previewImage;
      }
    }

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
      } else {
        delete rewritten.screenshots;
      }
    }

    bundledPlugins.push(rewritten);
    console.log(
      `  [ok] ${plugin.id}@${plugin.version ?? '?'} (${(bundleBytes.length / 1024).toFixed(1)} KiB, sha256 verified)`,
    );
  }

  const outRegistry = {
    ...registry,
    plugins: bundledPlugins,
  };
  await writeFile(
    path.join(absOutDir, 'registry.json'),
    `${JSON.stringify(outRegistry, null, 2)}\n`,
    'utf-8',
  );

  console.log(`Bundled ${bundledPlugins.length} plugin(s) into ${absOutDir}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
