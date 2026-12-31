import type { ItemQuery, OrderQuery } from './api'

/** Every query key in the app. Invalidate by prefix: `queryClient.invalidateQueries({ queryKey: keys.orders.all })`. */
export const keys = {
  session: ['session'] as const,
  attention: ['attention'] as const,
  importStatus: ['imports', 'latest'] as const,
  imports: ['imports'] as const,
  importFeed: ['imports', 'feed'] as const,
  orders: {
    all: ['orders'] as const,
    lists: ['orders', 'list'] as const,
    list: (q: OrderQuery) => ['orders', 'list', q] as const,
    counts: (q: OrderQuery) => ['orders', 'counts', q] as const,
    detail: (id: string) => ['orders', 'detail', id] as const,
    wmsReady: ['orders', 'wms-ready'] as const,
  },
  items: {
    all: ['items'] as const,
    lists: ['items', 'list'] as const,
    list: (q: ItemQuery) => ['items', 'list', q] as const,
    detail: (id: string) => ['items', 'detail', id] as const,
    lookup: (search: string) => ['items', 'lookup', search] as const,
  },
  masters: ['masters'] as const,
  master: (doctype: string) => ['masters', 'full', doctype] as const,
  outlets: ['masters', 'outlets'] as const,
  warehouses: ['masters', 'warehouses'] as const,
  draftPlans: ['plans', 'drafts'] as const,
  plans: ['plans'] as const,
  planList: (q: unknown) => ['plans', 'list', q] as const,
  planFleet: (date: string, customer: string) => ['plans', 'fleet', date, customer] as const,
  planJobs: (date: string, customer: string) => ['plans', 'jobs', date, customer] as const,
  board: (id: string) => ['plans', 'board', id] as const,
  trips: ['trips'] as const,
  tripList: (q: unknown) => ['trips', 'list', q] as const,
  trip: (id: string) => ['trips', 'detail', id] as const,
  reports: ['reports'] as const,
  day: (date: string) => ['reports', 'day', date] as const,
  tripReport: (q: unknown) => ['reports', 'trips', q] as const,
  views: (screen: string) => ['views', screen] as const,
  search: (text: string) => ['search', text] as const,
}

export const STALE = { masters: 10 * 60_000, orders: 30_000, board: 0 } as const
