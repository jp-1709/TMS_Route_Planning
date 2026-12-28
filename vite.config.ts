import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

/** During development the Frappe site answers under the address of the app, so its login cookie works without CORS. */
const siteProxy = (target?: string) =>
  target ? Object.fromEntries(['/api', '/login', '/desk', '/app', '/assets', '/files', '/website_script.js'].map((path) => [path, { target, changeOrigin: true }])) : undefined

// The app is an authenticated console, so nothing renders on the server:
// SPA mode prerenders only the empty document shell.
export default defineConfig(({ mode }) => ({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  worker: { format: 'es' },
  server: { proxy: siteProxy(loadEnv(mode, process.cwd(), 'FRAPPE_').FRAPPE_SITE_URL) },
  plugins: [tailwindcss(), tanstackStart({ spa: { enabled: true } }), viteReact()],
}))

