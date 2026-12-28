import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { AppShell } from '@/components/shell/app-shell'
import { NotFound } from '@/components/shell/not-found'
import css from '@/styles/app.css?url'

/** Applies the saved theme before first paint. */
const THEME_SCRIPT = `try{if(JSON.parse(localStorage.getItem('ils-tms.prefs')||'{}').theme==='light')document.documentElement.classList.add('light')}catch(e){}`

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'ILS Transport' },
    ],
    links: import.meta.env.VITE_STANDALONE ? [] : [{ rel: 'stylesheet', href: css }, { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
  }),
  // The standalone build brings its own index.html.
  ...(import.meta.env.VITE_STANDALONE ? {} : { shellComponent: Document }),
  component: Root,
  notFoundComponent: NotFound,
})

function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function Root() {
  const { queryClient } = Route.useRouteContext()
  return (
    <QueryClientProvider client={queryClient}>
      <AppShell>
        <Outlet />
      </AppShell>
    </QueryClientProvider>
  )
}
