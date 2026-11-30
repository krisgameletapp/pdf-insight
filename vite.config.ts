import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// GitHub Pages serves the app from https://<user>.github.io/<repo>/
// so production assets (including the pdf.js worker) must be prefixed with the repo name.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/pdf-insight/' : '/',
  plugins: [react()],
  build: {
    target: 'es2022',
  },
}));
