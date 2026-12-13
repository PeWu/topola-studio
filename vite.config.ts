import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Injects the normative host-page `frame-src` CSP meta tag:
 * - Strict production builds (`VITE_STRICT_FRAME_SRC=1`): `frame-src 'none'`
 * - Dev / Developer-Mode-enabled builds: `frame-src http://localhost:* http://127.0.0.1:*`
 */
function hostFrameSrcCspPlugin(strictFrameSrc: boolean): Plugin {
  const frameSrc = strictFrameSrc
    ? "frame-src 'none';"
    : 'frame-src http://localhost:* http://127.0.0.1:*;';
  return {
    name: 'oaks-host-frame-src-csp',
    transformIndexHtml(html) {
      return html.replace('__OAKS_HOST_CSP__', frameSrc);
    },
  };
}

export default defineConfig(() => {
  const base = process.env.VITE_BASE_URL || './';
  const strictFrameSrc = process.env.VITE_STRICT_FRAME_SRC === '1';

  return {
    base,
    plugins: [react(), tailwindcss(), hostFrameSrcCspPlugin(strictFrameSrc)],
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
      sourcemap: true,
    },
  };
});
