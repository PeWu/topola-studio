import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPluginBundleInMemory } from '@oaksjs/devtools/pack';
import { expect, test } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const studioRoot = path.resolve(__dirname, '..');
const fixtureBundles = new Map<string, { text: string; sha256: string }>();

const SAMPLE_REMOTE_GED = `0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Maria /Curie-Skłodowska/
1 SEX F
1 BIRT
2 DATE 7 NOV 1867
2 PLAC Warszawa, Polska
0 TRLR`;

let fixtureServer: http.Server;
let fixtureOrigin: string;
let allowedOriginServer: http.Server;
let allowedOrigin: string;

test.beforeAll(async () => {
  for (const name of ['reference-plugin', 'network-test-plugin'] as const) {
    const built = await buildPluginBundleInMemory({
      cwd: studioRoot,
      entry: `tests/fixtures/${name}.ts`,
      minify: false,
    });
    fixtureBundles.set(name, { text: built.bundleText, sha256: built.sha256 });
  }

  allowedOriginServer = http.createServer((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/plain',
      'Access-Control-Allow-Origin': '*',
    });
    res.end('STUDIO_NET_OK');
  });
  await new Promise<void>((r) => allowedOriginServer.listen(0, '127.0.0.1', r));
  allowedOrigin = `http://127.0.0.1:${(allowedOriginServer.address() as { port: number }).port}`;

  fixtureServer = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0]!;
    const cors = { 'Access-Control-Allow-Origin': '*' };

    if (urlPath === '/sample.ged') {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(
        `${SAMPLE_REMOTE_GED.replace('0 TRLR', `1 OBJE @O1@\n0 @O1@ OBJE\n1 FILE ${fixtureOrigin}/portrait.svg\n2 FORM svg\n0 TRLR`)}`,
      );
      return;
    }
    if (urlPath === '/portrait.svg') {
      res.writeHead(200, { ...cors, 'Content-Type': 'image/svg+xml' });
      res.end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="28" fill="#2563eb"/></svg>',
      );
      return;
    }
    if (urlPath === '/custom-manifest.json') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'custom-ref-plugin',
          title: 'Custom Reference Fixture',
          description: 'Uncurated fixture plugin for security gate E2E testing.',
          author: 'Test Author',
          protocolVersion: '1',
          bundleUrl: `${fixtureOrigin}/reference-plugin.js`,
          sha256: fixtureBundles.get('reference-plugin')!.sha256,
          networkAccess: [],
          supportedFormats: ['simple'],
          capabilities: { queries: ['getAncestors', 'getDescendants', 'getAll'] },
        }),
      );
      return;
    }
    if (urlPath === '/markdown-desc-manifest.json') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'markdown-desc-plugin',
          title: 'Fan Chart Markdown Fixture',
          description:
            'Genealogical fan chart (_éventail généalogique_) ported from [Arbre-o-matic](https://github.com/FlorianCassayre/Arbre-o-matic) (MIT, Copyright © 2019 Florian Cassayre) for offline OAKS v1 hosts.',
          author: 'Test Author',
          protocolVersion: '1',
          bundleUrl: `${fixtureOrigin}/reference-plugin.js`,
          sha256: fixtureBundles.get('reference-plugin')!.sha256,
          networkAccess: [],
          supportedFormats: ['simple'],
          capabilities: { queries: ['getAncestors', 'getDescendants', 'getAll'] },
        }),
      );
      return;
    }
    if (urlPath === '/network-manifest.json') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'network-fixture-plugin',
          title: 'Network Fixture Plugin',
          description: 'Fixture plugin declaring scoped networkAccess.',
          author: 'Test Author',
          protocolVersion: '1',
          bundleUrl: `${fixtureOrigin}/network-test-plugin.js`,
          sha256: fixtureBundles.get('network-test-plugin')!.sha256,
          networkAccess: [allowedOrigin],
          supportedFormats: ['simple'],
          capabilities: { queries: ['getAll'] },
        }),
      );
      return;
    }
    if (urlPath === '/reference-plugin.js' || urlPath === '/network-test-plugin.js') {
      const name = path.basename(urlPath, '.js');
      const bundle = fixtureBundles.get(name);
      if (bundle) {
        res.writeHead(200, { ...cors, 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end(bundle.text);
        return;
      }
    }
    if (urlPath === '/500.ged') {
      res.writeHead(500, { ...cors, 'Content-Type': 'text/plain' });
      res.end('Internal Server Error');
      return;
    }
    res.writeHead(404, cors);
    res.end('Not found');
  });
  await new Promise<void>((r) => fixtureServer.listen(0, '127.0.0.1', r));
  fixtureOrigin = `http://127.0.0.1:${(fixtureServer.address() as { port: number }).port}`;
});

test.afterAll(async () => {
  await Promise.all([
    new Promise((r) => fixtureServer.close(r)),
    new Promise((r) => allowedOriginServer.close(r)),
  ]);
});

test('unified shell starts with Left Visualization Rail + centered DataLoaderPanel, 1-click sample launch & Fancy Tree', async ({
  page,
}) => {
  await page.goto('/');

  // 1. Unified layout from second 0: Left Visualization Rail + centered DataLoaderPanel + calm topbar (no search/export yet)
  await expect(page.getByTestId('visualization-rail')).toBeVisible();
  await expect(page.getByTestId('rail-plugin-topola-oaks')).toBeVisible();
  await expect(page.getByTestId('rail-plugin-fancy-tree-oaks')).toBeVisible();
  await expect(page.getByTestId('rail-plugin-person-info-oaks')).toBeVisible();
  await expect(page.getByTestId('data-loader-panel')).toBeVisible();
  await expect(page.getByTestId('split-handle-split-root')).toBeHidden();
  await expect(page.getByTestId('launcher-file-dropzone')).toBeVisible();
  await expect(page.getByTestId('launcher-url-input')).toBeVisible();
  await expect(page.getByTestId('btn-dataset-switcher')).toHaveCount(0);
  await expect(page.getByTestId('person-search-input')).toHaveCount(0);

  // Pre-select Person Info on the left rail, then 1-click Skłodowska–Curie sample in center
  await page.getByTestId('rail-plugin-person-info-oaks').click();
  await expect(page.getByTestId('rail-plugin-person-info-oaks')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByTestId('preset-dataset-curie').click();

  // 2. Center transitions smoothly to Person Info rendering Marie Curie (no unnecessary settings bar/button)
  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Maria Skłodowska-Curie');
  await expect(page.getByTestId('data-loader-panel')).toHaveCount(0);
  await expect(page.getByTestId('visualization-rail')).toHaveAttribute('data-collapsed', 'false');
  await expect(page.getByTestId('quick-settings-bar')).toHaveCount(0);

  // Collapse & expand the left rail
  await page.getByTestId('btn-toggle-rail').click();
  await expect(page.getByTestId('visualization-rail')).toHaveAttribute('data-collapsed', 'true');
  await page.getByTestId('btn-toggle-rail').click();
  await expect(page.getByTestId('visualization-rail')).toHaveAttribute('data-collapsed', 'false');

  // 3. Switch visualizations in 1 click from the same left rail (Fancy Tree -> Topola Tree Chart)
  await page.getByTestId('rail-plugin-fancy-tree-oaks').click();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="fancy-tree-oaks"]').locator('#fancy-tree-chart'),
  ).toBeVisible();

  await page.getByTestId('rail-plugin-topola-oaks').click();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();

  // 4. Tree selection dropdown shows ONLY recently used (empty for samples) + Home Screen link to load data
  await page.getByTestId('btn-dataset-switcher').click();
  await expect(page.getByTestId('dataset-switcher-menu')).toBeVisible();
  await expect(page.getByTestId('switcher-upload-file')).toHaveCount(0);
  await expect(page.getByTestId('switcher-load-url')).toHaveCount(0);
  await expect(page.getByTestId('switcher-preset-demo')).toHaveCount(0);
  await expect(page.getByTestId('switcher-recent-preset:curie')).toHaveCount(0);
  await page.getByTestId('switcher-back-launcher').click();
  await expect(page.getByTestId('data-loader-panel')).toBeVisible();

  // Switch to Kowalski–Nowak sample from home screen keeping Topola Tree Chart
  await page.getByTestId('preset-dataset-demo').click();
  await expect(page.getByTestId('btn-dataset-switcher')).toContainText('Kowalski–Nowak');

  // 5. Clicking Brand logo returns center to DataLoaderPanel (left rail stays put, sample trees not in Recent)
  await page.getByTestId('btn-brand-home').click();
  await expect(page.getByTestId('data-loader-panel')).toBeVisible();
  await expect(page.getByTestId('visualization-rail')).toBeVisible();
  await expect(page.getByTestId('launcher-recent-datasets')).toHaveCount(0);
});

test('inline Quick-Config Bar, simplified Topola options, gear-menu en/pl locale, Print label & per-plugin persistence', async ({
  page,
}) => {
  await page.goto('/?source=demo');

  const topolaFrame = page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]');
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible();
  await expect(topolaFrame.locator('svg text').first()).toBeVisible();

  // Quick-Config Bar: Topola has 4 chart types (no fancy), 2 orientations (Horizontal/Vertical), and Card Style (look) moved to Customize drawer
  await expect(page.getByTestId('quick-settings-bar')).toBeVisible();
  await expect(page.getByTestId('quick-opt-chartType-fancy')).toHaveCount(0);
  await expect(page.getByTestId('quick-setting-look')).toHaveCount(0);
  await expect(page.getByTestId('quick-opt-direction-right')).toContainText('Horizontal');
  await expect(page.getByTestId('quick-opt-direction-down')).toContainText('Vertical');
  await expect(page.getByTestId('quick-opt-direction-down')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Switch Topola chart type to Ancestors in 1 click
  await page.getByTestId('quick-opt-chartType-ancestors').click();
  await expect(page.getByTestId('quick-opt-chartType-ancestors')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('quick-modified-badge')).toContainText('1');

  // Switch to Fancy Tree and change color scheme to By Sex
  await page.getByTestId('rail-plugin-fancy-tree-oaks').click();
  const fancySexBtn = page.getByTestId('quick-opt-colorScheme-sex');
  await expect(fancySexBtn).toBeVisible();
  await fancySexBtn.click();
  await expect(fancySexBtn).toHaveAttribute('aria-pressed', 'true');

  // Switch back to Topola Tree Chart -> previously chosen 'ancestors' setting is preserved
  await page.getByTestId('rail-plugin-topola-oaks').click();
  await expect(page.getByTestId('quick-opt-chartType-ancestors')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Reset defaults in 1 click from Quick-Config Bar
  await page.getByTestId('btn-quick-reset').click();
  await expect(page.getByTestId('quick-opt-chartType-hourglass')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Switch locale en -> pl via Gear menu and verify Topola options, Print label, and dataset label localize
  await page.getByTestId('btn-studio-menu').click();
  await page.getByTestId('btn-locale-pl').click();
  await page.keyboard.press('Escape');

  await expect(page.getByTestId('btn-dataset-switcher')).toContainText(
    'Rodzina Kowalskich i Nowaków',
  );
  await expect(page.getByTestId('quick-opt-direction-right')).toContainText('Poziomo');
  await expect(page.getByTestId('quick-opt-direction-down')).toContainText('Pionowo');

  // Verify Print export option is simply "Drukuj" (no "(izolowane)")
  await page.getByTestId('btn-export-menu').click();
  await expect(page.getByTestId('export-option-print-html')).toHaveText('Drukuj');

  // Verify Topola live chart has +/- expanders, but exported SVG strips them completely
  await expect(topolaFrame.locator('g.expander').first()).toBeVisible();
  const [svgDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-option-svg').click(),
  ]);
  const svgPath = await svgDownload.path();
  expect(svgPath).toBeTruthy();
  const exportedSvg = fs.readFileSync(svgPath!, 'utf8');
  expect(exportedSvg).toContain('<svg');
  expect(exportedSvg).not.toMatch(/class="expanders?"/);
  expect(exportedSvg).not.toContain('data-expander-key');

  // Hybrid person search with Polish diacritic folding ("zolc" finds "Maria Żółć"); clicking directly focuses her as root
  await page.getByTestId('person-search-input').fill('zolc');
  await expect(page.getByTestId('person-search-results')).toContainText('Maria Żółć');
  await page.getByTestId('person-search-result-I5').click();
  await expect(page).toHaveURL(/root=I5/);

  // Switch via Left Rail to Person Info Page -> shows Maria Żółć, then navigate to Piotr Kowalski via family link
  await page.getByTestId('rail-plugin-person-info-oaks').click();
  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Maria Żółć');
  await expect(infoFrame.locator('h2').first()).toContainText('Najbliższa rodzina');
  await infoFrame.locator('.family-link', { hasText: 'Piotr Kowalski' }).click();
  await expect(infoFrame.locator('h1')).toContainText('Piotr Kowalski');
});

test('uploads local .ged file directly in center DataLoaderPanel, shows in Recent, persists in IndexedDB across reload, and deletes cleanly', async ({
  page,
}) => {
  await page.goto('/');

  // Pre-select Person Info on left rail, upload file in center -> mounts directly
  await page.getByTestId('rail-plugin-person-info-oaks').click();
  await page.getByTestId('launcher-file-input').setInputFiles({
    name: 'curie.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(SAMPLE_REMOTE_GED, 'utf8'),
  });

  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Maria Curie-Skłodowska');

  // User's uploaded file DOES appear in Recently Used when returning to DataLoaderPanel
  await page.getByTestId('btn-brand-home').click();
  await expect(page.getByTestId('launcher-recent-datasets')).toBeVisible();
  await page.locator('[data-testid^="launcher-recent-local:"]').first().click();
  await expect(infoFrame.locator('h1')).toContainText('Maria Curie-Skłodowska');

  // Reload page: IndexedDB persistence restores the exact local tree seamlessly
  await page.reload();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]').locator('h1'),
  ).toContainText('Maria Curie-Skłodowska');

  // Tree dropdown lists the recently used uploaded tree + Home Screen link; return home and delete from browser (2-step confirm)
  await page.getByTestId('btn-dataset-switcher').click();
  await expect(page.locator('[data-testid^="switcher-recent-local:"]')).toHaveCount(1);
  await page.getByTestId('switcher-back-launcher').click();
  await expect(page.getByTestId('data-loader-panel')).toContainText('curie.ged');
  const deleteBtn = page.locator('[data-testid^="delete-tree-"]').first();
  await deleteBtn.click();
  await expect(deleteBtn).toContainText('Confirm?');
  await expect(page.getByTestId('data-loader-panel')).toContainText('curie.ged');
  await deleteBtn.click();
  await expect(page.getByTestId('data-loader-panel')).not.toContainText('curie.ged');
});

test('loads GEDCOM from URL with Enter key in center DataLoaderPanel AND via unified dataset menu in workspace', async ({
  page,
}) => {
  // 1. Directly on initial screen: select Person Info on left rail, paste URL and press Enter -> mounts immediately
  await page.goto('/');
  await page.getByTestId('rail-plugin-person-info-oaks').click();
  const launcherUrlInput = page.getByTestId('launcher-url-input');
  await launcherUrlInput.fill(`${fixtureOrigin}/sample.ged`);
  await launcherUrlInput.press('Enter');

  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Maria Curie-Skłodowska');
  // Remote OBJE.FILE HTTPS portrait renders inside Person Info Page and Topola Tree Chart!
  await expect(infoFrame.locator('img[alt="Maria Curie-Skłodowska"]')).toBeVisible();

  await page.getByTestId('rail-plugin-topola-oaks').click();
  await expect(
    page
      .frameLocator('iframe[data-oaks-plugin="topola-oaks"]')
      .locator('#topola-chart image')
      .first(),
  ).toBeVisible();
  await page.getByTestId('rail-plugin-person-info-oaks').click();

  // 2. From inside workspace: tree dropdown -> Home Screen link returns to DataLoaderPanel to load another URL
  await page.getByTestId('btn-dataset-switcher').click();
  await expect(page.locator('[data-testid^="switcher-recent-url:"]')).toHaveCount(1);
  await page.getByTestId('switcher-back-launcher').click();
  const reloadUrlInput = page.getByTestId('launcher-url-input');
  await expect(reloadUrlInput).toBeVisible();
  await reloadUrlInput.fill(`${fixtureOrigin}/sample.ged`);
  await reloadUrlInput.press('Enter');
  await expect(infoFrame.locator('h1')).toContainText('Maria Curie-Skłodowska');
});

test('proposes CORS proxy only AFTER direct fetch fails and loads only when user clicks Retry via CORS proxy', async ({
  page,
}) => {
  let proxyCalls = 0;
  await page.route(/https:\/\/cors-blocked\.example\/family\.ged/, async (route) => {
    await route.abort('failed');
  });
  await page.route(
    /https:\/\/topolaproxy\.bieda\.it\/https:\/\/cors-blocked\.example\/family\.ged/,
    async (route) => {
      proxyCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: SAMPLE_REMOTE_GED,
      });
    },
  );

  await page.goto('/');
  await page.getByTestId('rail-plugin-person-info-oaks').click();
  const urlInput = page.getByTestId('launcher-url-input');
  await urlInput.fill('https://cors-blocked.example/family.ged');
  await urlInput.press('Enter');

  // Direct fetch failed: proxy must NOT have been called silently, and Retry via CORS proxy offer appears
  await expect(page.getByTestId('cors-proxy-offer')).toBeVisible();
  expect(proxyCalls).toBe(0);

  // User explicitly opts in -> loads via proxy and shows Via CORS proxy badge
  await page.getByTestId('btn-retry-cors-proxy').click();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]').locator('h1'),
  ).toContainText('Maria Curie-Skłodowska');
  await expect(page.getByTestId('cors-proxy-badge')).toBeVisible();
  expect(proxyCalls).toBe(1);
});

test('connects Public WikiTree source (mocked API) via center DataLoaderPanel using CORS proxy off apps.wikitree.com', async ({
  page,
}) => {
  const requestedUrls: string[] = [];
  await page.route(/api\.wikitree\.com\/api\.php/, async (route) => {
    const reqUrl = route.request().url();
    requestedUrls.push(reqUrl);
    const url = new URL(reqUrl.replace('https://topolaproxy.bieda.it/', ''));
    const action = url.searchParams.get('action');
    if (action === 'getPeople') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify([
          {
            people: {
              'Windsor-1': {
                Id: 100,
                Name: 'Windsor-1',
                FirstName: 'Elizabeth',
                LastNameAtBirth: 'Windsor',
                LongName: 'Elizabeth Windsor',
                Gender: 'Female',
                BirthDate: '1926-04-21',
                BirthLocation: 'London, England',
                Father: 101,
              },
              'Windsor-2': {
                Id: 101,
                Name: 'Windsor-2',
                FirstName: 'George',
                LastNameAtBirth: 'Windsor',
                LongName: 'George Windsor',
                Gender: 'Male',
              },
            },
          },
        ]),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify([{ matches: [] }]),
    });
  });

  await page.goto('/');
  await expect(page.getByTestId('launcher-wikitree-proxy-info')).toBeVisible();
  await expect(page.getByTestId('launcher-wikitree-proxy-info').locator('a')).toHaveAttribute(
    'href',
    'https://apps.wikitree.com/apps/wiech13/topola-studio/',
  );

  await page.getByTestId('rail-plugin-person-info-oaks').click();
  await page.getByTestId('launcher-wikitree-input').fill('Windsor-1');
  await page.getByTestId('launcher-wikitree-submit').click();

  await expect(page.getByTestId('btn-dataset-switcher')).toContainText('WikiTree (Windsor-1)');
  await expect(page.getByTestId('cors-proxy-badge')).toBeVisible();
  await expect(page.getByTestId('wikitree-proxy-banner')).toBeVisible();
  await expect(page.getByTestId('wikitree-proxy-banner-link')).toHaveAttribute(
    'href',
    'https://apps.wikitree.com/apps/wiech13/topola-studio/?source=wikitree%3AWindsor-1',
  );
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]').locator('h1'),
  ).toContainText('Elizabeth Windsor');
  expect(requestedUrls.length).toBeGreaterThan(0);
  expect(requestedUrls.every((u) => u.startsWith('https://topolaproxy.bieda.it/'))).toBe(true);
});

test('shows clear localized errors for private and missing WikiTree profiles', async ({ page }) => {
  await page.route(/api\.wikitree\.com\/api\.php/, async (route) => {
    const reqUrl = route.request().url();
    const url = new URL(reqUrl.replace('https://topolaproxy.bieda.it/', ''));
    const keys = url.searchParams.get('keys') ?? '';
    if (keys === 'Hartenthaler-1') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify([
          {
            status: '',
            resultByKey: { 'Hartenthaler-1': { Id: 3072007 } },
            people: {
              '-1': {
                Id: -1,
                Privacy: 20,
                Privacy_IsPrivate: true,
                Privacy_IsPublic: false,
                Privacy_IsOpen: false,
                Privacy_IsAtLeastPublic: false,
              },
            },
          },
        ]),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify([
        {
          status: '',
          resultByKey: {
            [keys]: { status: 'Invalid profile', Id: null },
          },
          people: [],
        },
      ]),
    });
  });

  await page.goto('/');

  await page.getByTestId('launcher-wikitree-input').fill('Hartenthaler-1');
  await page.getByTestId('launcher-wikitree-submit').click();
  await expect(page.getByTestId('launcher-error')).toContainText(
    'WikiTree profile Hartenthaler-1 is private and cannot be opened',
  );

  await page.getByTestId('launcher-wikitree-input').fill('NonExistent-999999');
  await page.getByTestId('launcher-wikitree-submit').click();
  await expect(page.getByTestId('launcher-error')).toContainText(
    'WikiTree profile NonExistent-999999 was not found',
  );
});

test('narrow mobile viewport keeps Dataset Switcher, Export, Gear Menu, 1-click visualization switcher, and Quick-Config Bar inside viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?source=demo');

  // Topbar controls all remain visible AND unclipped inside 390px viewport
  await expect(page.getByTestId('btn-dataset-switcher')).toBeVisible();
  await expect(page.getByTestId('btn-export-menu')).toBeVisible();
  await expect(page.getByTestId('btn-studio-menu')).toBeVisible();
  const gearBox = await page.getByTestId('btn-studio-menu').boundingBox();
  expect(gearBox).not.toBeNull();
  expect(gearBox!.x + gearBox!.width).toBeLessThanOrEqual(390);

  // Desktop left rail is hidden; compact mobile horizontal switcher is visible
  await expect(page.getByTestId('mobile-visualization-bar')).toBeVisible();
  await expect(page.getByTestId('quick-settings-bar')).toBeVisible();

  // Switch visualization in 1 click on mobile
  await page.getByTestId('mobile-rail-plugin-fancy-tree-oaks').click();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="fancy-tree-oaks"]').locator('#fancy-tree-chart'),
  ).toBeVisible();
});

test('drag-and-drop onto center dropzone saves file once (no duplicate IndexedDB entries)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('launcher-file-dropzone')).toBeVisible();

  await page.evaluate((gedText) => {
    const dt = new DataTransfer();
    dt.items.add(new File([gedText], 'dropped-single.ged', { type: 'text/plain' }));
    const dropzone = document.querySelector('[data-testid="launcher-file-dropzone"]')!;
    dropzone.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
  }, SAMPLE_REMOTE_GED);

  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();

  // Verify Saved in Browser on Home Screen has exactly 1 entry (not 2!)
  await page.getByTestId('btn-dataset-switcher').click();
  await page.getByTestId('switcher-back-launcher').click();
  await expect(page.locator('[data-testid^="stored-tree-"]')).toHaveCount(1);
});

test('custom manifest URL via query param never auto-executes until user approves; canceling gate from workspace keeps active visualization intact', async ({
  page,
}) => {
  const customManifestUrl = `${fixtureOrigin}/custom-manifest.json`;
  await page.goto(`/?plugin=${encodeURIComponent(customManifestUrl)}`);

  await expect(page.getByTestId('security-gate-modal')).toBeVisible();
  await expect(page.getByTestId('gate-plugin-title')).toContainText('Custom Reference Fixture');
  await expect(page.getByTestId('gate-sha256')).toContainText(
    fixtureBundles.get('reference-plugin')!.sha256,
  );
  await expect(page.locator('iframe[data-oaks-plugin]')).toHaveCount(0);

  await page.getByTestId('gate-approve-btn').click();
  await expect(page.getByTestId('security-gate-modal')).toBeHidden();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="custom-ref-plugin"]').locator('#ref-plugin-root'),
  ).toBeVisible();

  // Custom plugin appears in the left rail so the user can switch between it and registry plugins
  await expect(page.getByTestId('rail-plugin-custom-ref-plugin')).toBeVisible();
  await expect(page.getByTestId('rail-plugin-custom-ref-plugin')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Switch to Topola Tree Chart, then back to the custom plugin in 1 click (already approved!)
  await page.getByTestId('rail-plugin-topola-oaks').click();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();
  await expect(page.getByTestId('rail-plugin-custom-ref-plugin')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  await page.getByTestId('rail-plugin-custom-ref-plugin').click();
  await expect(page.getByTestId('security-gate-modal')).toBeHidden();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="custom-ref-plugin"]').locator('#ref-plugin-root'),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('security-gate-modal')).toBeHidden();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="custom-ref-plugin"]').locator('#ref-plugin-root'),
  ).toBeVisible();
  await expect(page.getByTestId('rail-plugin-custom-ref-plugin')).toBeVisible();

  // Clear approvals from Gear menu
  await page.getByTestId('btn-studio-menu').click();
  await page.getByTestId('btn-clear-approvals').click();
  await page.keyboard.press('Escape');

  // Switch to Topola Tree Chart, then open custom manifest from Gear menu & Cancel -> Topola stays alive!
  await page.getByTestId('rail-plugin-topola-oaks').click();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();
  await page.getByTestId('btn-studio-menu').click();
  await page.getByTestId('menu-open-catalog').click();
  await page.getByTestId('custom-manifest-input').fill(customManifestUrl);
  await page.getByTestId('btn-load-custom-manifest').click();
  await expect(page.getByTestId('security-gate-modal')).toBeVisible();
  await page.getByTestId('gate-cancel-btn').click();
  await expect(page.getByTestId('security-gate-modal')).toBeHidden();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();

  // Removing custom plugin from the rail cleans it up immediately
  await page.getByTestId('rail-remove-custom-ref-plugin').click();
  await expect(page.getByTestId('rail-plugin-custom-ref-plugin')).toHaveCount(0);
});

test('network-enabled fixture gate lists exact allowed origin and Embed Mode hides chrome while enforcing gate', async ({
  page,
}) => {
  const netManifestUrl = `${fixtureOrigin}/network-manifest.json`;
  await page.goto(`/?embed=1&plugin=${encodeURIComponent(netManifestUrl)}`);

  await expect(page.getByTestId('studio-topbar')).toHaveCount(0);
  await expect(page.getByTestId('visualization-rail')).toHaveCount(0);
  await expect(page.getByTestId('quick-settings-bar')).toHaveCount(0);
  await expect(page.getByTestId('embed-overlay')).toBeVisible();
  await expect(page.getByTestId('security-gate-modal')).toBeVisible();
  await expect(page.getByTestId('gate-network-list')).toContainText(allowedOrigin);

  await page.getByTestId('gate-approve-btn').click();
  await expect(
    page
      .frameLocator('iframe[data-oaks-plugin="network-fixture-plugin"]')
      .locator('#network-probe-result'),
  ).toBeVisible();
});

test('opens Visualization About modal from subtle info icon on rail cards (screenshots, lightbox, changelog, Use button & PL locale)', async ({
  page,
}) => {
  await page.goto('/');

  // 1. Before loading data: verify rail thumbnails load real PNGs cleanly, then inspect inactive Fancy Tree
  const railThumb = page.getByTestId('rail-plugin-topola-oaks').locator('img');
  await expect(railThumb).toHaveAttribute('src', /\/assets\/topola-oaks\/preview\.png$/);
  await expect
    .poll(async () =>
      railThumb.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBeGreaterThan(0);

  await page.getByTestId('rail-info-fancy-tree-oaks').click();
  const modal = page.getByTestId('visualization-info-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Fancy Tree');
  await expect(page.getByTestId('viz-info-version')).toHaveText(/^v\d+\.\d+\.\d+/);
  await expect(modal).toContainText('Przemek Wiech');
  await expect(modal).toContainText('Apache-2.0');
  await expect(page.getByTestId('viz-info-screenshots')).toBeVisible();
  const modalShotImg = page.getByTestId('viz-info-screenshot-0').locator('img');
  await expect
    .poll(async () =>
      modalShotImg.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(page.getByTestId('viz-info-about')).toContainText('botanical-style');
  await expect(page.getByTestId('viz-info-changelog')).toContainText('v0.1.0');

  // Click first screenshot to enlarge inline lightbox
  await page.getByTestId('viz-info-screenshot-0').click();
  await expect(page.getByTestId('viz-info-lightbox')).toBeVisible();

  // Click "Use Visualization" -> closes modal and marks Fancy Tree active on rail
  await page.getByTestId('viz-info-use-btn').click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId('rail-plugin-fancy-tree-oaks')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // 2. With a loaded dataset: open About modal for active Topola Tree Chart -> shows Active badge, chart stays intact
  await page.goto('/?source=demo');
  const topolaFrame = page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]');
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible();

  await page.getByTestId('rail-info-topola-oaks').click();
  await expect(modal).toBeVisible();
  await expect(page.getByTestId('viz-info-active-badge')).toBeVisible();
  await expect(page.getByTestId('viz-info-version')).toHaveText(/^v\d+\.\d+\.\d+/);
  await expect(page.getByTestId('viz-info-repo-link')).toHaveAttribute(
    'href',
    'https://github.com/PeWu/topola-oaks',
  );
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible();

  // 3. Switch to Polish locale and verify localized section headings in About modal
  await page.getByTestId('btn-studio-menu').click();
  await page.getByTestId('btn-locale-pl').click();
  await page.keyboard.press('Escape');

  await page.getByTestId('rail-info-person-info-oaks').click();
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Przykładowe zrzuty ekranu');
  await expect(modal).toContainText('Historia zmian');
  await expect(page.getByTestId('viz-info-use-btn')).toHaveText('Otwórz w panelu 1');
});

test('person search supports ArrowDown/ArrowUp/Enter keyboard navigation into results list', async ({
  page,
}) => {
  await page.goto('/?source=demo&plugin=person-info-oaks&root=I1');
  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Łukasz Kowalski');

  const input = page.getByTestId('person-search-input');
  await input.click();
  await input.fill('Kowalsk');

  const resultsBox = page.getByTestId('person-search-results');
  const options = resultsBox.locator('[role="option"]');
  await expect(options.first()).toBeVisible();
  const count = await options.count();
  expect(count).toBeGreaterThan(1);

  // Down arrow jumps focus directly from search box to first result
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(0)).toBeFocused();

  // Second Down arrow moves to second result
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toBeFocused();

  // Up arrow returns to first result, another Up returns to search input
  await page.keyboard.press('ArrowUp');
  await expect(options.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(input).toBeFocused();

  // ArrowDown twice then Enter selects the second matching person and closes results
  const secondName = (await options.nth(1).locator('div').first().textContent())?.trim() ?? '';
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  await expect(resultsBox).toBeHidden();
  await expect(infoFrame.locator('h1')).toContainText(secondName);
});

test('browser Back navigation returns to launcher instead of skipping /', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('data-loader-panel')).toBeVisible();

  await page.getByTestId('preset-dataset-curie').click();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();

  await page.getByTestId('rail-plugin-fancy-tree-oaks').click();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="fancy-tree-oaks"]').locator('#fancy-tree-chart'),
  ).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/panes=topola-oaks(%2C|,)person-info-oaks/);
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();

  await page.goBack();
  await expect(page.getByTestId('data-loader-panel')).toBeVisible();
});

test('canceling SecurityGate on initial custom plugin URL falls back to curated plugin instead of blank canvas', async ({
  page,
}) => {
  const customManifestUrl = `${fixtureOrigin}/custom-manifest.json`;
  await page.goto(`/?plugin=${encodeURIComponent(customManifestUrl)}`);

  await expect(page.getByTestId('security-gate-modal')).toBeVisible();
  await page.getByTestId('gate-cancel-btn').click();
  await expect(page.getByTestId('security-gate-modal')).toBeHidden();
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();
});

test('broken registry error boundary Reload button retries and recovers when registry becomes available', async ({
  page,
}) => {
  let failRegistry = true;
  const testRegistryUrl = 'https://registry-retry.example/registry.json';
  await page.route(testRegistryUrl, async (route) => {
    if (failRegistry) {
      await route.fulfill({
        status: 500,
        contentType: 'text/plain',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: 'Registry unavailable',
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        plugins: [
          {
            id: 'custom-ref-plugin',
            title: 'Recovered Fixture',
            description: 'Recovered plugin',
            author: 'Test',
            protocolVersion: '1',
            bundleUrl: `${fixtureOrigin}/reference-plugin.js`,
            sha256: fixtureBundles.get('reference-plugin')!.sha256,
            networkAccess: [],
            supportedFormats: ['simple'],
            capabilities: { queries: ['getAll'] },
            curated: true,
          },
        ],
      }),
    });
  });

  await page.goto(`/?registry=${encodeURIComponent(testRegistryUrl)}`);
  await expect(page.getByTestId('pane-error-boundary')).toBeVisible();

  failRegistry = false;
  await page.locator('[data-testid="pane-error-boundary"] button').click();
  await expect(page.getByTestId('pane-error-boundary')).toHaveCount(0);
  await expect(page.getByTestId('data-loader-panel')).toBeVisible();
  await expect(page.getByTestId('rail-plugin-custom-ref-plugin')).toBeVisible();
});

test('rejects empty/0-person GEDCOM, deduplicates re-uploaded filenames, and skips CORS proxy offer on HTTP 500', async ({
  page,
}) => {
  await page.goto('/');

  // Empty 0-byte file
  await page.getByTestId('launcher-file-input').setInputFiles({
    name: 'empty.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from('', 'utf8'),
  });
  await expect(page.getByTestId('launcher-error')).toContainText('no individuals');
  await expect(page.locator('[data-testid^="stored-tree-"]')).toHaveCount(0);

  // Header-only 0-person file
  await page.getByTestId('launcher-file-input').setInputFiles({
    name: 'header-only.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from('0 HEAD\n1 CHAR UTF-8\n0 TRLR\n', 'utf8'),
  });
  await expect(page.getByTestId('launcher-error')).toContainText('no individuals');
  await expect(page.locator('[data-testid^="stored-tree-"]')).toHaveCount(0);

  // HTTP 500 remote URL must NOT offer CORS proxy
  const urlInput = page.getByTestId('launcher-url-input');
  await urlInput.fill(`${fixtureOrigin}/500.ged`);
  await urlInput.press('Enter');
  await expect(page.getByTestId('launcher-error')).toContainText('HTTP 500');
  await expect(page.getByTestId('cors-proxy-offer')).toHaveCount(0);

  // Re-uploading the same filename updates in place (no duplicate IndexedDB chip)
  await page.getByTestId('launcher-file-input').setInputFiles({
    name: 'same-name.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(SAMPLE_REMOTE_GED, 'utf8'),
  });
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();
  await page.getByTestId('btn-brand-home').click();
  await expect(page.locator('[data-testid^="stored-tree-"]')).toHaveCount(1);

  await page.getByTestId('launcher-file-input').setInputFiles({
    name: 'same-name.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(SAMPLE_REMOTE_GED, 'utf8'),
  });
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();
  await page.getByTestId('btn-brand-home').click();
  await expect(page.locator('[data-testid^="stored-tree-"]')).toHaveCount(1);
});

test('direct dataset switch clears search query & pluginState; invalid URL params fail cleanly or fall back', async ({
  page,
}) => {
  // Invalid root falls back to default root rather than rendering an empty chart
  await page.goto('/?source=demo&plugin=person-info-oaks&root=NONEXISTENT');
  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Łukasz Kowalski');
  await expect(page).toHaveURL(/root=I1/);

  // Unknown preset & unknown source show clear errors
  await page.goto('/?source=preset:nonexistent');
  await expect(page.getByTestId('launcher-error')).toContainText('not found');
  await page.goto('/?source=unknown:foo');
  await expect(page.getByTestId('launcher-error')).toContainText('Unsupported data source');

  // Unknown plugin ID shows plugin-not-found error
  await page.goto('/?source=demo&plugin=does-not-exist');
  await expect(page.getByTestId('pane-error-boundary')).toContainText('not found');

  // Upload two local trees and verify direct switch clears PersonSearch & pluginState
  await page.goto('/');
  await page.getByTestId('launcher-file-input').setInputFiles({
    name: 'tree-a.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(SAMPLE_REMOTE_GED, 'utf8'),
  });
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();
  await page.getByTestId('btn-brand-home').click();
  await page.getByTestId('launcher-file-input').setInputFiles({
    name: 'tree-b.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      SAMPLE_REMOTE_GED.replace('Maria /Curie-Skłodowska/', 'Jan /Nowak/'),
      'utf8',
    ),
  });
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();

  // Inject pluginState into URL and type in PersonSearch, then switch directly via switcher menu
  const fakeState = Buffer.from(JSON.stringify({ expanded: ['I1'] })).toString('base64url');
  await page.goto(`${page.url()}&pluginState=${fakeState}`);
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();
  await page.getByTestId('person-search-input').fill('Nowak');
  await page.getByTestId('btn-dataset-switcher').click();
  await page.locator('[data-testid^="switcher-recent-local:"]').nth(1).click();
  await expect(page.getByTestId('person-search-input')).toHaveValue('');
  await expect(page).not.toHaveURL(/pluginState=/);
});

test('mobile SettingsDrawer does not overlap wrapped topbar, number input clamps on blur, and locale syncs html lang', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/?source=demo&plugin=topola-oaks');
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="topola-oaks"]').locator('#topola-chart'),
  ).toBeVisible();

  await page.getByTestId('btn-quick-customize').click();
  await expect(page.getByTestId('settings-drawer')).toBeVisible();
  const rects = await page.evaluate(() => ({
    topbarBottom: document.querySelector('[data-testid="studio-topbar"]')!.getBoundingClientRect()
      .bottom,
    drawerTop: document.querySelector('[data-testid="settings-drawer"]')!.getBoundingClientRect()
      .top,
  }));
  expect(rects.drawerTop).toBeGreaterThanOrEqual(rects.topbarBottom - 1);

  // Typing out-of-range digit does not snap until blur
  const inp = page.locator('#setting-field-descendantGenerations');
  await inp.click();
  await inp.fill('');
  await page.keyboard.type('0');
  await expect(inp).toHaveValue('0');
  await inp.blur();
  await expect(inp).toHaveValue('1');

  // Close drawer and switch locale to Polish -> <html lang="pl">
  await page.keyboard.press('Escape');
  await page.getByTestId('btn-studio-menu').click();
  await page.getByTestId('btn-locale-pl').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe('pl');
});

test('UX improvements: launcher GitHub link, brand pointer cursor, non-destructive SourceModal, "/" search shortcut, lightbox Escape, rail catalog, and Embed Full Studio link', async ({
  page,
}) => {
  await page.goto('/');

  // 1. Launcher shows GitHub link, hides removed pills, and brand home button has pointer cursor
  await expect(page.getByTestId('launcher-selected-plugin')).toHaveCount(0);
  await expect(page.getByTestId('launcher-github-link')).toHaveAttribute(
    'href',
    'https://github.com/PeWu/topola-studio',
  );
  await expect(page.getByTestId('btn-brand-home')).toHaveCSS('cursor', 'pointer');
  await page.getByTestId('rail-plugin-person-info-oaks').click();

  // 2. WikiTree input starts empty (placeholder only)
  await expect(page.getByTestId('launcher-wikitree-input')).toHaveValue('');

  // 3. Rail catalog footer button opens PluginCatalogModal
  await page.getByTestId('btn-rail-catalog').click();
  await expect(page.getByTestId('plugin-catalog-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('plugin-catalog-modal')).toBeHidden();

  // 4. Open sample tree, then open SourceModal non-destructively from DatasetSwitcherMenu and cancel
  await page.getByTestId('preset-dataset-demo').click();
  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Łukasz Kowalski');

  await page.getByTestId('btn-dataset-switcher').click();
  await page.getByTestId('switcher-open-source-modal').click();
  await expect(page.getByTestId('source-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('source-modal')).toBeHidden();
  // Active visualization stayed intact
  await expect(infoFrame.locator('h1')).toContainText('Łukasz Kowalski');

  // 5. Global "/" shortcut focuses PersonSearch and selecting a result clears the query
  await page.keyboard.press('/');
  const searchInput = page.getByTestId('person-search-input');
  await expect(searchInput).toBeFocused();
  await searchInput.fill('Anna');
  await expect(page.getByTestId('person-search-results')).toBeVisible();
  await searchInput.press('Enter');
  await expect(searchInput).toHaveValue('');

  // 6. Lightbox Escape closes only the lightbox, leaving VisualizationInfoModal open
  await page.getByTestId('rail-info-topola-oaks').click();
  await expect(page.getByTestId('visualization-info-modal')).toBeVisible();
  await page.getByTestId('viz-info-screenshot-0').click();
  await expect(page.getByTestId('viz-info-lightbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('viz-info-lightbox')).toBeHidden();
  await expect(page.getByTestId('visualization-info-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('visualization-info-modal')).toBeHidden();

  // 7. Embed Mode exposes "Open in Full Studio" link without embed=1
  await page.goto('/?embed=1&source=demo&plugin=topola-oaks');
  const fullLink = page.getByTestId('embed-open-full');
  await expect(fullLink).toBeVisible();
  const href = await fullLink.getAttribute('href');
  expect(href).toContain('source=demo');
  expect(href).not.toContain('embed=');
});

test('multi-pane workspace: default 70/30 layout, cross-pane sync, preset switching, resize & mobile tabs', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?source=preset:curie');

  // 1. Default layout boots into 70/30 Main + Side with Topola Chart (Pane 1) + Person Info (Pane 2)
  await expect(page.getByTestId('layout-picker')).toBeVisible();
  await expect(page.getByTestId('layout-preset-main-side')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('workspace-pane-pane-1')).toHaveAttribute('data-focused', 'true');
  await expect(page.getByTestId('workspace-pane-pane-2')).toBeVisible();
  await expect(page.getByTestId('rail-slot-badge-topola-oaks-1')).toBeVisible();
  await expect(page.getByTestId('rail-slot-badge-person-info-oaks-2')).toBeVisible();

  const topolaFrame = page.frameLocator(
    '[data-testid="workspace-pane-pane-1"] iframe[data-oaks-plugin="topola-oaks"]',
  );
  const infoFrame = page.frameLocator(
    '[data-testid="workspace-pane-pane-2"] iframe[data-oaks-plugin="person-info-oaks"]',
  );
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible({ timeout: 15_000 });
  await expect(infoFrame.locator('h1')).toContainText('Maria Skłodowska-Curie', {
    timeout: 15_000,
  });

  // 2. Cross-pane sync: searching & selecting Pierre Curie updates BOTH panes
  const searchInput = page.getByTestId('person-search-input');
  await searchInput.fill('Pierre');
  await expect(page.getByTestId('person-search-results')).toBeVisible();
  await searchInput.press('Enter');
  await expect(infoFrame.locator('h1')).toContainText('Pierre Curie', { timeout: 10_000 });

  // 3. Splitter drag resizes panes cleanly over live iframes; double-click resets
  const pane1Before = await page.getByTestId('workspace-pane-pane-1').boundingBox();
  const handle = page.getByTestId('split-handle-split-root');
  const handleBox = await handle.boundingBox();
  expect(pane1Before).not.toBeNull();
  expect(handleBox).not.toBeNull();
  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox!.x - 140, handleBox!.y + handleBox!.height / 2, { steps: 6 });
  await page.mouse.up();
  const pane1AfterDrag = await page.getByTestId('workspace-pane-pane-1').boundingBox();
  expect(pane1AfterDrag!.width).toBeLessThan(pane1Before!.width - 80);

  await handle.dblclick();
  const pane1AfterReset = await page.getByTestId('workspace-pane-pane-1').boundingBox();
  expect(Math.abs(pane1AfterReset!.width - pane1Before!.width)).toBeLessThan(20);

  // 4. Switch to 1 + 2 Stacked Right preset -> 3rd pane mounts Fancy Tree while Panes 1 & 2 stay live
  await page.getByTestId('layout-preset-main-two-right').click();
  await expect(page.getByTestId('workspace-pane-pane-3')).toBeVisible();
  const fancyFrame = page.frameLocator(
    '[data-testid="workspace-pane-pane-3"] iframe[data-oaks-plugin="fancy-tree-oaks"]',
  );
  await expect(fancyFrame.locator('#fancy-tree-chart')).toBeVisible({ timeout: 15_000 });
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible();
  await expect(infoFrame.locator('h1')).toContainText('Pierre Curie');
  await expect(page).toHaveURL(/layout=main-two-right/);

  // 5. Maximize Pane 2 and restore -> all iframes remain live without blanking
  await page.getByTestId('pane-maximize-pane-2').click();
  await expect(page.getByTestId('workspace-pane-pane-2')).toBeVisible();
  await expect(page.getByTestId('workspace-pane-pane-1')).toBeHidden();
  await expect(infoFrame.locator('h1')).toContainText('Pierre Curie');
  await page.getByTestId('pane-maximize-pane-2').click();
  await expect(page.getByTestId('workspace-pane-pane-1')).toBeVisible();
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible();
  await expect(infoFrame.locator('h1')).toContainText('Pierre Curie');

  // 6. Decrease 3 -> 2 -> existing Pane 1 & Pane 2 types and rendered content stay intact
  await page.getByTestId('layout-preset-main-side').click();
  await expect(page.getByTestId('workspace-pane-pane-3')).toHaveCount(0);
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible();
  await expect(infoFrame.locator('h1')).toContainText('Pierre Curie');

  // 7. Decrease 2 -> 1 (Single pane) -> hides pane headers, keeps Pane 1 live, compact ?plugin= URL
  await page.getByTestId('layout-preset-single').click();
  await expect(page.getByTestId('pane-header-pane-1')).toHaveCount(0);
  await expect(page.getByTestId('workspace-pane-pane-2')).toHaveCount(0);
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible();
  await expect(page).toHaveURL(/plugin=topola-oaks/);
  await expect(page).not.toHaveURL(/layout=/);

  // 8. Expand back 1 -> 2 -> Pane 1 stays live and Pane 2 cleanly restores Person Info
  await page.getByTestId('layout-preset-main-side').click();
  await expect(page.getByTestId('workspace-pane-pane-2')).toBeVisible();
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible();
  await expect(infoFrame.locator('h1')).toContainText('Pierre Curie', { timeout: 15_000 });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('mobile-pane-tabs')).toBeVisible();
  // Mobile hides redundant per-pane header bar
  await expect(page.getByTestId('pane-header-pane-1')).toHaveCount(0);
  await page.getByTestId('mobile-pane-tab-pane-2').click();
  await expect(page.getByTestId('workspace-pane-pane-2')).toBeVisible();
  await expect(page.getByTestId('workspace-pane-pane-1')).toBeHidden();
  await expect(infoFrame.locator('h1')).toContainText('Pierre Curie');
});

test('multi-pane UX polish: zero-jump settings, iframe focus, Escape maximize, keyboard resize, close any pane & tablet auto-collapse', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?source=preset:curie');

  const topolaFrame = page.frameLocator(
    '[data-testid="workspace-pane-pane-1"] iframe[data-oaks-plugin="topola-oaks"]',
  );
  const infoFrame = page.frameLocator(
    '[data-testid="workspace-pane-pane-2"] iframe[data-oaks-plugin="person-info-oaks"]',
  );
  await expect(topolaFrame.locator('#topola-chart')).toBeVisible({ timeout: 15_000 });
  await expect(infoFrame.locator('h1')).toContainText('Maria Skłodowska-Curie', {
    timeout: 15_000,
  });

  // 1. Clicking Pane 2 header focuses Pane 2 immediately with ZERO vertical layout shift on QuickSettingsBar
  const p1BoxBefore = await page.getByTestId('workspace-pane-pane-1').boundingBox();
  await page.getByTestId('pane-switcher-pane-2').click();
  await expect(page.getByTestId('workspace-pane-pane-2')).toHaveAttribute('data-focused', 'true');
  await page.keyboard.press('Escape'); // close switcher menu
  await expect(page.getByTestId('quick-settings-bar')).toBeVisible();
  await expect(page.getByTestId('quick-settings-pane-badge')).toContainText('1');
  const p1BoxAfter = await page.getByTestId('workspace-pane-pane-1').boundingBox();
  expect(Math.abs(p1BoxAfter!.y - p1BoxBefore!.y)).toBeLessThanOrEqual(2);

  // 2. Direct iframe-to-iframe click moves focus from Pane 2 iframe back to Pane 1 iframe
  const p2Box = await page.getByTestId('workspace-pane-pane-2').boundingBox();
  await page.mouse.click(p2Box!.x + 40, p2Box!.y + 80);
  await expect(page.getByTestId('workspace-pane-pane-2')).toHaveAttribute('data-focused', 'true');
  await page.mouse.click(p1BoxAfter!.x + 40, p1BoxAfter!.y + 80);
  await expect(page.getByTestId('workspace-pane-pane-1')).toHaveAttribute('data-focused', 'true', {
    timeout: 3_000,
  });

  // 3. Keyboard resize on split handle (ArrowLeft shrinks Pane 1; Enter resets)
  const handle = page.getByTestId('split-handle-split-root');
  const wBeforeKey = (await page.getByTestId('workspace-pane-pane-1').boundingBox())!.width;
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  const wAfterKey = (await page.getByTestId('workspace-pane-pane-1').boundingBox())!.width;
  expect(wAfterKey).toBeLessThan(wBeforeKey - 50);
  await page.keyboard.press('Enter');
  const wAfterReset = (await page.getByTestId('workspace-pane-pane-1').boundingBox())!.width;
  expect(Math.abs(wAfterReset - wBeforeKey)).toBeLessThan(20);

  // 4. Maximize Pane 2 and press Escape to restore
  await page.getByTestId('pane-maximize-pane-2').click();
  await expect(page.getByTestId('workspace-pane-pane-1')).toBeHidden();
  await expect(page.getByTestId('pane-maximize-pane-2')).toContainText('Restore');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('workspace-pane-pane-1')).toBeVisible();

  // 5. Close Pane 1 directly -> Pane 2 (Person Info) becomes the single pane; expanding back avoids duplicates
  await page.getByTestId('pane-close-pane-1').click();
  await expect(page.getByTestId('workspace-pane-pane-2')).toHaveCount(0);
  await expect(page).toHaveURL(/plugin=person-info-oaks/);
  const remainingInfo = page.frameLocator(
    '[data-testid="workspace-pane-pane-1"] iframe[data-oaks-plugin="person-info-oaks"]',
  );
  await expect(remainingInfo.locator('h1')).toContainText('Maria Skłodowska-Curie', {
    timeout: 15_000,
  });

  await page.getByTestId('layout-preset-main-side').click();
  await expect(page.getByTestId('workspace-pane-pane-2')).toBeVisible();
  // Pane 2 should pick a complementary plugin (Topola Chart), NOT duplicate Person Info
  await expect(page.getByTestId('pane-switcher-pane-2')).toContainText('Topola Tree Chart');

  // 6. Tablet viewport (768x1024) auto-collapses rail so both panes remain readable (>= 200px)
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.getByTestId('visualization-rail')).toHaveAttribute('data-collapsed', 'true');
  const tabletPane2 = await page.getByTestId('workspace-pane-pane-2').boundingBox();
  expect(tabletPane2!.width).toBeGreaterThanOrEqual(198);
});

test('PersonSearch finds people by "First_name Last_name_of_spouse"', async ({ page }) => {
  await page.goto('/?source=demo&plugin=person-info-oaks&root=I1');
  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Łukasz Kowalski');

  const input = page.getByTestId('person-search-input');
  const resultsBox = page.getByTestId('person-search-results');

  // Maria Żółć (I5) is married to Jan Kowalski (I4)
  await input.click();
  await input.fill('Maria Kowalski');
  await expect(resultsBox).toContainText('Maria Żółć');
  await expect(page.getByTestId('person-search-result-I5')).toBeVisible();
  await expect(page.getByTestId('person-search-result-I4')).toHaveCount(0);

  // Zofia Świerczyńska (I7) is married to Stanisław Nowak (I6)
  await input.fill('Zofia Nowak');
  await expect(page.getByTestId('person-search-result-I7')).toBeVisible();

  // Symmetric & diacritic-folded: Łukasz Kowalski (I1) is married to Ewa Zielińska (I9)
  await input.fill('Lukasz Zielinska');
  await expect(page.getByTestId('person-search-result-I1')).toBeVisible();

  // Clicking spouse-surname match focuses that person
  await input.fill('Maria Kowalski');
  await page.getByTestId('person-search-result-I5').click();
  await expect(page).toHaveURL(/root=I5/);
  await expect(infoFrame.locator('h1')).toContainText('Maria Żółć');
});

test('PersonSearch prioritizes people closer to the current root person', async ({ page }) => {
  await page.goto('/?source=demo&plugin=person-info-oaks&root=I1');
  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Łukasz Kowalski');

  const input = page.getByTestId('person-search-input');
  const options = page.getByTestId('person-search-results').locator('[role="option"]');

  // With root=I1 (Łukasz Kowalski), Łukasz (d=0) is #1 and great-grandfather Tomasz (I12, d=3) ranks after closer relatives
  await input.click();
  await input.fill('Kowalski');
  await expect(options.first()).toHaveAttribute('data-testid', 'person-search-result-I1');
  const idsFromI1 = await options.evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-testid')),
  );
  expect(idsFromI1.indexOf('person-search-result-I2')).toBeLessThan(
    idsFromI1.indexOf('person-search-result-I12'),
  );
  expect(idsFromI1.indexOf('person-search-result-I4')).toBeLessThan(
    idsFromI1.indexOf('person-search-result-I12'),
  );

  // Switch root to I12 (Tomasz Kowalski) -> Tomasz (d=0), Jan (I4, d=1), Piotr (I2, d=2) lead the list
  await page.getByTestId('person-search-result-I12').click();
  await expect(page).toHaveURL(/root=I12/);
  await expect(infoFrame.locator('h1')).toContainText('Tomasz Kowalski');

  await input.click();
  await input.fill('Kowalski');
  await expect(options.nth(0)).toHaveAttribute('data-testid', 'person-search-result-I12');
  await expect(options.nth(1)).toHaveAttribute('data-testid', 'person-search-result-I4');
  await expect(options.nth(2)).toHaveAttribute('data-testid', 'person-search-result-I2');
});

test('plugin description renders inline Markdown (underscore italics and links) in catalog and info modal, and strips it in rail tooltip', async ({
  page,
}) => {
  const manifestUrl = `${fixtureOrigin}/markdown-desc-manifest.json`;
  await page.goto(`/?plugin=${encodeURIComponent(manifestUrl)}`);
  await expect(page.getByTestId('security-gate-modal')).toBeVisible();
  await page.getByTestId('gate-approve-btn').click();
  await expect(page.getByTestId('security-gate-modal')).toBeHidden();

  // 1. Rail tooltip strips inline Markdown syntax
  await expect(page.getByTestId('rail-plugin-markdown-desc-plugin')).toHaveAttribute(
    'title',
    'Genealogical fan chart (éventail généalogique) ported from Arbre-o-matic (MIT, Copyright © 2019 Florian Cassayre) for offline OAKS v1 hosts.',
  );

  // 2. Visualization Info Modal renders _italic_ and [text](url)
  await page.getByTestId('rail-info-markdown-desc-plugin').click();
  const about = page.getByTestId('viz-info-about');
  await expect(about).toBeVisible();
  await expect(about.locator('em')).toHaveText('éventail généalogique');
  const aboutLink = about.locator('a', { hasText: 'Arbre-o-matic' });
  await expect(aboutLink).toHaveAttribute(
    'href',
    'https://github.com/FlorianCassayre/Arbre-o-matic',
  );
  await page.keyboard.press('Escape');

  // 3. Plugin Catalog Modal renders _italic_ and [text](url)
  await page.getByTestId('btn-rail-catalog').click();
  const card = page.getByTestId('plugin-card-markdown-desc-plugin');
  await expect(card).toBeVisible();
  await expect(card.locator('em')).toHaveText('éventail généalogique');
  const cardLink = card.locator('a', { hasText: 'Arbre-o-matic' });
  await expect(cardLink).toHaveAttribute(
    'href',
    'https://github.com/FlorianCassayre/Arbre-o-matic',
  );
  await expect(card).not.toContainText('_éventail');
  await expect(card).not.toContainText('[Arbre-o-matic]');
});

test('fixed GEDCOM (single-tree mode) auto-loads relative static URL, hides dataset switcher, and omits source from URL', async ({
  page,
}) => {
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.resourceType() === 'document' && url.pathname === '/') {
      const response = await route.fetch();
      const body = (await response.text()).replace('{{ env `STATIC_URL` | html }}', 'family.ged');
      await route.fulfill({ response, body });
      return;
    }
    if (url.pathname === '/family.ged') {
      await route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        body: SAMPLE_REMOTE_GED,
      });
      return;
    }
    await route.continue();
  });

  // Even when ?source=demo is passed, single-tree mode stays pinned to STATIC_URL.
  await page.goto('/?plugin=person-info-oaks&source=demo');

  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Maria Curie-Skłodowska');

  await expect(page.getByTestId('brand-home-static')).toBeVisible();
  await expect(page.getByTestId('btn-brand-home')).toBeHidden();
  await expect(page.getByTestId('btn-dataset-switcher')).toBeHidden();
  await expect(page.getByTestId('data-loader-panel')).toBeHidden();
  await expect(page).not.toHaveURL(/[?&]source=/);
});

test('fixed GEDCOM (single-tree mode) shows error card instead of data loader on fetch failure and supports retry', async ({
  page,
}) => {
  let attempts = 0;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.resourceType() === 'document' && url.pathname === '/') {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        '{{ env `STATIC_URL` | html }}',
        'flaky-family.ged',
      );
      await route.fulfill({ response, body });
      return;
    }
    if (url.pathname === '/flaky-family.ged') {
      attempts += 1;
      if (attempts === 1) {
        await route.fulfill({ status: 404, body: 'Not found' });
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'text/plain; charset=utf-8',
          body: SAMPLE_REMOTE_GED,
        });
      }
      return;
    }
    await route.continue();
  });

  await page.goto('/?plugin=person-info-oaks');

  await expect(page.getByTestId('static-source-error')).toBeVisible();
  await expect(page.getByTestId('data-loader-panel')).toBeHidden();

  await page.getByTestId('btn-static-source-retry').click();
  const infoFrame = page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]');
  await expect(infoFrame.locator('h1')).toContainText('Maria Curie-Skłodowska');
  await expect(page.getByTestId('static-source-error')).toBeHidden();
});

const WIKITREE_APP_ORIGIN = 'https://apps.wikitree.com';
const WIKITREE_APP_PREFIX = '/apps/wiech13/topola-studio';
const WIKITREE_APP_URL = `${WIKITREE_APP_ORIGIN}${WIKITREE_APP_PREFIX}/`;

async function mountStudioOnWikiTreeHost(page: import('@playwright/test').Page, baseURL: string) {
  await page.route(`${WIKITREE_APP_ORIGIN}/**`, async (route) => {
    const reqUrl = new URL(route.request().url());
    const strippedPath = reqUrl.pathname.startsWith(WIKITREE_APP_PREFIX)
      ? reqUrl.pathname.slice(WIKITREE_APP_PREFIX.length) || '/'
      : reqUrl.pathname;
    const localUrl = new URL(strippedPath + reqUrl.search, baseURL).toString();
    const resp = await route.fetch({ url: localUrl });
    await route.fulfill({ response: resp });
  });
}

test('hides WikiTree login UI off apps.wikitree.com (CORS proxy mode)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('launcher-wikitree-proxy-info')).toBeVisible();
  await expect(page.getByTestId('launcher-wikitree-auth-bar')).toHaveCount(0);
  await expect(page.getByTestId('launcher-wikitree-login-btn')).toHaveCount(0);
  await expect(page.getByTestId('topbar-wikitree-login-btn')).toHaveCount(0);
  await expect(page.getByTestId('topbar-wikitree-user-menu')).toHaveCount(0);
});

test('supports WikiTree clientLogin, private profile access, and logout on apps.wikitree.com', async ({
  page,
  baseURL,
}) => {
  await mountStudioOnWikiTreeHost(page, baseURL!);

  let isSignedInOnServer = false;
  const apiRequests: Array<{ method: string; url: string; body: string | null }> = [];

  await page.route(/https:\/\/api\.wikitree\.com\/api\.php/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const postData = req.postData();
    apiRequests.push({ method: req.method(), url: req.url(), body: postData });

    const corsHeaders = {
      'Access-Control-Allow-Origin': WIKITREE_APP_ORIGIN,
      'Access-Control-Allow-Credentials': 'true',
    };

    // Browser navigation for clientLogin redirect or doLogout redirect
    if (req.isNavigationRequest()) {
      const action = url.searchParams.get('action');
      const returnURL = url.searchParams.get('returnURL');
      const doLogout = url.searchParams.get('doLogout');
      if (action === 'clientLogin' && returnURL) {
        if (doLogout === '1') {
          isSignedInOnServer = false;
          await route.fulfill({
            status: 200,
            contentType: 'text/html',
            body: `<!doctype html><script>window.location.replace(${JSON.stringify(returnURL)});</script>`,
          });
          return;
        }
        const redirect = new URL(returnURL);
        redirect.searchParams.set('authcode', 'TEST_AUTHCODE_789');
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: `<!doctype html><script>window.location.replace(${JSON.stringify(redirect.toString())});</script>`,
        });
        return;
      }
    }

    // POST clientLogin authcode exchange or checkLogin
    const params =
      req.method() === 'POST' && postData ? new URLSearchParams(postData) : url.searchParams;
    const action = params.get('action');

    if (action === 'clientLogin' && params.get('authcode') === 'TEST_AUTHCODE_789') {
      isSignedInOnServer = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify({
          clientLogin: {
            result: 'Success',
            userid: 987654,
            username: 'Wiech-13',
          },
        }),
      });
      return;
    }

    if (action === 'clientLogin' && params.get('checkLogin')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify({
          clientLogin: {
            checkLogin: Number(params.get('checkLogin')),
            result: isSignedInOnServer ? 'ok' : 'error',
          },
        }),
      });
      return;
    }

    if (action === 'getPeople') {
      const keys = params.get('keys') ?? '';
      if (keys.includes('Private-42') && !isSignedInOnServer) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: corsHeaders,
          body: JSON.stringify([
            {
              status: '',
              resultByKey: { 'Private-42': { Id: 42000 } },
              people: {
                '-1': {
                  Id: -1,
                  Privacy: 20,
                  Privacy_IsPrivate: true,
                  Privacy_IsAtLeastPublic: false,
                },
              },
            },
          ]),
        });
        return;
      }

      if (keys.includes('Private-42') && isSignedInOnServer) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: corsHeaders,
          body: JSON.stringify([
            {
              people: {
                'Private-42': {
                  Id: 42000,
                  Name: 'Private-42',
                  FirstName: 'Jan',
                  LastNameAtBirth: 'Private',
                  LongName: 'Jan Private',
                  Gender: 'Male',
                  BirthDate: '1980-05-10',
                  Privacy: 20,
                },
              },
            },
          ]),
        });
        return;
      }

      if (keys.includes('Wiech-13') && isSignedInOnServer) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: corsHeaders,
          body: JSON.stringify([
            {
              people: {
                'Wiech-13': {
                  Id: 987654,
                  Name: 'Wiech-13',
                  FirstName: 'Przemek',
                  LastNameAtBirth: 'Wiech',
                  LongName: 'Przemek Wiech',
                  Gender: 'Male',
                  Privacy: 30,
                },
              },
            },
          ]),
        });
        return;
      }
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify([{ people: {}, matches: [] }]),
    });
  });

  // 1. Load on apps.wikitree.com: login UI is shown, CORS proxy notice is hidden
  await page.goto(`${WIKITREE_APP_URL}?plugin=person-info-oaks`);
  await expect(page.getByTestId('launcher-wikitree-proxy-info')).toHaveCount(0);
  await expect(page.getByTestId('launcher-wikitree-login-btn')).toBeVisible();
  await expect(page.getByTestId('topbar-wikitree-login-btn')).toBeVisible();

  // 2. Trying to open a private profile prompts to sign in with WikiTree
  await page.getByTestId('launcher-wikitree-input').fill('Private-42');
  await page.getByTestId('launcher-wikitree-submit').click();
  await expect(page.getByTestId('launcher-error')).toContainText(
    'WikiTree profile Private-42 is private',
  );
  await expect(page.getByTestId('btn-error-wikitree-login')).toBeVisible();

  // 3. Clicking Sign in completes clientLogin redirect -> authcode exchange -> opens Private-42 directly
  await page.getByTestId('btn-error-wikitree-login').click();
  await expect(page.getByTestId('topbar-wikitree-user-menu')).toContainText('Wiech-13', {
    timeout: 15_000,
  });
  // authcode should be stripped from the address bar
  expect(page.url()).not.toContain('authcode');
  // Private-42 should now load directly (no CORS proxy banner)
  await expect(page.getByTestId('btn-dataset-switcher')).toContainText('WikiTree (Private-42)');
  await expect(page.getByTestId('wikitree-proxy-banner')).toHaveCount(0);
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]').locator('h1'),
  ).toContainText('Jan Private', { timeout: 15_000 });

  // 4. SourceModal displays logged-in WikiTree user and allows quick-open of own profile
  await page.getByTestId('btn-dataset-switcher').click();
  await page.getByTestId('switcher-open-source-modal').click();
  await expect(page.getByTestId('source-modal-wikitree-user')).toContainText('Wiech-13');
  await page.getByTestId('source-modal-wikitree-open-own').click();
  await expect(page.getByTestId('btn-dataset-switcher')).toContainText('WikiTree (Wiech-13)');
  await expect(
    page.frameLocator('iframe[data-oaks-plugin="person-info-oaks"]').locator('h1'),
  ).toContainText('Przemek Wiech', { timeout: 15_000 });

  // 5. Sign out via topbar menu redirects through doLogout=1 and clears authenticated state
  await page.getByTestId('topbar-wikitree-user-menu').click();
  await page.getByTestId('topbar-wikitree-logout-btn').click();
  await expect(page.getByTestId('topbar-wikitree-login-btn')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('topbar-wikitree-user-menu')).toHaveCount(0);

  // Verify direct api.wikitree.com calls were used (no CORS proxy)
  expect(apiRequests.some((r) => r.body?.includes('authcode=TEST_AUTHCODE_789'))).toBe(true);
  expect(apiRequests.some((r) => r.url.includes('doLogout=1'))).toBe(true);
});

test('verifies existing WikiTree session via checkLogin on apps.wikitree.com', async ({
  page,
  baseURL,
}) => {
  await mountStudioOnWikiTreeHost(page, baseURL!);

  let checkLoginResult: 'ok' | 'error' = 'ok';
  const checkLoginCalls: string[] = [];

  await page.route(/https:\/\/api\.wikitree\.com\/api\.php/, async (route) => {
    const req = route.request();
    const postData = req.postData();
    const params =
      req.method() === 'POST' && postData
        ? new URLSearchParams(postData)
        : new URL(req.url()).searchParams;

    const corsHeaders = {
      'Access-Control-Allow-Origin': WIKITREE_APP_ORIGIN,
      'Access-Control-Allow-Credentials': 'true',
    };

    if (params.get('action') === 'clientLogin' && params.get('checkLogin')) {
      checkLoginCalls.push(params.get('checkLogin')!);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify({
          clientLogin: {
            checkLogin: Number(params.get('checkLogin')),
            result: checkLoginResult,
          },
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify([{ people: {} }]),
    });
  });

  // Pre-seed stored WikiTree user in localStorage on apps.wikitree.com
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'topola-studio:wikitree-auth:v1',
      JSON.stringify({ userId: '987654', userName: 'Wiech-13' }),
    );
  });

  // 1. When checkLogin returns "ok", user remains signed in
  await page.goto(WIKITREE_APP_URL);
  await expect(page.getByTestId('launcher-wikitree-user')).toContainText('Wiech-13');
  await expect(page.getByTestId('topbar-wikitree-user-menu')).toContainText('Wiech-13');
  expect(checkLoginCalls).toContain('987654');

  // 2. When checkLogin returns "error" (expired/logged out at api.wikitree.com), stored auth is cleared
  checkLoginResult = 'error';
  await page.reload();
  await expect(page.getByTestId('launcher-wikitree-login-btn')).toBeVisible();
  await expect(page.getByTestId('topbar-wikitree-login-btn')).toBeVisible();
  await expect(page.getByTestId('topbar-wikitree-user-menu')).toHaveCount(0);
  const storedAfterExpiry = await page.evaluate(() =>
    window.localStorage.getItem('topola-studio:wikitree-auth:v1'),
  );
  expect(storedAfterExpiry).toBeNull();
});
