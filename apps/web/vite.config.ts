import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const apiTarget = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Script externe (pas de script en ligne) : compatible avec la CSP stricte de l'API.
      injectRegister: 'script-defer',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Portail magasin',
        short_name: 'Portail',
        description: 'Portail interne des magasins : demandes, suivi, procédures et contacts.',
        lang: 'fr',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#f6f7f9',
        theme_color: '#1d4f7a',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Seule la coquille de l'application est mise en cache : aucune donnée métier dans le navigateur.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: '/index.html',
        // Les fichiers servis par l'API (documents signés, pièces jointes, PDF, exports) ne
        // doivent jamais recevoir la coquille de l'application en guise de réponse.
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/health$/,
          /^\/ready$/,
          /^\/exports\//,
          /\/download(\?|$)/,
          /\/(files|attachments)\//,
          /\/printables\//,
          /\.(pdf|xlsx)(\?|$)/,
        ],
        runtimeCaching: [],
      },
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': apiTarget,
      '/health': apiTarget,
      '/ready': apiTarget,
    },
  },
  build: {
    // Pas de source maps publiques : le code source n'est pas exposé en production.
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    css: false,
  },
});
