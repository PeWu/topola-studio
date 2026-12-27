import { buildHostFrameSrcDirective } from '@oaksjs/shell';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Injects the host-page CSP meta tag:
 * - Strict production builds (`VITE_STRICT_FRAME_SRC=1`): `frame-src 'none'`
 * - Dev / Developer-Mode-enabled builds: `frame-src http://localhost:* http://127.0.0.1:*`
 * Always includes `object-src 'none'; base-uri 'self';` (omitting `script-src` because
 * OAKS `<iframe srcdoc>` plugins inherit host CSP and require their own nonce + `blob:` scripts).
 */
function hostFrameSrcCspPlugin(strictFrameSrc: boolean): Plugin {
  const frameSrc = buildHostFrameSrcDirective({ devMode: !strictFrameSrc });
  const csp = `object-src 'none'; base-uri 'self'; ${frameSrc};`;
  return {
    name: 'oaks-host-frame-src-csp',
    transformIndexHtml(html) {
      return html.replace('__OAKS_HOST_CSP__', csp);
    },
  };
}

/**
 * Optionally injects the cookieless Umami analytics script when both
 * `VITE_UMAMI_SCRIPT_URL` and `VITE_UMAMI_WEBSITE_ID` are set at build time.
 * Always strips URL query strings and hashes so user dataset URLs / WikiTree IDs
 * never leave the browser.
 */
function umamiAnalyticsPlugin(options: {
  scriptUrl?: string;
  websiteId?: string;
  domains?: string;
}): Plugin {
  const scriptUrl = options.scriptUrl?.trim();
  const websiteId = options.websiteId?.trim();
  const domains = options.domains?.trim();

  return {
    name: 'topola-umami-analytics',
    transformIndexHtml() {
      if (!scriptUrl || !websiteId) return [];
      const attrs: Record<string, string | boolean> = {
        defer: true,
        src: scriptUrl,
        'data-website-id': websiteId,
        'data-exclude-search': 'true',
        'data-exclude-hash': 'true',
      };
      if (domains) {
        attrs['data-domains'] = domains;
      }
      return [{ tag: 'script', attrs, injectTo: 'head' }];
    },
  };
}

export default defineConfig(({ command }) => {
  const base = process.env.VITE_BASE_URL || './';
  const strictFrameSrc =
    process.env.VITE_STRICT_FRAME_SRC !== undefined
      ? process.env.VITE_STRICT_FRAME_SRC === '1'
      : command === 'build';

  return {
    base,
    define: {
      __OAKS_STRICT_FRAME_SRC__: JSON.stringify(strictFrameSrc),
    },
    plugins: [
      react(),
      tailwindcss(),
      hostFrameSrcCspPlugin(strictFrameSrc),
      umamiAnalyticsPlugin({
        scriptUrl: process.env.VITE_UMAMI_SCRIPT_URL,
        websiteId: process.env.VITE_UMAMI_WEBSITE_ID,
        domains: process.env.VITE_UMAMI_DOMAINS,
      }),
    ],
    server: {
      port: 3000,
      strictPort: false,
    },
    preview: {
      port: 3000,
      strictPort: false,
    },
    build: {
      outDir: 'dist',
      sourcemap: process.env.VITE_SOURCEMAP === '1',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react/') || id.includes('/react-dom/')) return 'vendor-react';
            if (id.includes('/@radix-ui/')) return 'vendor-radix';
            if (id.includes('/i18next') || id.includes('/react-i18next')) return 'vendor-i18n';
            if (id.includes('/@oaksjs/') || id.includes('/fflate/') || id.includes('/zod/')) {
              return 'vendor-oaks';
            }
            if (id.includes('/lucide-react/')) return 'vendor-icons';
            return undefined;
          },
        },
      },
    },
  };
});
