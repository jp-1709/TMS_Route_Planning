import { keepPreviousData, queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from '@/lib/toast'
import { ORDER_TABS, type OrderStatus } from '@/domain/status'
import { t, tn } from '@/i18n'
import { fmtDate } from '@/lib/format'
import { api, type OrderQuery } from '@/services/api'
import { ConflictError, errorMessage } from '@/services/errors'
import type { BulkResult, OrderRow } from '@/services/models'
import { keys, STALE } from '@/services/queryKeys'
import type { Page } from '@/services/types'

export const ordersQuery = (q: OrderQuery) =>
  queryOptions({ queryKey: keys.orders.list(q), queryFn: ({ signal }) => api.orders.list(q, signal), staleTime: STALE.orders, placeholderData: keepPreviousData })

export const orderCountsQuery = (q: OrderQuery) => {
  // Counts do not depend on the tab, page or sort, so they share one cache entry.
  const base: OrderQuery = { ...q, tab: 'all', status: undefined, sort: undefined, page: 1, size: 1 }
  return queryOptions({ queryKey: keys.orders.counts(base), queryFn: ({ signal }) => api.orders.tabCounts(base, signal), staleTime: STALE.orders, placeholderData: keepPreviousData })
}
/** Shared by the tab's count and its list. The open tab asks again every minute. */
export const wmsReadyQuery = queryOptions({ queryKey: keys.orders.wmsReady, queryFn: ({ signal }) => api.orders.wmsReady(signal), staleTime: STALE.orders })
export const orderQuery = (id: string) =>
  queryOptions({ queryKey: keys.orders.detail(id), queryFn: ({ signal }) => api.orders.get(id, signal), staleTime: STALE.orders })
export const outletsQuery = queryOptions({ queryKey: keys.outlets, queryFn: api.masters.outlets, staleTime: STALE.masters })
export const draftPlansQuery = queryOptions({ queryKey: keys.draftPlans, queryFn: api.plans.drafts, staleTime: STALE.board })

/** Everything that shows order or plan figures. */
export function refreshOrders(client: QueryClient) {
  return Promise.all([keys.orders.all, keys.draftPlans, keys.attention, ['search']].map((queryKey) => client.invalidateQueries({ queryKey })))
}

/** Shows the change in every loaded list at once. Returns the undo for when the server refuses. */
function patchLists(client: QueryClient, ids: Set<string>, patch: Partial<OrderRow>) {
  const before = client.getQueriesData<Page<OrderRow>>({ queryKey: keys.orders.lists })
  for (const [key, page] of before) {
    if (!page) continue
    const { tab } = key[2] as OrderQuery
    const statuses: readonly OrderStatus[] = ORDER_TABS[tab]
    const rows = page.rows.map((r) => (ids.has(r.id) ? { ...r, ...patch } : r)).filter((r) => statuses.includes(r.status))
    client.setQueryData(key, { ...page, rows, total: page.total - (page.rows.length - rows.length) })
  }
  return () => before.forEach(([key, page]) => client.setQueryData(key, page))
}

export type OrderChange =
  | { kind: 'cancel'; orders: OrderRow[]; reason: string }
  | { kind: 'date'; orders: OrderRow[]; date: string }
  | { kind: 'plan'; orders: OrderRow[]; plan: { id: string; name: string; movementDate: string } }

const run = (c: OrderChange): Promise<BulkResult> =>
  c.kind === 'cancel' ? api.orders.cancel(c.orders, c.reason) : c.kind === 'date' ? api.orders.changeDate(c.orders, c.date) : api.orders.assignToPlan(c.orders, c.plan.id)

function doneText(c: OrderChange, n: number) {
  if (c.kind === 'cancel') return tn('{0} order cancelled', '{0} orders cancelled', n)
  if (c.kind === 'date') return tn('{0} order moved to {1}', '{0} orders moved to {1}', n, fmtDate(c.date))
  return tn('{0} order added to {1}', '{0} orders added to {1}', n, c.plan.name)
}

export function useOrderChange(onConflict: (e: ConflictError) => void) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    async onMutate(c) {
      await client.cancelQueries({ queryKey: keys.orders.lists })
      const patch: Partial<OrderRow> = c.kind === 'cancel' ? { status: 'Cancelled' } : { shipmentDate: c.kind === 'date' ? c.date : c.plan.movementDate }
      return patchLists(client, new Set(c.orders.map((o) => o.id)), patch)
    },
    onError(e, _c, rollback) {
      rollback?.()
      if (e instanceof ConflictError) onConflict(e)
      else toast.error(errorMessage(e))
    },
    onSuccess(result, c) {
      if (result.done.length) toast.success(doneText(c, result.done.length))
      if (result.failed.length)
        toast.warning(tn('{0} order was not changed', '{0} orders were not changed', result.failed.length), {
          description: result.failed.slice(0, 3).map((f) => f.message).join(' '),
          duration: 10_000,
        })
    },
    onSettled: () => refreshOrders(client),
  })
}
export const orderNoun = (n: number) => tn('{0} order', '{0} orders', n)
export const cancelTitle = (orders: OrderRow[]) => (orders.length === 1 ? t('Cancel order {0}', orders[0]!.id) : t('Cancel {0} orders', orders.length))
