# Topola Studio

Privacy-first genealogy visualization studio and [OAKS](https://github.com/PeWu/oaks) plugin host. Explore local GEDCOM files, remote GEDCOM URLs or WikiTree profiles directly in the browser with zero server uploads.

**Live App:** https://pewu.github.io/topola-studio/

## Features

- **100% client-side privacy:** Local GEDCOM and GEDZIP files stay in your browser (persisted locally via IndexedDB for quick recall).
- **Sandboxed OAKS plugins:** Visualizations run in an isolated sandbox with verified code integrity, keeping plugins safely separated from the app and your stored data.
- **Live plugin catalog & custom manifests:** Loads curated plugins from [`oaks-registry`](https://github.com/PeWu/oaks-registry) (Topola Tree Chart, Fancy Tree, Person Info Page, and more) plus any custom OAKS manifest URL.
- **Multiple data sources:** Drag-and-drop `.ged` / `.gdz`, load remote URLs, query WikiTree profiles, or explore built-in sample trees (Kowalski–Nowak, Skłodowska–Curie, Bach, Tudor).
- **Exports & localization:** Export SVG, PNG, PDF, and print HTML; full English and Polish UI.

## Development

```bash
pnpm install
pnpm dev              # Start Vite dev server (loads live oaks-registry by default)
pnpm typecheck        # Strict TypeScript check
pnpm build:gh-pages   # Production build with strict frame-src 'none' CSP
pnpm test:e2e         # Run Playwright end-to-end tests
pnpm format:check     # Verify Prettier formatting
```

By default, Topola Studio loads plugins from https://pewu.github.io/oaks-registry/registry.json. Override the registry feed during local development with `VITE_REGISTRY_URL=<url>` or via the `?registry=<url>` query parameter.

## License

Apache-2.0
