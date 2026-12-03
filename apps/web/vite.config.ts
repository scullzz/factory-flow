import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';
export default defineConfig({
  plugins: [react(), tailwindcss(), VitePWA({
    registerType: 'prompt',
    includeAssets: ['icon.svg','icon-192.png','icon-512.png'],
    manifest: { name: 'XO’JA — мясное производство', short_name: 'XO’JA', description: 'Склад, производство и финансы в одном месте', lang: 'ru', theme_color: '#80434c', background_color: '#faf7f6', display: 'standalone', start_url: '/', scope: '/', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] },
    workbox: { globPatterns: ['**/*.{js,css,html,png,svg,woff2}'], navigateFallbackDenylist: [/^\/api\//], runtimeCaching: [] }
  })],
  build: { rollupOptions: { output: { manualChunks: { charts: ['recharts'] } } } },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3001' } },
  preview: { port: 4173, proxy: { '/api': 'http://127.0.0.1:3001' } }
});
