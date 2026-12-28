import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Builds the same routes and components as a folder of static files with relative
// paths, for a shareable demo that runs without a server. Run the normal build first
// if routes changed, because it regenerates src/routeTree.gen.ts.
export default defineConfig({
  base: './',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  worker: { format: 'es' },
  build: { outDir: 'dist-standalone', emptyOutDir: true, modulePreload: { polyfill: false } },
  plugins: [tailwindcss(), viteReact()],
})
