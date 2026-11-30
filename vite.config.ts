import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * GitHub Pages cannot send HTTP headers, so the Content-Security-Policy goes into a
 * <meta> tag at build time (dev keeps Vite's inline HMR scripts working).
 */
function cspPlugin(apiUrl: string): Plugin {
  const apiOrigin = apiUrl ? new URL(apiUrl).origin : '';
  const csp = [
    "default-src 'self'",
    `connect-src 'self' ${apiOrigin}`.trim(),
    "script-src 'self'",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      ),
  };
}

// GitHub Pages serves the app from https://<user>.github.io/<repo>/
// so production assets (including the pdf.js worker) must be prefixed with the repo name.
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: command === 'build' ? '/pdf-insight/' : '/',
    plugins: [react(), cspPlugin(env.VITE_API_URL ?? '')],
    build: {
      target: 'es2022',
    },
  };
});
