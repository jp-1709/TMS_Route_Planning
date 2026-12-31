import { ORDER_STATUSES, ORDER_TABS, type OrderStatus, type OrderTab } from '@/domain/status'
import { isIsoDate } from '@/lib/time'
import type { OrderQuery } from '@/services/api'
import { CARGO_TYPES, type CargoType } from '@/services/types'

/** What the orders screen keeps in the URL. Defaults are left out to keep links short. */
export interface OrdersSearch {
  tab?: OrderTab
  /** The list of picked warehouse orders instead of the orders. */
  wms?: boolean
  q?: string
  from?: string
  to?: string
  brand?: string[]
  outlet?: string[]
  region?: string[]
  cargo?: CargoType[]
  status?: OrderStatus[]
  plan?: string
  unassigned?: boolean
  sort?: string
  page?: number
  size?: number
  /** Order shown in the drawer. */
  open?: string
  create?: boolean
}

const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) || undefined : undefined)
const date = (v: unknown) => (typeof v === 'string' && isIsoDate(v) ? v : undefined)
const int = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : undefined)
function list<T extends string>(v: unknown, allowed?: readonly T[]): T[] | undefined {
  if (!Array.isArray(v)) return undefined
  const kept = v.map(String).filter((x): x is T => !allowed || (allowed as readonly string[]).includes(x))
  return kept.length ? kept : undefined
}

export function validateOrdersSearch(s: Record<string, unknown>): OrdersSearch {
  const out: OrdersSearch = {
    tab: typeof s.tab === 'string' && s.tab in ORDER_TABS && s.tab !== 'pending' ? (s.tab as OrderTab) : undefined,
    wms: s.wms === true || undefined,
    q: str(s.q),
    from: date(s.from),
    to: date(s.to),
    brand: list(s.brand),
    outlet: list(s.outlet),
    region: list(s.region),
    cargo: list(s.cargo, CARGO_TYPES),
    status: list(s.status, ORDER_STATUSES),
    plan: str(s.plan),
    unassigned: s.unassigned === true || undefined,
    sort: str(s.sort),
    page: int(s.page, 2, 100_000),
    size: int(s.size, 10, 500),
    open: str(s.open),
    create: s.create === true || undefined,
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as OrdersSearch
}

export const toOrderQuery = (s: OrdersSearch): OrderQuery => ({
  tab: s.tab ?? 'pending',
  search: s.q,
  from: s.from,
  to: s.to,
  brand: s.brand,
  outlet: s.outlet,
  region: s.region,
  cargo: s.cargo,
  status: s.status,
  plan: s.plan,
  unassigned: s.unassigned,
  sort: effectiveSort(s),
  page: s.page ?? 1,
  size: s.size ?? 50,
})

/** Open work is read by due date, history by newest first. */
export const effectiveSort = (s: OrdersSearch) => s.sort ?? (s.tab === undefined ? 'shipmentDate' : undefined)

const FILTERS = ['q', 'from', 'to', 'brand', 'outlet', 'region', 'cargo', 'status', 'plan', 'unassigned'] as const
export const hasOrderFilters = (s: OrdersSearch) => FILTERS.some((k) => s[k] !== undefined)
export const clearedFilters = Object.fromEntries(FILTERS.map((k) => [k, undefined])) as Partial<OrdersSearch>
