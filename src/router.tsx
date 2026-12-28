import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import { ErrorState } from './components/data/states'
import { ApiError, isRetryable } from './services/errors'
import { STALE } from './services/queryKeys'

export function createQueryClient() {
  // A lost Frappe session ends every request the same way: send the user to the login page once.
  const onError = (e: unknown) => {
    if (e instanceof ApiError && e.kind === 'auth') {
      const base = import.meta.env.VITE_FRAPPE_BASE_URL ?? ''
      // Served from one address, the login page can lead back to this screen.
      window.location.assign(`${base}/login${base ? '' : `?redirect-to=${encodeURIComponent(window.location.pathname)}`}`)
    }
  }
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: { staleTime: STALE.orders, retry: (n, e) => n < 1 && isRetryable(e), refetchOnWindowFocus: true },
      mutations: { retry: false },
    },
  })
}

export function getRouter(options: { history?: RouterHistory } = {}) {
  return createRouter({
    routeTree,
    context: { queryClient: createQueryClient() },
    defaultPreload: 'intent',
    // TanStack Query decides what is fresh, so the router keeps no second cache.
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} title="This screen stopped working" />,
    ...options,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
