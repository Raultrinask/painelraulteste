import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'node:url';
import { MARK_HTML, STREAK_HTML, BAR_HTML } from './src/components/raulMark.mjs';

// Lê a versão do package.json e gera um Build ID estável
// (hash do version + productName — NÃO aleatório a cada build)
const pkg = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'));
const BUILD_ID = 'RO-' + crypto
  .createHash('sha256')
  .update(`${pkg.version}|${pkg.name}`)
  .digest('hex')
  .slice(0, 6)
  .toUpperCase();

export default defineConfig({
  plugins: [react(), {
    name: 'raul-mark',
    // A tela de abertura aparece antes do React, então a logo entra já no HTML.
    transformIndexHtml: {
      order: 'pre',
      handler: html => html.replace('<!--raul-mark-->', MARK_HTML + STREAK_HTML).replace('<!--raul-bar-->', BAR_HTML),
    },
  }],
  base: './', // Essencial para o Electron carregar os arquivos locais
  server: {
    watch: {
      ignored: ['**/dist-electron/**'],
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('react-dom') || id.includes('react-router') || id.includes('zustand') || /[/\\]react[/\\]/.test(id)) {
            return 'vendor-react';
          }
          if (id.includes('lucide-react')) {
            return 'vendor-icons';
          }
        },
      },
    },
  },
});