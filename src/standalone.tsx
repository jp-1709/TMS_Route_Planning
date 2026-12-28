import '@/styles/app.css'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { createRoot } from 'react-dom/client'
import { setOutputHost } from './lib/output'
import { applyTheme } from './lib/prefs'
import { getRouter } from './router'

/**
 * Entry of the shareable demo. It runs inside a sandboxed frame that owns the address bar,
 * so screens are kept in memory and only the screen name is written to the hash.
 */
interface HostFrame {
  use?: (name: 'downloads') => Promise<{ save: (file: { filename: string; data: Blob }) => Promise<unknown> } | null>
}
const frame = (window as { claude?: HostFrame }).claude

if (frame?.use) {
  setOutputHost({
    async save(blob, filename) {
      const downloads = await frame.use!('downloads')
      if (!downloads) throw new Error('Downloads are not available in this preview.')
      await downloads.save({ filename, data: blob })
    },
    // The frame blocks printing, so documents are downloaded instead.
    print: null,
  })
}

const SCREENS: Record<string, string> = {
  orders: '/orders', items: '/masters/items', tower: '/', import: '/import', planning: '/planning', newplan: '/planning/new', demoplan: '/planning/P00434', trips: '/trips', reports: '/reports', vehicles: '/fleet/vehicles', drivers: '/fleet/drivers', customers: '/masters/customers', brands: '/masters/brands', outlets: '/masters/outlets', templates: '/masters/templates', setup: '/settings', design: '/settings/design-system',
}
const fromHash = () => SCREENS[location.hash.slice(1)]
const history = createMemoryHistory({ initialEntries: [fromHash() ?? '/'] })
const router = getRouter({ history })

router.subscribe('onResolved', ({ toLocation }) => {
  const name = Object.keys(SCREENS).find((k) => SCREENS[k] === toLocation.pathname)
  if (name && location.hash !== `#${name}`) window.history.replaceState(null, '', `#${name}`)
})
window.addEventListener('hashchange', () => {
  const path = fromHash()
  if (path && path !== router.state.location.pathname) router.history.push(path)
})

applyTheme()
createRoot(document.getElementById('app')!).render(<RouterProvider router={router} />)
