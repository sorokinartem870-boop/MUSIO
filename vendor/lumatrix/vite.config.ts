import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Base path is environment-driven so one config serves every deploy target:
//   BASE_PATH unset      -> '/'          root hosting / custom domain (lumatrix.js.org)
//   BASE_PATH=/lumatrix/ -> '/lumatrix/' GitHub Pages project sub-path
// Always keep a leading and trailing slash.
const base = process.env.BASE_PATH || '/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'MUSIO — Messenger',
        short_name: 'MUSIO',
        description: 'MUSIO — личные и групповые чаты, сообщения и звонки.',
        theme_color: '#f4f6f1',
        background_color: '#f4f6f1',
        display: 'standalone',
        orientation: 'any',
        scope: base,
        start_url: base,
        categories: ['social', 'communication'],
        icons: [
          { src: `${base}icons/icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
        ],
        shortcuts: [
          { name: 'New chat', short_name: 'New chat', description: 'Start a conversation', url: `${base}?action=new-chat`, icons: [{ src: `${base}icons/icon.svg`, sizes: 'any', type: 'image/svg+xml' }] },
          { name: 'Calls', short_name: 'Calls', description: 'Open recent calls', url: `${base}?section=calls`, icons: [{ src: `${base}icons/icon.svg`, sizes: 'any', type: 'image/svg+xml' }] }
        ]
      },
      workbox: {
        navigateFallback: `${base}index.html`,
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        cleanupOutdatedCaches: true,
        runtimeCaching: [{
          urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//i,
          handler: 'CacheFirst',
          options: { cacheName: 'musio-fonts', expiration: { maxEntries: 10, maxAgeSeconds: 31536000 } }
        }]
      },
      devOptions: { enabled: true }
    })
  ],
  server: { host: '0.0.0.0', allowedHosts: true },
})
