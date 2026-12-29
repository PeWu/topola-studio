# Topola Studio — Agent Notes

Privacy-first React 19 + TypeScript + Vite host shell for [OAKS v1](https://github.com/PeWu/oaks) genealogy visualization plugins.

- **Default branch:** `main`
- **Package manager:** `pnpm` (`pnpm@12.23.0`). Always use `pnpm`, not `npm`.
- **Fresh `@oaksjs/*` releases:** When bumping an `@oaksjs/*` package published within the last 24 hours, add `'@oaksjs/<pkg>@<ver>'` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` (and prune entries older than 24 hours).

## Commands

Run after the final edit before opening or pushing a PR:

```bash
pnpm format:check   # CI runs this before test:e2e; fix with `pnpm format`
pnpm typecheck      # checks both tsconfig.json and tsconfig.test.json
pnpm test:unit      # vitest run
pnpm build          # tsc --noEmit && vite build
```

Other useful scripts: `pnpm dev`, `pnpm test:e2e` (Playwright, `tests/`), `pnpm build:gh-pages`, `pnpm build:offline`, `pnpm build:wikitree`.

## Key Conventions & Gotchas

- **Localization (15 locales):** Source of truth is `SUPPORTED_LOCALES` in `src/i18n.ts` (`src/locales/<lang>.json`). Any new UI string must be added to all 15 JSON files, not just `en`/`pl`. In Polish, use **`osoba główna`** for the root person (never `korzeń`).
- **WikiTree integration:** All WikiTree API and `clientLogin` requests must send `appId=topola-studio` (`src/hooks/useDatasetLoader.ts` and `src/lib/wikitree-auth.ts`). Keep `apps.wikitree.com`-specific onboarding/behavior gated to the WikiTree host; do not alter GitHub Pages or self-hosted behavior.
- **Security & self-hosting (`index.html`, `docker/`, `src/lib/registry.ts`):**
  - Preserve the `__OAKS_HOST_CSP__` placeholder and Caddy template `<meta>` tags (`STATIC_URL`, `REGISTRY_URL`, `ALLOW_REGISTRY_OVERRIDE`) in `index.html`.
  - Plain LAN HTTP hosting (`window.isSecureContext === false`, no `crypto.subtle`) must keep working.
  - Changes to custom plugin/registry URL handling (`?plugin=`, `?registry=`) must preserve user approval gates and `ALLOW_REGISTRY_OVERRIDE=0`.
- **Deployments:**
  - `.github/workflows/deploy.yml` runs on `push` to `main` (checks + Playwright E2E + GitHub Pages).
  - `.github/workflows/deploy-docker.yml` (GHCR) and `.github/workflows/deploy-wikitree-apps.yml` (`apps.wikitree.com`) are separate workflows (combined in `deploy-everywhere.yml`). **Do not dispatch Docker/WikiTree immediately on a normal push** — GitHub Pages is used as a bake window unless asked to deploy everywhere right away.
- **Design docs:** See `docs/multi-pane-design.md` and `docs/gramps.md`.
