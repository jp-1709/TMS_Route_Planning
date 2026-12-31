import type { z } from 'zod/mini'
import { ORDER_TABS, type OrderStatus, type OrderTab } from '@/domain/status'
import type { StopRecord, TripModel, TripRow, TripStopModel, BatchModel, BoardModel, BulkResult, DayModel, NewPlan, PlanJob, PlanRow, DraftPlan, ItemRow, OrderDetail, OrderRow, OutletRef } from './models'
import { fromItemFields, toItemRow, toOrderDetail, toOrderRow, toOutletRef, type ItemFields, type OrderDetailDoc } from './mappers'
import { camelDoc, snakeDoc, type Camel } from './camel'
import type { ImportOrder } from '@/domain/order-import'
import type { WmsReadyList, WmsSent } from './types/wms-ready'
import type { Layout } from '@/domain/planning'
import type { PlanStatus, TripStatus } from '@/domain/status'
import { loadList } from '@/domain/trip'
import { ApiError } from './errors'
import { fromLayout, toContext, toJob, toLayout, toTruck } from './plan-mapping'
import { DOCTYPE, type CallOptions, type DocTypeName, type Transport } from './transport'
import {
  brandSchema, customerSchema, driverSchema, itemSchema, orderListRowSchema, orderSchema, outletSchema, pageSchema, settingsSchema, templateSchema, vehicleSchema,
  type AttentionItem, type Brand, type CargoType, type DayDoc, type FilterValue, type FrappeDoc, type ImportBatch, type ListParams, type OrderCategory,
  type Outlet, type Page, type Plan, type PlanBoardDoc, type PlanOrder, type PlanSummaryDoc, type SavedView, type Session, type TripDetailDoc, type TripReportDoc, type TripSummaryDoc, type Warehouse,
} from './types'

// ---- Transport selection ----------------------------------------------------

let current: Promise<Transport> | null = null

function transport(): Promise<Transport> {
  // Loaded on demand: neither the demo data nor its generator reaches a Frappe build's first download.
  current ??=
    import.meta.env.VITE_API_MODE === 'frappe'
      ? import('./frappeTransport').then((m) =>
          m.createFrappeTransport({
            baseUrl: import.meta.env.VITE_FRAPPE_BASE_URL ?? '',
            csrfToken: () => (globalThis as { csrf_token?: string }).csrf_token,
          }),
        )
      : import.meta.env.VITE_API_MODE === 'live'
        ? import('./liveTransport').then((m) => m.createLiveTransport({ baseUrl: import.meta.env.VITE_FRAPPE_BASE_URL ?? '' }))
        : import('./mockTransport').then((m) => m.createMockTransport())
  return current
}
/** For tests and for the demo's "Reset data". */
export const setTransport = (t: Transport | null) => {
  current = t && Promise.resolve(t)
}

function parse<T>(schema: z.ZodMiniType<T>, data: unknown, what: string): T {
  const result = schema.safeParse(data)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  throw new ApiError('server', `Unexpected ${what} data from the server (${issue?.path.join('.') ?? ''}: ${issue?.message ?? ''}).`)
}

const list = async (doctype: DocTypeName, params: ListParams, opts?: CallOptions) => (await transport()).list(doctype, params, opts)
const call = async <T>(method: string, args: object = {}, opts?: CallOptions) => (await (await transport()).call(method, args, opts)) as T

/** Reads every page of a list, for exports. */
async function listAll<T>(load: (page: number, size: number) => Promise<Page<T>>): Promise<T[]> {
  const size = 500
  const rows: T[] = []
  for (let page = 1; ; page++) {
    const res = await load(page, size)
    rows.push(...res.rows)
    if (!res.rows.length || rows.length >= res.total) return rows
  }
}

// ---- Orders -----------------------------------------------------------------

export interface OrderQuery {
  tab: OrderTab
  search?: string
  from?: string
  to?: string
  brand?: string[]
  outlet?: string[]
  region?: string[]
  cargo?: CargoType[]
  status?: OrderStatus[]
  plan?: string
  /** Only orders that are on a plan but on no trip. */
  unassigned?: boolean
  sort?: string
  page: number
  size: number
}

export interface RecordRef {
  id: string
  modified?: string
}
const refs = (list: readonly RecordRef[]) => list.map((r) => ({ name: r.id, modified: r.modified }))

function orderFilters(q: OrderQuery): Record<string, FilterValue> {
  const f: Record<string, FilterValue> = {}
  if (q.from && q.to) f.shipment_date = ['between', [q.from, q.to]]
  else if (q.from) f.shipment_date = ['>=', q.from]
  else if (q.to) f.shipment_date = ['<=', q.to]
  if (q.brand?.length) f.brand = ['in', q.brand]
  if (q.outlet?.length) f.outlet = ['in', q.outlet]
  if (q.region?.length) f.region = ['in', q.region]
  if (q.cargo?.length) f.cargo_types = ['overlaps', q.cargo]
  if (q.plan) f.plan = q.plan
  if (q.unassigned) {
    f.trip = ['is', 'not set']
    if (!q.plan) f.plan = ['is', 'set']
  }
  return f
}
function statusFilter(q: OrderQuery): FilterValue {
  const inTab: readonly OrderStatus[] = ORDER_TABS[q.tab]
  return ['in', q.status?.length ? q.status.filter((s) => inTab.includes(s)) : inTab]
}

const ORDER_SORT: Record<string, string> = {
  id: 'name', reference: 'reference_number', outlet: 'outlet_name', brand: 'brand_name', shipmentDate: 'shipment_date',
  lines: 'line_count', qty: 'total_qty', cbm: 'total_cbm', weight: 'total_weight_kg', status: 'status',
  source: 'source_address', destination: 'destination_address', category: 'order_category',
}
const ITEM_SORT: Record<string, string> = {
  code: 'item_code', description: 'description', packaging: 'packaging_type', length: 'length_cm', width: 'width_cm',
  height: 'height_cm', weight: 'weight_kg', cbm: 'cbm', cargo: 'cargo_type', modified: 'modified',
}
/** UI sort is `column` or `-column`. */
function orderBy(sort: string | undefined, map: Record<string, string>, fallback: string) {
  const field = map[(sort ?? '').replace(/^-/, '')]
  return field ? `${field} ${sort!.startsWith('-') ? 'desc' : 'asc'}` : fallback
}

const orderPage = pageSchema(orderListRowSchema)

async function listOrders(q: OrderQuery, signal?: AbortSignal): Promise<Page<OrderRow>> {
  const raw = await list(DOCTYPE.order, {
    start: (q.page - 1) * q.size,
    page_length: q.size,
    search: q.search,
    filters: { ...orderFilters(q), status: statusFilter(q) },
    order_by: orderBy(q.sort, ORDER_SORT, 'name desc'),
  }, { signal })
  const page = parse(orderPage, raw, 'order')
  return { ...page, rows: page.rows.map(toOrderRow) }
}

export interface NewOrder {
  reference: string
  outlet: string
  shipmentDate: string
  category: OrderCategory
  remarks: string
  lines: { itemCode: string; qty: number }[]
}

interface RawBulk {
  done: string[]
  failed: { name: string; message: string }[]
}
const toBulk = (r: RawBulk): BulkResult => ({ done: r.done, failed: r.failed.map((f) => ({ id: f.name, message: f.message })) })

const orders = {
  list: listOrders,
  all: (q: OrderQuery) => listAll((page, size) => listOrders({ ...q, page, size })),
  tabCounts: (q: OrderQuery, signal?: AbortSignal) =>
    call<Record<OrderTab, number>>('orders.tab_counts', { filters: orderFilters(q), search: q.search }, { signal }),
  async get(id: string, signal?: AbortSignal): Promise<OrderDetail> {
    const d = await call<OrderDetailDoc>('orders.detail', { name: id }, { signal })
    return toOrderDetail({ ...d, order: parse(orderSchema, d.order, 'order') })
  },
  async create(o: NewOrder): Promise<string> {
    const doc = await (await transport()).insert(DOCTYPE.order, {
      reference_number: o.reference,
      outlet: o.outlet,
      shipment_date: o.shipmentDate,
      order_category: o.category,
      remarks: o.remarks,
      items: o.lines.map((l) => ({ item_code: l.itemCode, qty: l.qty })),
    })
    return parse(orderSchema, doc, 'order').name
  },
  /** Warehouse orders that are not in Distribution yet. */
  wmsReady: (signal?: AbortSignal) => call<WmsReadyList>('orders.wms_ready', {}, { signal }),
  addFromWms: (list: string[]) => call<WmsSent[]>('orders.wms_add', { orders: list }),
  cancel: async (list: RecordRef[], reason: string) => toBulk(await call<RawBulk>('orders.cancel', { orders: refs(list), reason })),
  changeDate: async (list: RecordRef[], date: string) => toBulk(await call<RawBulk>('orders.change_date', { orders: refs(list), date })),
  assignToPlan: async (list: RecordRef[], plan: string) => toBulk(await call<RawBulk>('orders.assign_to_plan', { orders: refs(list), plan })),
  /** Moves quantities, by line position, into a new order. Returns the new order's id. */
  async split(ref: RecordRef, reference: string, quantities: number[]): Promise<string> {
    const doc = await call<unknown>('orders.split', {
      name: ref.id,
      modified: ref.modified,
      reference_number: reference,
      lines: quantities.map((qty, idx) => ({ idx, qty })),
    })
    return parse(orderSchema, doc, 'order').name
  },
}

// ---- Items ------------------------------------------------------------------

export type ItemIssueFilter = 'size' | 'weight'
export interface ItemQuery {
  search?: string
  cargo?: CargoType[]
  packaging?: string[]
  missing?: ItemIssueFilter
  sort?: string
  page: number
  size: number
}
const itemPage = pageSchema(itemSchema)

async function listItems(q: ItemQuery, signal?: AbortSignal): Promise<Page<ItemRow>> {
  const filters: Record<string, FilterValue> = {}
  if (q.cargo?.length) filters.cargo_type = ['in', q.cargo]
  if (q.packaging?.length) filters.packaging_type = ['in', q.packaging]
  if (q.missing === 'size') filters.cbm = ['is', 'not set']
  if (q.missing === 'weight') filters.weight_kg = ['is', 'not set']
  const raw = await list(DOCTYPE.item, {
    start: (q.page - 1) * q.size,
    page_length: q.size,
    search: q.search,
    filters,
    order_by: orderBy(q.sort, ITEM_SORT, 'item_code asc'),
  }, { signal })
  const page = parse(itemPage, raw, 'item')
  return { ...page, rows: page.rows.map(toItemRow) }
}

export interface BulkUpsertResult {
  created: number
  updated: number
  failed: { name: string; message: string }[]
}

const items = {
  list: listItems,
  all: (q: ItemQuery) => listAll((page, size) => listItems({ ...q, page, size })),
  get: async (id: string, signal?: AbortSignal): Promise<ItemRow> => toItemRow(parse(itemSchema, await (await transport()).get(DOCTYPE.item, id, { signal }), 'item')),
  async create(code: string, fields: ItemFields): Promise<ItemRow> {
    return toItemRow(parse(itemSchema, await (await transport()).insert(DOCTYPE.item, { item_code: code, ...fromItemFields(fields) }), 'item'))
  },
  async update(ref: RecordRef, patch: Partial<ItemFields>): Promise<ItemRow> {
    return toItemRow(parse(itemSchema, await (await transport()).update(DOCTYPE.item, ref.id, fromItemFields(patch), ref.modified), 'item'))
  },
  bulkUpsert: (rows: ({ code: string } & Partial<ItemFields>)[]) =>
    call<BulkUpsertResult>('items.bulk_upsert', { rows: rows.map(({ code, ...f }) => ({ item_code: code, ...fromItemFields(f) })) }),
}

/** Maps a server copy carried by a ConflictError. */
export const conflictItem = (doc: Record<string, unknown> | null): ItemRow | null => {
  const parsed = itemSchema.safeParse(doc)
  return parsed.success ? toItemRow(parsed.data) : null
}

// ---- Masters, plans, workspace ------------------------------------------------

const masters = {
  async outlets(): Promise<OutletRef[]> {
    const [outlets, brands] = await Promise.all([
      list(DOCTYPE.outlet, { page_length: 1000, order_by: 'outlet_name asc' }) as Promise<Page<Outlet>>,
      list(DOCTYPE.brand, { page_length: 200 }) as Promise<Page<Brand>>,
    ])
    const names = new Map(brands.rows.map((b) => [b.name, b.brand_name]))
    return outlets.rows.map((o) => toOutletRef(o, names.get(o.brand) ?? o.brand))
  },
  warehouses: async () => ((await list(DOCTYPE.warehouse, { page_length: 100 })) as Page<Warehouse>).rows.map((w) => ({ id: w.name, name: w.warehouse_name, code: w.address_code })),
}

/** List, create and update for one master DocType. These lists are small, so screens load them whole. */
function resource<T extends FrappeDoc>(doctype: DocTypeName, schema: z.ZodMiniType<T>) {
  const page = pageSchema(schema)
  return {
    doctype,
    list: async (signal?: AbortSignal): Promise<Camel<T>[]> => {
      const load = async (n: number, size: number) =>
        parse(page, await list(doctype, { start: (n - 1) * size, page_length: size, order_by: 'name asc' }, { signal }), doctype)
      return (await listAll(load)).map(camelDoc)
    },
    create: async (model: Partial<Camel<T>>) => camelDoc(parse(schema, await (await transport()).insert(doctype, snakeDoc(model)), doctype)),
    update: async (ref: { name: string; modified?: string }, patch: Partial<Camel<T>>) =>
      camelDoc(parse(schema, await (await transport()).update(doctype, ref.name, snakeDoc(patch), ref.modified), doctype)),
  }
}
export interface Resource<M> {
  doctype: DocTypeName
  list: (signal?: AbortSignal) => Promise<M[]>
  create: (model: Partial<M>) => Promise<M>
  update: (ref: { name: string; modified?: string }, patch: Partial<M>) => Promise<M>
}

const settings = resource(DOCTYPE.settings, settingsSchema)
const resources = {
  customers: resource(DOCTYPE.customer, customerSchema),
  brands: resource(DOCTYPE.brand, brandSchema),
  outlets: resource(DOCTYPE.outlet, outletSchema),
  vehicles: resource(DOCTYPE.vehicle, vehicleSchema),
  drivers: resource(DOCTYPE.driver, driverSchema),
  templates: resource(DOCTYPE.template, templateSchema),
}

const imports = {
  async feed(limit: number): Promise<BatchModel[]> {
    const page = (await list(DOCTYPE.importBatch, { order_by: 'received_at desc', page_length: limit })) as Page<ImportBatch>
    return page.rows.map(camelDoc)
  },
  retry: async (name: string) => camelDoc(await call<ImportBatch>('imports.retry', { name })),
  /** Which of these references the server already has. Asked in blocks, so a large file stays within request limits. */
  async existing(references: string[], signal?: AbortSignal): Promise<Set<string>> {
    const known = new Set<string>()
    for (let i = 0; i < references.length; i += 2000)
      for (const r of await call<string[]>('imports.existing_references', { references: references.slice(i, i + 2000) }, { signal })) known.add(r)
    return known
  },
  commit: (upload: string, filename: string, orders: ImportOrder[]) =>
    call<{ created: string[]; failed: { name: string; message: string }[]; waiting?: string[] }>('imports.commit_orders', {
      upload,
      filename,
      orders: orders.map((o) => ({
        reference_number: o.reference, outlet: o.outlet, shipment_date: o.date, order_category: o.category, service_type: o.service || undefined,
        source_address: o.source || undefined, address_type: o.addressType || undefined, remarks: o.remarks,
        items: o.lines.map((l) => ({ item_code: l.item, qty: l.qty, weight_kg: l.weight, length_cm: l.length, width_cm: l.width })),
      })),
    }),
  sendDemoBatch: async (repeat: boolean) => camelDoc(await call<ImportBatch>('demo.send_batch', { repeat })),
}

const plans = {
  async drafts(): Promise<DraftPlan[]> {
    const page = (await list(DOCTYPE.plan, { filters: { status: 'Draft' }, order_by: 'movement_date asc', page_length: 100 })) as Page<Plan>
    return page.rows.map((p) => ({ id: p.name, name: p.plan_name, movementDate: p.movement_date, jobs: p.orders.length }))
  },
}

export interface PlanQuery {
  search?: string
  status?: PlanStatus[]
  /** Column id, with a leading `-` for descending. */
  sort?: string
  page: number
  size: number
}
const PLAN_SORT: Record<string, keyof PlanSummaryDoc> = { name: 'plan_name', date: 'movement_date', status: 'status', trips: 'trips', jobs: 'selected', volume: 'volume_utilization', weight: 'weight_utilization', distance: 'distance_km', by: 'created_by' }

const withLimit = (ctx: BoardModel['ctx'], signAbove?: number) => (signAbove ? { ...ctx, rules: { ...ctx.rules, signAbove } } : ctx)
const toBoard = (d: PlanBoardDoc): BoardModel => {
  const outlets = d.outlets.map((o) => parse(outletSchema, o, 'outlet'))
  const vehicles = new Map(d.vehicles.map((v) => [v.name, parse(vehicleSchema, v, 'vehicle')]))
  const drivers = new Map(d.drivers.map((x) => [x.name, parse(driverSchema, x, 'driver')]))
  const p = d.plan
  return {
    id: p.name, name: p.plan_name, date: p.movement_date, status: p.status, modified: p.modified ?? '', cancelReason: p.cancel_reason,
    ctx: withLimit(toContext(d.orders, outlets, d.warehouse, p), p.sign_above),
    trucks: p.vehicles.filter((v) => vehicles.has(v)).map((v) => toTruck(vehicles.get(v)!, drivers.get(p.drivers[p.vehicles.indexOf(v)] ?? ''), d.blocked[v])),
    selected: p.orders,
    layout: toLayout(d.trips, p.unassigned),
    warehouse: d.warehouse.warehouse_name,
    activity: d.activity,
    canOverride: d.can_override,
  }
}
/** `modified` is what the caller last saw. A newer copy on the server raises a ConflictError. */
export interface PlanRef {
  id: string
  modified: string
}
const step = (method: string) => async ({ id, modified }: PlanRef, args: object = {}, signal?: AbortSignal) =>
  toBoard(await call<PlanBoardDoc>(method, { plan: id, modified, ...args }, { signal }))

const planning = {
  async list(q: PlanQuery, signal?: AbortSignal): Promise<Page<PlanRow>> {
    const key = PLAN_SORT[q.sort?.replace(/^-/, '') ?? ''] ?? 'movement_date'
    const page = await call<Page<PlanSummaryDoc>>('planning.list', {
      search: q.search, status: q.status, order_by: `${key} ${!q.sort || q.sort.startsWith('-') ? 'desc' : 'asc'}`, start: (q.page - 1) * q.size, page_length: q.size,
    }, { signal })
    return { ...page, rows: page.rows.map(camelDoc) }
  },
  /** Vehicles and drivers that other plans use that day, and the vehicles of the plan before it. */
  fleet: async (date: string, customer: string, signal?: AbortSignal) => camelDoc(await call<{ busy: { vehicles: Record<string, string>; drivers: Record<string, string> }; previous: string[]; previous_date: string | null }>('planning.fleet', { date, customer }, { signal })),
  async jobs(date: string, customer: string, signal?: AbortSignal): Promise<PlanJob[]> {
    const rows = await call<PlanOrder[]>('planning.jobs', { date, customer }, { signal })
    return rows.map((o) => ({ ...toJob(o), received: o.creation?.slice(0, 19) ?? '', leftOver: o.left_over }))
  },
  /** The unfinished wizard of this user. Kept on the server, never in the browser. */
  draft: async () => (await call<{ state: string; saved_at: string } | null>('planning.wizard_draft', {}))?.state ?? null,
  saveDraft: (state: string | null) => call<null>('planning.save_wizard_draft', { state }),
  async create(p: NewPlan): Promise<string> {
    const { rules, name, date, fleet, jobs, ...rest } = p
    const plan = { ...rest, ...snakeDoc(rules), plan_name: name, movement_date: date, vehicles: fleet.map((f) => f.vehicle), drivers: fleet.map((f) => f.driver), orders: jobs }
    return (await call<{ name: string }>('planning.create', { plan })).name
  },
  board: async (id: string, signal?: AbortSignal) => toBoard(await call<PlanBoardDoc>('planning.board', { plan: id }, { signal })),
  /** Runs the optimizer. The mock uses a worker in this browser, Frappe will use the real one. */
  generate: (ref: PlanRef, signal?: AbortSignal) => step('planning.generate')(ref, {}, signal),
  save: (ref: PlanRef, layout: Layout) => step('planning.save')(ref, { layout: fromLayout(layout) }),
  override: (ref: PlanRef, vehicle: string, reason: string) => step('planning.override')(ref, { vehicle, reason }),
  finalize: (ref: PlanRef) => step('planning.finalize')(ref),
  reopen: (ref: PlanRef, reason: string) => step('planning.reopen')(ref, { reason }),
  cancel: (ref: PlanRef, reason: string) => step('planning.cancel')(ref, { reason }),
}

export interface View {
  id: string
  label: string
  state: string
}
const views = {
  async list(screen: SavedView['screen']): Promise<View[]> {
    const page = (await list(DOCTYPE.savedView, { filters: { screen }, order_by: 'label asc', page_length: 100 })) as Page<SavedView>
    return page.rows.map((v) => ({ id: v.name, label: v.label, state: v.state }))
  },
  save: async (screen: SavedView['screen'], label: string, state: string) => void (await (await transport()).insert(DOCTYPE.savedView, { screen, label, state })),
  remove: (id: string) => call<null>('views.remove', { name: id }),
}

const TRIP_SORT: Record<string, keyof TripSummaryDoc> = { id: 'name', plan: 'plan_name', status: 'status', vehicle: 'vehicle', driver: 'driver_name', start: 'planned_start', end: 'planned_end', jobs: 'jobs', stops: 'stops', volume: 'volume_utilization', weight: 'weight_utilization', late: 'late_minutes' }
export interface TripQuery {
  date?: string
  status?: TripStatus[]
  search?: string
  sort?: string
  page: number
  size: number
}
const toTrip = (d: TripDetailDoc): TripModel => {
  const orders = new Map(d.orders.map((o) => [o.name, parse(orderSchema, o, 'order')]))
  const { trip: x } = d
  const stops = x.stops.map((s): TripStopModel => {
    const list = s.orders.flatMap((id) => orders.get(id) ?? [])
    return {
      ...camelDoc(s), orders: list.map((o) => ({ id: o.name, reference: o.reference_number, status: o.status, items: o.items.map((l) => ({ code: l.item_code, description: l.description ?? '', cargo: l.cargo_type, qty: l.qty, delivered: l.delivered_qty ?? null })) })),
      qty: list.reduce((n, o) => n + o.total_qty, 0),
    }
  })
  return {
    ...camelDoc(x), stops, plan: camelDoc(d.plan), truck: camelDoc(d.vehicle), driver: camelDoc(d.driver), lastOdometer: d.last_odometer, activity: d.activity, notes: d.notes, loaded: x.loaded ?? [], modified: x.modified ?? '',
    load: loadList(stops.map((s) => ({ outlet: s.outlet, name: s.outletName, lines: s.orders.flatMap((o) => o.items) }))),
  }
}
export interface TripRef {
  name: string
  modified: string
}
export interface TripChange {
  change_type: 'Truck or Driver' | 'Add Order' | 'Remove Order' | 'Stop Order'
  reason: string
  job?: string
  vehicle?: string
  driver?: string
  outlets?: string[]
}
const tripStep = async ({ name, modified }: TripRef, method: string, args: object = {}) => toTrip(await call<TripDetailDoc>(`trips.${method}`, { trip: name, modified, ...args }))
const trips = {
  async list(q: TripQuery, signal?: AbortSignal): Promise<Page<TripRow>> {
    const page = await call<Page<TripSummaryDoc>>('trips.list', {
      date: q.date, status: q.status, search: q.search, order_by: `${TRIP_SORT[q.sort?.replace(/^-/, '') ?? ''] ?? 'name'} ${q.sort?.startsWith('-') ? 'desc' : 'asc'}`, start: (q.page - 1) * q.size, page_length: q.size,
    }, { signal })
    return { ...page, rows: page.rows.map(camelDoc) }
  },
  get: async (id: string, signal?: AbortSignal) => toTrip(await call<TripDetailDoc>('trips.detail', { trip: id }, { signal })),
  startLoading: (ref: TripRef) => tripStep(ref, 'start_loading'),
  stopLoading: (ref: TripRef) => tripStep(ref, 'stop_loading'),
  check: async (id: string, keys: string[], on: boolean) => (await call<{ loaded: string[] }>('trips.check', { trip: id, keys, on })).loaded,
  dispatch: (ref: TripRef, d: { actualStart: string; startOdometer: number | null }) => tripStep(ref, 'dispatch', snakeDoc(d)),
  recordStop: (ref: TripRef, s: StopRecord) => tripStep(ref, 'record_stop', snakeDoc(s)),
  /** Where the truck of a trip has been, as [longitude, latitude, time]. */
  track: async (trip: string, signal?: AbortSignal) => (await call<[number, number, string][]>('trips.track', { trip }, { signal })).map(([lng, lat]): [number, number] => [lng, lat]),
  close: (ref: TripRef, c: { actualEnd: string; endOdometer: number | null; delayReason?: string; delayNote?: string }) => tripStep(ref, 'close', snakeDoc(c)),
  cancel: (ref: TripRef, reason: string) => tripStep(ref, 'cancel', { reason }),
  /** Truck, driver, orders or stop order of a trip that left. It applies at once for a manager, otherwise it waits for approval. */
  change: ({ name, modified }: TripRef, c: TripChange) => call<{ change: string; approved: boolean }>('trips.change', { trip: name, modified, ...c }),
}

export interface ReportQuery {
  from: string
  to: string
  customer?: string
  brand?: string[]
  vehicle?: string[]
  driver?: string[]
}
const reports = {
  async day(date: string, signal?: AbortSignal): Promise<DayModel> {
    const d = await call<DayDoc>('reports.day', { date }, { signal })
    return { ...d, kpi: camelDoc(d.kpi), trips: d.trips.map((x) => ({ ...camelDoc(x), stops: x.stops.map(camelDoc) })) }
  },
  /** Every trip of the period. Both reports are built from these lines. */
  trips: (q: ReportQuery, signal?: AbortSignal) =>
    listAll((page, size) => call<Page<TripReportDoc>>('reports.trips', { ...q, start: (page - 1) * size, page_length: size }, { signal })),
}

const workspace = {
  session: () => call<Session>('workspace.session'),
  attention: () => call<AttentionItem[]>('workspace.attention'),
}

export const api = { orders, items, masters, resources, settings, imports, plans, planning, trips, reports, views, workspace }
