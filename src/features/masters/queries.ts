import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { api, type Resource } from '@/services/api'
import { keys, STALE } from '@/services/queryKeys'

export const masterQuery = <M>(resource: Resource<M>) =>
  queryOptions({ queryKey: keys.master(resource.doctype), queryFn: ({ signal }) => resource.list(signal), staleTime: STALE.masters })
export const settingsQuery = queryOptions({ queryKey: keys.master(api.settings.doctype), queryFn: async ({ signal }) => (await api.settings.list(signal))[0]!, staleTime: STALE.masters })

/** Orders and alerts repeat master data, so they are refreshed with it. */
export const refreshMasters = (client: QueryClient) =>
  Promise.all([keys.masters, keys.orders.all, keys.attention].map((queryKey) => client.invalidateQueries({ queryKey })))
