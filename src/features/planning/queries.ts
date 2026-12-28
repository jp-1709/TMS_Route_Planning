import { keepPreviousData, queryOptions, type QueryClient } from '@tanstack/react-query'
import { refreshOrders } from '@/features/orders/queries'
import { api, type PlanQuery } from '@/services/api'
import { keys, STALE } from '@/services/queryKeys'

export const plansQuery = (q: PlanQuery) =>
  queryOptions({ queryKey: keys.planList(q), queryFn: ({ signal }) => api.planning.list(q, signal), staleTime: STALE.board, placeholderData: keepPreviousData })
export const boardQuery = (id: string) => queryOptions({ queryKey: keys.board(id), queryFn: ({ signal }) => api.planning.board(id, signal), staleTime: STALE.board })
export const planFleetQuery = (date: string, customer: string) =>
  queryOptions({ queryKey: keys.planFleet(date, customer), queryFn: ({ signal }) => api.planning.fleet(date, customer, signal), staleTime: STALE.board, enabled: !!date && !!customer })
export const planJobsQuery = (date: string, customer: string) =>
  queryOptions({ queryKey: keys.planJobs(date, customer), queryFn: ({ signal }) => api.planning.jobs(date, customer, signal), staleTime: STALE.board, enabled: !!date && !!customer })

/** After a plan was created, finalized, reopened or cancelled. The open board keeps the reply it already has. */
export const refreshPlans = (client: QueryClient) =>
  Promise.all([refreshOrders(client), client.invalidateQueries({ queryKey: keys.masters }), ...(['list', 'fleet', 'jobs'] as const).map((k) => client.invalidateQueries({ queryKey: ['plans', k] }))])
