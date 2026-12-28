import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import { ErrorState } from './components/data/states'
import { ApiError, isRetryable } from './services/errors'
import { STALE } from './services/queryKeys'

export function createQueryClient() {
  // A lost Frappe session ends every request the same way: send the user to the login page once.
  const onError = (e: unknown) => {
    if (e instanceof ApiError && e.kind === 'auth') window.location.assign(`${import.meta.env.VITE_FRAPPE_BASE_URL ?? ''}/login`)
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
