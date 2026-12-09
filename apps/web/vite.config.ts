import legacy from '@vitejs/plugin-legacy';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

const pwa = VitePWA({
  registerType: 'autoUpdate',
  injectRegister: 'auto',
  includeAssets: ['icon.svg', 'apple-touch-icon.png'],
  manifest: {
    name: 'Bonepetite',
    short_name: 'Bonepetite',
    description: 'Tablaturas de fanfarra no método Pete Bone: criar, ouvir, montar repertórios e imprimir (trombone e trompete).',
    lang: 'pt-BR',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,svg,png,mjs}'],
    maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
    navigateFallback: 'index.html',
    runtimeCaching: [
      {
        urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
        handler: 'CacheFirst',
        options: { cacheName: 'fontes-google', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [0, 200] } },
      },
    ],
  },
});

// `vite build --mode single` gera um único index.html (para abrir sem servidor, sem modo offline).
export default defineConfig(({ mode }) => ({
  // legacy: um segundo pacote, sem módulos, para navegadores antigos (Android 4.4/5/6 e afins)
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [pwa, legacy({ targets: ['chrome >= 49', 'firefox >= 52', 'android >= 4.4', 'safari >= 11'] })])],
  base: './',
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
}));
