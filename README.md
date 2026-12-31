# Topola Studio

Privacy-first genealogy visualization studio and [OAKS](https://github.com/PeWu/oaks) plugin host. Explore local GEDCOM and GEDZIP (`.gdz`) files, remote URLs, or WikiTree profiles directly in the browser with zero server uploads.

**Live App:** https://pewu.github.io/topola-studio/

**Feature Tour:** [Watch the 90-second video on YouTube](https://youtu.be/KDp1Sg5XlUg)

<a href="https://youtu.be/KDp1Sg5XlUg">
  <img src="https://img.youtube.com/vi/KDp1Sg5XlUg/maxresdefault.jpg" alt="Watch the Topola Studio feature tour on YouTube" width="720" height="405" />
</a>

If you find this project useful, consider buying me a coffee.

[![buy me a coffee](https://www.buymeacoffee.com/assets/img/custom_images/yellow_img.png)](https://www.buymeacoffee.com/pewu)

## Features

- **Local imports:** Studio processes local GEDCOM and GEDZIP files in the browser. Local trees normally persist in IndexedDB; on the shared WikiTree host they remain in memory. Archive portraits are available locally. Linked images are off by default: opting in for an upload or saved file allows the host to contact image servers for that activation only. Reloading, following a local bookmark, or dropping onto the workspace does not opt in. This is separate from plugin network approval.
- **Multi-pane synchronized workspace:** View multiple visualizations side-by-side (default 70/30 main + inspector layout, 1+2 stacked layout, or single pane) with resizable splitters, synchronized person selection/root, and mobile tab fallback.
- **Sandboxed OAKS plugins:** Visualizations run in an isolated sandbox with verified code integrity, keeping plugins safely separated from the app and your stored data.
- **Live plugin catalog & custom manifests:** Loads curated plugins from [`oaks-registry`](https://github.com/PeWu/oaks-registry) (Topola Tree Chart, Fancy Tree, Person Info Page, and more) plus any custom OAKS manifest URL.
- **Multiple data sources & WikiTree auth:** Drag-and-drop `.ged` / `.gdz`, load remote URLs, explore built-in sample trees (Kowalski–Nowak, Skłodowska–Curie, Bach, Tudor), or query WikiTree profiles — including direct WikiTree sign-in and Watchlist browsing on `apps.wikitree.com`.
- **Exports & localization:** Export SVG, PNG, PDF, and print directly; UI localized in 15 languages (Bulgarian, Czech, Dutch, English, Finnish, French, German, Hungarian, Italian, Polish, Portuguese, Russian, Spanish, Swedish, and Ukrainian).

## Development

```bash
pnpm install
pnpm dev              # Start Vite dev server (loads live oaks-registry by default)
pnpm typecheck        # Strict TypeScript check
pnpm test:unit        # Run Vitest unit tests for core src/lib modules
pnpm build:gh-pages   # Production build with strict frame-src 'none' CSP
pnpm test:e2e         # Run Playwright end-to-end tests (requires a build in dist/ first)
pnpm format:check     # Verify Prettier formatting
```

By default, Topola Studio loads plugins from https://pewu.github.io/oaks-registry/registry.json. Override the registry feed during local development with `VITE_REGISTRY_URL=<url>` or via the `?registry=<url>` query parameter (cross-origin overrides prompt before fetching). To disable `?registry=` overrides in a deployment, set `VITE_ALLOW_REGISTRY_OVERRIDE=0` at build time (or `ALLOW_REGISTRY_OVERRIDE=0` at runtime in Docker); overrides are disabled automatically in offline (`pnpm build:offline` / `BUNDLE_PLUGINS=1`) and single-tree (`STATIC_URL`) builds.

Production builds (`pnpm build`) enable strict `frame-src 'none'` CSP by default. Pass `VITE_STRICT_FRAME_SRC=0` only when explicitly building a preview that needs localhost Developer Mode framing.

### Sharing Custom Visualizations via URL

You can link directly to an OAKS v1 plugin's **`manifest.json`** (served over `https://` with CORS headers, or same-origin/loopback `http://` in development):

- **Single pane:** `?plugin=https%3A%2F%2Fexample.com%2Fmanifest.json` (defaults to the demo tree when `?source=` is omitted)
- **Multi-pane:** `?panes=topola-oaks,https%3A%2F%2Fexample.com%2Fmanifest.json` (encode literal commas inside URLs as `%2C`)

Recipients are prompted **before** fetching an unfamiliar cross-origin `manifest.json` and again in the security gate before running the SHA-256-verified bundle. Approvals opened via URL apply to the current session only and are not saved to the catalog unless the user opts in; network-enabled approvals granted on built-in demo/preset trees re-prompt when switching to private local, URL, or WikiTree datasets. In `?embed=1` mode, custom plugins display a non-dismissible origin banner.

## Building Visualization Plugins

Want to create your own visualization plugin for Topola Studio? Follow the step-by-step **[OAKS v1 Plugin Tutorial](https://github.com/PeWu/oaks/blob/main/docs/plugin-tutorial.md)** (creating, developing, debugging live in Topola Studio, and publishing to [`oaks-registry`](https://github.com/PeWu/oaks-registry)).

## Self-Hosting

Topola Studio is a 100% client-side static application. You can host the built `dist/` directory on any static web server (GitHub Pages, Netlify, Nginx, Caddy, etc.):

```bash
pnpm install
pnpm build:gh-pages
```

### Build for Your Own Data Only (Single-Tree Mode)

You can deploy Topola Studio in a "single-tree mode" that automatically loads a fixed GEDCOM (`.ged`) or GEDZIP (`.gdz`) file and hides the dataset switcher and upload UI.

Set `VITE_STATIC_URL` to a remote URL or a relative path (for example, `family.ged` placed in `public/family.ged`) when running or building:

Run locally with a fixed GEDCOM URL:

```bash
VITE_STATIC_URL=https://example.org/sample.ged pnpm dev
```

Build a static bundle with a fixed GEDCOM URL:

```bash
VITE_STATIC_URL=https://example.org/sample.ged pnpm build:gh-pages
```

Or bundle a local file placed in `public/family.ged` (or `public/family.gdz`):

```bash
VITE_STATIC_URL=family.ged pnpm build:gh-pages
```

Upload the resulting `dist/` directory to your web server.

### Fully Offline Build (All Plugins Bundled)

By default, Topola Studio fetches visualization plugins at runtime from `oaks-registry`. To produce a completely self-contained, air-gapped static bundle with all plugins and preview images mirrored locally (SHA-256 verified during build):

```bash
pnpm install
pnpm build:offline
```

This runs `node scripts/bundle-plugins.mjs` to download the registry and plugin bundles into `public/plugins/` with relative URLs, then builds `dist/` with `VITE_REGISTRY_URL=./plugins/registry.json`. You can combine it with single-tree mode:

```bash
VITE_STATIC_URL=family.gdz pnpm build:offline
```

The download source is `--registry <absolute-http(s)-url>` (highest priority) or `BUNDLE_REGISTRY_URL`. For compatibility, absolute `REGISTRY_URL` and then `VITE_REGISTRY_URL` still work. Relative runtime paths such as `./plugins/registry.json` are ignored during download; without a source the public OAKS feed is used. Set `BUNDLE_REGISTRY_URL` explicitly for private feeds (Docker: `--build-arg BUNDLE_REGISTRY_URL=...`). Invalid explicit sources fail instead of falling back.

The mirror checks every bundle against its required SHA-256 digest and downloads card and icon previews for both themes and screenshots. Missing optional images are omitted. Refreshes stage a complete sibling snapshot before replacing the destination; allow space for both copies, use a dedicated output directory and run one writer at a time.

- **Local / LAN HTTP hosting:** When plugins are served from the same origin as Topola Studio, plain HTTP on a local network (e.g. `http://192.168.1.50:8080` or `http://nas.local:8080`) is supported for the registry and plugin assets, while third-party `http://` URLs remain blocked. Opening `dist/index.html` directly via `file://` is not supported—serve `dist/` over any local HTTP(S) server.
- **Custom reverse proxy CSP:** If serving `dist/` behind your own Nginx/Caddy/Apache, do **not** add `script-src 'self'` to the HTTP `Content-Security-Policy` header—OAKS plugins run inside `<iframe srcdoc>` and require nonce + `blob:` scripts (see `docker/Caddyfile` for recommended headers).

## Docker Container Deployment

Topola Studio can be run locally or deployed to cloud environments using Docker and Docker Compose.

### Running with Docker Compose

To pull and run the official published image (`ghcr.io/pewu/topola-studio:latest`) using Docker Compose:

```bash
docker compose up
```

To build from local source and start:

```bash
docker compose -f docker-compose.build.yml up
```

#### Custom Port and Static URL

You can customize the host port (`PORT`, default: `8080`) and pre-load a fixed tree URL (`STATIC_URL`) using environment variables or a `.env` file:

```bash
PORT=3000 STATIC_URL=https://example.org/sample.ged docker compose up
```

Or when building from source:

```bash
PORT=3000 STATIC_URL=https://example.org/sample.ged docker compose -f docker-compose.build.yml up
```

### Running Topola Studio with Docker

To pull and run Topola Studio:

```bash
docker run -d -p 8080:8080 ghcr.io/pewu/topola-studio:latest
```

Open your web browser and go to `http://localhost:8080` to explore local GEDCOM files or remote URLs.

### Running with Your Own Data (Zero-Build Run)

You can serve a standalone, pre-loaded family tree with zero compilation by mounting your family tree data (a `.ged` file or a `.gdz` archive containing photos) directly into the running container and setting `STATIC_URL`:

```bash
docker run -d -p 8080:8080 \
  -e STATIC_URL=my_family.gdz \
  -v "$PWD/my_family.gdz:/app/public/my_family.gdz:ro" \
  ghcr.io/pewu/topola-studio:latest
```

Note: The container runs as `nonroot` (UID `65532`), so the mounted file must be readable by other users (for example, `chmod 644 my_family.gdz`).

You can also point `STATIC_URL` at any remote `.ged` or `.gdz` URL without mounting a file:

```bash
docker run -d -p 8080:8080 \
  -e STATIC_URL=https://example.org/sample.ged \
  ghcr.io/pewu/topola-studio:latest
```

### Building the Base Image Locally

To build the base image from source:

```bash
docker build -t topola-studio -f docker/Dockerfile .
```

To build a **fully offline image with all plugins bundled** inside `/app/public/plugins/`:

```bash
docker build --build-arg BUNDLE_PLUGINS=1 -t topola-studio-offline -f docker/Dockerfile .
```

Or with Docker Compose:

```bash
BUNDLE_PLUGINS=1 docker compose -f docker-compose.build.yml up
```

You can also mount a pre-bundled `plugins/` directory (created with `pnpm bundle:plugins`) into the official image at runtime using `REGISTRY_URL`:

```bash
docker run -d -p 8080:8080 \
  -e REGISTRY_URL=./plugins/registry.json \
  -v "$PWD/public/plugins:/app/public/plugins:ro" \
  ghcr.io/pewu/topola-studio:latest
```

Base Docker builds exclude generated `public/plugins` even after an offline build. The container runs as UID `65532`; make the mounted mirror readable and traversable (for example, `chmod -R a+rX public/plugins`). For updates, generate a fresh versioned directory (`node scripts/bundle-plugins.mjs --out mirrors/release-2`), then recreate the container with that directory mounted. Renaming a host directory does not retarget a running bind mount. Keep the old version until the new registry and bundles load.

### WikiTree deployment recovery

Run only one deployment at a time. After an interrupted SFTP session, inspect `www/topola-studio`, `.old` and `.new` on the server. If live is missing, restore `topola-studio.old` to `topola-studio` before serving traffic (a retry also does this before uploading). If both live and backup exist, compare the live `index.html` with the intended build and check its assets before retrying. To revert, move the suspect live directory aside and rename `.old` back to live. Never promote an unverified `.new` directory. A completed deployment compares the live entry point byte-for-byte with the local build before deleting its backup.

### Ready-to-Use Standalone Templates

For creating completely self-contained Docker images that bundle your genealogy data and serve it instantly, see these pre-configured examples:

1. **[Simple Standalone Tree](docker/examples/simple/)**: Packages and pre-loads a `.ged` file directly inside a custom image.
2. **[Standalone Tree with Photos](docker/examples/photos/)**: Packages your `family.ged` and a `photos/` folder into a `.gdz` archive on the fly.

## Optional Cookieless Analytics (Umami)

Analytics is disabled by default in local development, E2E tests, and Docker builds. To enable cookieless [Umami](https://umami.is/) analytics at build time, set:

- `VITE_UMAMI_SCRIPT_URL` — e.g. `https://cloud.umami.is/script.js` (or your self-hosted script URL)
- `VITE_UMAMI_WEBSITE_ID` — your Umami website ID
- `VITE_UMAMI_DOMAINS` (optional) — comma-separated hostnames allowed to report events (e.g. `pewu.github.io`)

URL query strings and hashes are always excluded (`data-exclude-search="true"` and `data-exclude-hash="true"`), and custom events only record coarse categories (`source_load`, `plugin_load`, `locale_change`) with no filenames, URLs, or person/profile IDs.

## License

Apache-2.0
