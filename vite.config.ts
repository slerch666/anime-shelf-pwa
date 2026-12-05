import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const base =
    env.VITE_BASE_PATH ||
    (mode === 'production' ? '/anime-shelf-pwa/' : '/');

  return {
    base,
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.svg',
          'icons/icon-192.png',
          'icons/icon-512.png',
          'icons/apple-touch-icon.png',
        ],
        manifest: {
          name: 'Anime Shelf — Release Calendar & Collection',
          short_name: 'Anime Shelf',
          description:
            'Track upcoming anime Blu-ray, 4K UHD, and DVD releases, scan UPC/JAN barcodes, import collections, and sync across devices via Google Sheets.',
          theme_color: '#d44527',
          background_color: '#f7f4ef',
          display: 'standalone',
          orientation: 'portrait-primary',
          scope: './',
          start_url: './',
          icons: [
            {
              src: 'icons/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
          runtimeCaching: [
            {
              urlPattern: /data\.json(\?.*)?$/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'anime-calendar-data',
                expiration: {
                  maxEntries: 5,
                  maxAgeSeconds: 60 * 60 * 24 * 14,
                },
              },
            },
          ],
        },
      }),
    ],
    test: {
      globals: true,
      environment: 'node',
    },
  };
});
