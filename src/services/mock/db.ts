import { DOCTYPE, type DocTypeName } from '../transport'
import type { ActivityEntry, FrappeDoc, FilterCondition, FilterValue, ListParams, Outlet, SavedView } from '../types'
import { addDays, parseWall, toWall } from '@/lib/time'
import { buildSeed, DEMO_TODAY, type Seed } from './seed'

export type MockDb = Omit<Seed, 'outlets'> & { outlets: Outlet[]; savedViews: SavedView[]; activity: Map<string, ActivityEntry[]> }

export const createDb = (): MockDb => ({ ...buildSeed(), savedViews: [], activity: new Map() })

export const DEMO_USER = 'planner@demo'

const bootedAt = Date.now()
let tick = 0
/** Demo wall clock: starts at 14:05 on the demo date and runs in real time. */
export const now = () => toWall(new Date(parseWall(`${DEMO_TODAY} 14:05:00`).getTime() + (Date.now() - bootedAt)))
/** Frappe-style timestamp. The microseconds make every write distinct. */
export const stamp = () => `${now()}.${String(++tick % 1_000_000).padStart(6, '0')}`

export function collection(db: MockDb, doctype: DocTypeName): FrappeDoc[] {
  switch (doctype) {
    case DOCTYPE.order: return db.orders
    case DOCTYPE.item: return db.items
    case DOCTYPE.customer: return db.customers
    case DOCTYPE.brand: return db.brands
    case DOCTYPE.outlet: return db.outlets
    case DOCTYPE.warehouse: return db.warehouses
    case DOCTYPE.vehicle: return db.vehicles
    case DOCTYPE.driver: return db.drivers
    case DOCTYPE.template: return db.templates
    case DOCTYPE.plan: return db.plans
    case DOCTYPE.trip: return db.trips
    case DOCTYPE.importBatch: return db.importBatches
    case DOCTYPE.savedView: return db.savedViews
    case DOCTYPE.settings: return [db.settings]
  }
}

const SEARCH_FIELDS: Partial<Record<DocTypeName, string[]>> = {
  [DOCTYPE.order]: ['name', 'reference_number', 'outlet', 'outlet_name'],
  [DOCTYPE.item]: ['item_code', 'description'],
  [DOCTYPE.outlet]: ['name', 'outlet_name'],
}

const isCondition = (v: FilterValue): v is FilterCondition => Array.isArray(v)

function matches(value: unknown, filter: FilterValue): boolean {
  if (!isCondition(filter)) return value === filter
  const [op, arg] = filter
  const list = (Array.isArray(arg) ? arg : [arg]) as (string | number)[]
  const v = value as string | number
  switch (op) {
    case '=': return v === arg
    case '!=': return v !== arg
    case 'in': return list.includes(v)
    case 'not in': return !list.includes(v)
    case '>': return v != null && v > (arg as typeof v)
    case '<': return v != null && v < (arg as typeof v)
    case '>=': return v != null && v >= (arg as typeof v)
    case '<=': return v != null && v <= (arg as typeof v)
    case 'between': return v != null && v >= list[0]! && v <= list[1]!
    case 'is': return arg === 'set' ? v != null && v !== '' : v == null || v === ''
    case 'overlaps': return Array.isArray(value) && value.some((x) => list.includes(x as string))
  }
}

const collator = new Intl.Collator('en', { numeric: true })
function compare(a: unknown, b: unknown): number {
  if (a == null || b == null) return a == null ? (b == null ? 0 : 1) : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return collator.compare(String(a), String(b))
}

export function query<T extends FrappeDoc>(rows: T[], doctype: DocTypeName, params: ListParams) {
  const filters = Object.entries(params.filters ?? {})
  const needle = params.search?.trim().toLowerCase()
  const fields = SEARCH_FIELDS[doctype] ?? ['name']
  const at = (row: T, key: string) =>
    key === 'line_count' ? (row as unknown as { items: unknown[] }).items.length : (row as unknown as Record<string, unknown>)[key]
  const found = rows.filter(
    (r) => filters.every(([k, f]) => matches(at(r, k), f)) && (!needle || fields.some((f) => String(at(r, f) ?? '').toLowerCase().includes(needle))),
  )
  if (params.order_by) {
    const [key = 'name', dir] = params.order_by.split(' ')
    const sign = dir === 'desc' ? -1 : 1
    found.sort((a, b) => {
      const x = at(a, key)
      const y = at(b, key)
      // Blanks stay at the end in both directions.
      if (x == null || y == null) return compare(x, y)
      return sign * compare(x, y) || compare(a.name, b.name)
    })
  }
  const start = params.cursor ? Number(params.cursor) : (params.start ?? 0)
  const size = params.page_length ?? 50
  const end = start + size
  return { rows: found.slice(start, end), total: found.length, next_cursor: end < found.length ? String(end) : null }
}

/** History of seeded orders is derived from their state, then followed by what the user did in this session. */
export function activityOf(db: MockDb, orderName: string): ActivityEntry[] {
  const o = db.orders.find((x) => x.name === orderName)
  if (!o) return []
  const own = db.activity.get(orderName) ?? []
  const log: ActivityEntry[] = []
  const add = (at: string | undefined, by: string, text: string, ...params: (string | number)[]) => at && log.push({ at: at.slice(0, 19), by, text, params })
  if (o.owner === 'wms.integration@demo') {
    add(o.creation, 'WMS', 'Order received from the warehouse system')
    const plan = db.plans.find((p) => p.name === o.plan)
    const trip = db.trips.find((t) => t.name === o.trip)
    // Changes made in this session have their own entries, so only seeded plan links are derived.
    if (plan && !own.some((e) => e.text.startsWith('Added to plan'))) {
      add(plan.creation, 'planner@demo', 'Added to plan {0}', plan.plan_name)
      if (plan.status !== 'Draft') add(`${addDays(plan.movement_date, -1)} 14:00:00`, 'planner@demo', 'Plan finalized, order scheduled on trip {0}', trip?.name ?? '')
      if (trip?.actual_start) add(trip.actual_start, 'dispatch@demo', 'Trip {0} dispatched with {1}', trip.name, trip.vehicle)
      const stop = trip?.stops.find((s) => s.orders.includes(o.name))
      if (stop?.actual_departure) {
        const text = o.status === 'Failed' ? 'Delivery failed at {0}' : o.status === 'Partially Delivered' ? 'Partly delivered at {0}' : 'Delivered at {0}'
        add(stop.actual_departure, 'dispatch@demo', text, stop.outlet_name)
      }
    }
  }
  return [...log, ...own].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}
