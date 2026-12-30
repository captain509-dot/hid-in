import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const isCapacitorBuild = process.env.CAPACITOR_BUILD === 'true';

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    // R2-21: Allow http://localhost:4000 in CSP only during local Vite dev server
    command === 'serve' && {
      name: 'dev-csp-localhost',
      transformIndexHtml(html) {
        return html.replace(
          'connect-src \'self\'',
          'connect-src \'self\' http://localhost:4000 ws://localhost:5173'
        );
      }
    },
    // R2-21: Never inject PWA Service Worker into native Capacitor Android/iOS bundles
    !isCapacitorBuild &&
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: null,
        includeAssets: ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'sword-icon.svg'],
        manifest: false,
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallbackDenylist: [/^\/api\//, /^\/privacy$/, /^\/terms$/, /^\/delete-account$/]
        }
      })
  ].filter(Boolean),
  server: {
    port: 5173
  }
}));
