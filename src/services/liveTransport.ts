import { round } from '@/domain/cbm'
import { ApiError, ConflictError } from './errors'
import { createLiveClient, type LiveClient } from './live/client'
import { buildDb, cmPer, kgPer, RULE_TO_ERP, RULES, rulesToErp, type LiveDb } from './live/map'
import { LiveStore } from './live/store'
import { collection, query } from './mock/db'
import { attention, find, handlers } from './mock/handlers'
import { dayDoc } from './mock/report-handlers'
import { DOCTYPE, type DocTypeName, type Transport } from './transport'
import type { WmsReadyList, WmsSent } from './types/wms-ready'
import type { DistributionOrder, Driver, FrappeDoc, ImportBatch, Item, LayoutDoc, Outlet, Plan, PlanBoardDoc, PlanningTemplate, Session, TripDetailDoc, Vehicle } from './types'

/** Methods that only read. Their rules are the same as in the demo, on other records. */
const READS = new Set(['orders.tab_counts', 'orders.detail', 'planning.list', 'planning.fleet', 'planning.jobs', 'trips.list', 'trips.detail', 'reports.trips'])
const NO_PLAN: Plan = { ...RULES, name: '', plan_name: 'Not from a route plan', customer: '', warehouse: '', movement_date: '', status: 'Finalized', vehicles: [], drivers: [], orders: [], unassigned: [], trips: [] }
const POLL_MS = 3_000
/** ERPNext makes a request, a job and their ledger rows for every order, so a large block would run into its time limit. */
const ORDERS_PER_REQUEST = 10
const IMPORT = 'quantbit_3pl.ils_tms.order_import.'
const WMS = 'quantbit_3pl.ils_tms.wms_orders.'
const ROUTING = 'quantbit_3pl.quantbit_routing_optimization.api.'
const SOLVE_LIMIT_MS = 10 * 60_000
const TRIP = 'quantbit_3pl.ils_tms.trip_actions.'
interface Proof { pod: string; waiting: string | null }

type Args = Record<string, unknown>
const refuse = (what: string) => new ApiError('validation', `${what} is not connected to ERPNext yet. Nothing was changed. Make this change in ERPNext.`)

/** Works on the DocTypes of quantbit_3pl as they are. See docs/live-connection.md. */
export function createLiveTransport({ baseUrl = '', client = createLiveClient(baseUrl), pollMs = POLL_MS }: { baseUrl?: string; client?: LiveClient; pollMs?: number } = {}): Transport {
  const store = new LiveStore(client)
  let built: { version: number; db: LiveDb } | null = null
  let zone: Promise<string> | null = null

  async function load(force = false): Promise<LiveDb> {
    await store.sync(force)
    if (built?.version !== store.version) built = { version: store.version, db: buildDb(store) }
    return built.db
  }
  /** The wall clock of the site, whatever the device is set to. */
  async function clock(): Promise<string> {
    zone ??= client.get<{ time_zone: string }>('frappe.client.get_time_zone').then((r) => r.time_zone)
    const timeZone = await zone.catch((e: unknown) => {
      zone = null
      throw e
    })
    return new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'medium' }).format(new Date())
  }

  async function session(): Promise<Session> {
    const [user, now] = await Promise.all([client.get<string>('frappe.auth.get_logged_user'), clock()])
    const cookie = typeof document === 'undefined' ? undefined : /(?:^|;\s*)full_name=([^;]*)/.exec(document.cookie)?.[1]
    return { user, full_name: cookie ? decodeURIComponent(cookie) : user, roles: [], today: now.slice(0, 10), now, demo: false, live: true }
  }

  // ---- Route plans ------------------------------------------------------------
  /** ERPNext lets a truck or driver run several trips a day and checks the hours itself, so another plan does not block them here. */
  const boardOf = async (db: LiveDb, name: unknown) => {
    const plan = find(db.plans, String(name), 'Plan')
    const board = structuredClone(handlers['planning.board']!({ ...db, plans: [plan] }, { plan: plan.name })) as PlanBoardDoc
    const side = await client.get<{ manage: boolean; log: { at: string; by: string; text: string }[] }>(`${ROUTING}plan_side`, { name: plan.name })
    board.can_override = side.manage
    board.activity = [...side.log, ...board.activity]
    return board
  }

  /** The plan as it is now, refused when it is no longer the one the user was looking at. */
  async function latest(name: unknown, modified: unknown) {
    const plan = find((await load(true)).plans, String(name), 'Plan')
    if (plan.modified !== modified) throw new ConflictError('Someone else changed this plan after you opened it.', plan as unknown as Record<string, unknown>)
    return plan
  }
  async function openPlan(name: unknown, modified: unknown) {
    const plan = await latest(name, modified)
    if (plan.status !== 'Draft') throw new ApiError('validation', `Plan ${plan.plan_name} is ${plan.status} and is locked.`)
    return plan
  }

  async function createPlan(input: Plan): Promise<{ name: string }> {
    const db = await load(true)
    const orders = input.orders.map((id) => find(db.orders, id, 'Order'))
    const gone = orders.find((o) => o.status !== 'Pending' || (o.plan && db.plans.find((p) => p.name === o.plan)?.status === 'Draft'))
    if (gone) throw new ApiError('validation', `Order ${gone.name} was changed or planned in the meantime. Choose the jobs again.`)
    const title = input.plan_name.trim()
    if (db.plans.some((p) => p.plan_name === title && p.status !== 'Cancelled')) throw new ApiError('validation', 'Another plan has this name.', { plan_name: 'Another plan has this name.' })
    const type = store.table('Route Plan Type').get(input.template ?? '')
    const company = String(store.table('Transport Job').get(orders[0]?.name ?? '')?.company ?? '')
    const plan_start = `${input.movement_date} ${input.driver_shift_start.slice(0, 5)}:00`
    const home = db.warehouses.find((w) => w.name === input.warehouse)
    // ERPNext works out each row itself: places, windows, the load that is still open and whether it may share a truck.
    const jobs = await Promise.all(orders.map((o) => client.get<object>(`${ROUTING}job_details`, { job: o.name, plan_start, company })))
    const vehicles = input.vehicles.map((id, i) => {
      const v = find(db.vehicles, id, 'Vehicle')
      return {
        vehicle: id, driver: input.drivers[i] || null, vehicle_type: v.vehicle_type, capacity_weight: round(v.payload_t * 1000, 3), capacity_volume: v.cbm, cost_per_km: Number(store.table('Transport Vehicle Type').get(v.vehicle_type)?.standard_cost_per_km ?? 0),
        start_location: home?.name, start_lat: home?.latitude, start_lng: home?.longitude,
      }
    })
    const doc = await client.insert<{ name: string }>('Route Plan Run', { plan_date: input.movement_date, company, adapter: 'TMS', plan_start, depot_location: home?.name, plan_name: title, ...rulesToErp(input), ...(type && { plan_type: type.name, return_to_start: type.return_to_start, check_permits: type.check_permits }), jobs, vehicles })
    await load(true)
    return { name: doc.name }
  }

  async function solve(name: string, signal?: AbortSignal) {
    const { queued } = await client.post<{ queued: number }>(`${ROUTING}solve_plan`, { name }, signal)
    const end = Date.now() + SOLVE_LIMIT_MS
    let db = await load(true)
    // Large plans are solved by a background job.
    while (queued && store.table('Route Plan Run').get(name)?.status === 'Solving') {
      if (Date.now() > end) throw new ApiError('server', 'The optimizer is still working. Open the plan again later.')
      await new Promise((done) => setTimeout(done, pollMs))
      signal?.throwIfAborted()
      db = await load(true)
    }
    if (store.table('Route Plan Run').get(name)?.status === 'Failed') throw new ApiError('validation', 'The optimizer could not solve this plan. Open it in ERPNext to see why.')
    return boardOf(db, name)
  }

  /** The planner's own layout. ERPNext checks load, temperature, permits and sharing again and works out the times. */
  async function savePlan(plan: Plan, layout: LayoutDoc) {
    const trips = layout.trips.map((x) => ({ vehicle: x.vehicle, stops: x.stops.map((s) => ({ orders: s.orders, locked: s.locked ? 1 : 0 })) }))
    await client.post(`${ROUTING}save_layout`, { name: plan.name, trips, modified: plan.modified })
    return boardOf(await load(true), plan.name)
  }

  /** A step that needs a reason. ERPNext checks the role and keeps the reason in the history of the plan. */
  async function withReason(method: string, name: unknown, modified: unknown, args: object) {
    const plan = await latest(name, modified)
    await client.post(ROUTING + method, { name: plan.name, modified, ...args })
    return boardOf(await load(true), plan.name)
  }

  /** The trip as ERPNext has it now. */
  async function tripNow(name: unknown) {
    const db = await load(true)
    return structuredClone(handlers['trips.detail']!({ ...db, plans: [...db.plans, NO_PLAN] }, { trip: name })) as TripDetailDoc
  }
  /** One step of a running trip. ERPNext applies the dispatch gates, proofs of delivery and billing rules. */
  async function step(method: string, { trip, ...args }: Args) {
    const done = await client.post<{ proofs?: Proof[]; approved?: boolean }>(TRIP + method, { trip, ...args })
    const detail = await tripNow(trip)
    const notes = (done.proofs ?? []).filter((p) => p.waiting).map((p) => `${p.pod}: ${p.waiting}`)
    if (done.approved === false) notes.push('The change waits for approval in ERPNext.')
    return notes.length ? { ...detail, notes } : detail
  }

  /** Sends the orders in small blocks. What was saved before a failure is reported as saved. */
  async function importOrders({ upload, filename, orders }: Args) {
    const list = orders as { reference_number: string }[]
    const done = { created: [] as string[], failed: [] as { name: string; message: string }[], waiting: [] as string[] }
    for (let i = 0; i < list.length; i += ORDERS_PER_REQUEST) {
      try {
        const r = await client.post<typeof done>(`${IMPORT}commit_orders`, { upload, filename, orders: list.slice(i, i + ORDERS_PER_REQUEST) })
        done.created.push(...r.created)
        done.failed.push(...r.failed)
        done.waiting.push(...(r.waiting ?? []))
      } catch (e) {
        if (!done.created.length) throw e
        const message = `Not confirmed by ERPNext. Upload the file again to finish. ${e instanceof Error ? e.message : ''}`.trim()
        done.failed.push(...list.slice(i).map((o) => ({ name: o.reference_number, message })))
        break
      }
    }
    if (done.created.length) await load(true)
    return done
  }

  /** Picked warehouse orders, in small blocks like the import. Orders of a block that failed are reported, those before it are saved. */
  async function addFromWms({ orders }: Args) {
    const list = orders as string[]
    const done: WmsSent[] = []
    for (let i = 0; i < list.length; i += ORDERS_PER_REQUEST) {
      try {
        done.push(...(await client.post<WmsSent[]>(`${WMS}add`, { orders: list.slice(i, i + ORDERS_PER_REQUEST) })))
      } catch (e) {
        if (!done.length) throw e
        const message = `Not confirmed by ERPNext. Refresh the list to see whether it was added. ${e instanceof Error ? e.message : ''}`.trim()
        done.push(...list.slice(i).map((order): WmsSent => ({ order, state: 'Failed', message })))
        break
      }
    }
    await load(true)
    return done
  }

  /** The files uploaded so far. Accounts without access to them see none. */
  async function uploads(limit: number): Promise<ImportBatch[]> {
    const rows = await client.get<(FrappeDoc & { file_name: string; received_at: string; order_count: number; line_count: number })[]>(`${IMPORT}recent`, { limit }).catch((e: unknown) => {
      if (e instanceof ApiError && e.kind === 'permission') return []
      throw e
    })
    return rows.map(({ file_name, ...r }) => ({ ...r, received_at: r.received_at.slice(0, 19), source_ref: file_name || r.name, source: 'Excel', status: 'Accepted' }))
  }

  const writes: Record<string, (args: Args, signal?: AbortSignal) => Promise<unknown>> = {
    'orders.wms_ready': (_args, signal) => client.get<WmsReadyList>(`${WMS}ready`, {}, signal),
    'orders.wms_add': addFromWms,
    'imports.existing_references': ({ references }) => client.post<string[]>(`${IMPORT}existing_references`, { references }),
    'imports.commit_orders': importOrders,
    'planning.create': ({ plan }) => createPlan(plan as Plan),
    'planning.generate': async ({ plan, modified }, signal) => {
      await openPlan(plan, modified)
      return solve(String(plan), signal)
    },
    'planning.save': async ({ plan: name, modified, layout }) => {
      return savePlan(await openPlan(name, modified), layout as LayoutDoc)
    },
    'planning.finalize': async ({ plan, modified }) => {
      await openPlan(plan, modified)
      await client.post(`${ROUTING}accept_plan`, { name: String(plan), modified })
      return boardOf(await load(true), plan)
    },
    'planning.override': async ({ plan, modified, vehicle, reason }) => {
      await openPlan(plan, modified)
      return withReason('allow_overload', plan, modified, { vehicle, reason })
    },
    'planning.reopen': ({ plan, modified, reason }) => withReason('reopen_plan', plan, modified, { reason }),
    'planning.cancel': ({ plan, modified, reason }) => withReason('cancel_plan', plan, modified, { reason }),
    'trips.start_loading': (args) => step('start_loading', args),
    'trips.stop_loading': (args) => step('stop_loading', args),
    'trips.check': (args) => client.post(`${TRIP}check`, { trip: args.trip, keys: args.keys, on: args.on ? 1 : 0 }),
    'trips.dispatch': (args) => step('dispatch', args),
    'trips.record_stop': (args) => step('record_stop', args),
    'trips.close': (args) => step('close', args),
    'trips.cancel': (args) => step('cancel', args),
    'trips.change': ({ trip, ...args }) => client.post('quantbit_3pl.ils_tms.trip_changes.request_change', { trip, ...args }),
    'trips.track': ({ trip }) => client.post('quantbit_3pl.ils_tms.tracking.track', { trip }),
  }

  // ---- Records ----------------------------------------------------------------
  /** Fields the app may change, with the field and the value ERPNext keeps. */
  const editable: Partial<Record<DocTypeName, { doctype: string; fields: Record<string, (v: unknown, name: string) => object> }>> = {
    [DOCTYPE.item]: {
      doctype: 'Item',
      fields: {
        description: (v) => ({ item_name: v }),
        length_cm: (v, n) => ({ custom_wms_length: size(v, n) }),
        width_cm: (v, n) => ({ custom_wms_width: size(v, n) }),
        height_cm: (v, n) => ({ custom_wms_height: size(v, n) }),
        weight_kg: (v, n) => ({ weight_per_unit: v == null ? 0 : Number(v) / kgPer(store.table('Item').get(n)?.weight_uom), weight_uom: store.table('Item').get(n)?.weight_uom || 'Kg' }),
      },
    },
    [DOCTYPE.template]: { doctype: 'Route Plan Type', fields: { ...RULE_TO_ERP, customer: (v) => ({ customer: v }), warehouse: (v) => ({ warehouse: v }) } },
    [DOCTYPE.outlet]: {
      doctype: 'Logistics Location',
      fields: {
        outlet_name: (v) => ({ location_name: v }), region: (v) => ({ city: v }), latitude: (v) => ({ latitude: v ?? 0 }), longitude: (v) => ({ longitude: v ?? 0 }),
        window_start: (v) => ({ tms_access_time_from: v ? `${v as string}:00` : null }), window_end: (v) => ({ tms_access_time_to: v ? `${v as string}:00` : null }),
      },
    },
    [DOCTYPE.vehicle]: {
      doctype: 'Vehicle',
      fields: { payload_t: (v) => ({ tms_maximum_weight: Number(v) * 1000 }), cbm: (v) => ({ tms_maximum_volume: v }), default_driver: (v) => ({ tms_default_driver: v || null }), telematics_id: (v) => ({ tms_telematics_vehicle_id: v ?? '' }) },
    },
    [DOCTYPE.driver]: {
      doctype: 'Driver',
      fields: {
        driver_name: (v) => ({ full_name: v }), phone: (v) => ({ cell_number: v ?? '' }), licence_no: (v) => ({ license_number: v ?? '' }), licence_expiry: (v) => ({ expiry_date: v || null }),
        shift_start: (v) => ({ tms_shift_start_time: `${v as string}:00` }), shift_end: (v) => ({ tms_shift_end_time: `${v as string}:00` }),
      },
    },
  }
  const size = (v: unknown, item: string) => (v == null ? 0 : round(Number(v) / cmPer(store.table('Item').get(item)?.custom_wms_dimension_uom), 4))
  const blank = (v: unknown) => v === undefined || v === null || v === ''
  const same = (a: unknown, b: unknown) => (blank(a) && blank(b)) || JSON.stringify(a) === JSON.stringify(b)

  async function update(doctype: DocTypeName, name: string, patch: object, modified: string | undefined): Promise<FrappeDoc> {
    const target = editable[doctype]
    if (!target) throw refuse(`Changing a ${doctype}`)
    const old = find(collection(await load(), doctype), name, doctype) as unknown as Record<string, unknown>
    if (doctype === DOCTYPE.template && !store.table('Route Plan Type').has(name)) throw new ApiError('validation', `${name} has no plan type in ERPNext yet. Add a new template for this customer.`)
    // Forms send every field. Only real changes go to the server.
    const changed = Object.entries(patch).filter(([k, v]) => !same(v, old[k]) && !(doctype === DOCTYPE.vehicle && k === 'cbm' && !v))
    const fixed = changed.filter(([k]) => !target.fields[k])
    if (fixed.length) throw new ApiError('validation', 'These fields can only be changed in ERPNext. Nothing was saved.', Object.fromEntries(fixed.map(([k]) => [k, 'Change this in ERPNext.'])))
    if (changed.length) {
      const doc = Object.assign({}, ...changed.map(([k, v]) => target.fields[k]!(v, name))) as Record<string, unknown>
      // A stored volume would hide the new size, so it follows the size.
      if (doctype === DOCTYPE.item && changed.some(([k]) => /_cm$/.test(k))) {
        const next = { ...old, ...patch } as Partial<Item>
        doc.custom_wms_unit_volume = next.length_cm && next.width_cm && next.height_cm ? round((next.length_cm * next.width_cm * next.height_cm) / 1e6, 6) : 0
      }
      await client.update(target.doctype, name, doc, modified)
    }
    return find(collection(await load(!!changed.length), doctype), name, doctype) as Item | Outlet | Vehicle | Driver
  }

  /** A new template becomes a plan type. Everything else is created in ERPNext. */
  async function insert(doctype: DocTypeName, doc: object): Promise<FrappeDoc> {
    if (doctype !== DOCTYPE.template) throw refuse(doctype === DOCTYPE.savedView ? 'Saving a view' : `Creating a new ${doctype}`)
    const p = doc as PlanningTemplate
    if (p.order_type === 'Pickup') throw new ApiError('validation', 'Pickup plans are not supported in ERPNext yet.', { order_type: 'Choose Delivery.' })
    const { name } = await client.insert<{ name: string }>('Route Plan Type', { plan_type_name: p.template_name, customer: p.customer, warehouse: p.warehouse, return_to_start: 1, ...rulesToErp(p) })
    return find((await load(true)).templates, name, doctype)
  }

  return {
    async list(doctype, params) {
      if (doctype === DOCTYPE.importBatch) {
        const rows = await uploads(params?.page_length ?? 50)
        return { rows, total: rows.length }
      }
      const page = query(collection(await load(), doctype), doctype, params)
      if (doctype !== DOCTYPE.order) return page
      return { ...page, rows: page.rows.map((r) => {
        const { items, ...head } = r as DistributionOrder
        return { ...head, line_count: items.length }
      }) }
    },
    get: async (doctype, name) => find(collection(await load(), doctype), name, doctype),
    insert,
    update,
    async call(method, args, opts) {
      if (method === 'workspace.session') return session()
      if (method === 'planning.wizard_draft') return null
      if (method === 'planning.save_wizard_draft' && !(args as Args).state) return null
      const write = writes[method]
      if (write) return write(args as Args, opts?.signal)
      const own = method === 'planning.board' || method === 'reports.day' || method === 'workspace.attention'
      if (!own && !READS.has(method)) throw refuse('This action')
      const db = await load()
      if (method.startsWith('planning.') && store.denied.has('Route Plan Run')) throw new ApiError('permission', 'Your account may not see route plans. Ask for the role Route Planner in ERPNext.')
      if (method === 'workspace.attention') {
        const now = await clock()
        return attention(db, now.slice(0, 10), now)
      }
      if (method === 'reports.day') {
        const date = String((args as Args).date)
        const first = db.trips.find((x) => x.movement_date === date && x.status !== 'Cancelled')
        const from = db.warehouses.find((w) => w.name === String(store.table('Transport Trip').get(first?.name ?? '')?.origin ?? '') && w.latitude)
        const seen = from ? { ...db, warehouses: [from] } : db
        return dayDoc(seen, date, await clock(), async (trips) => new Map(trips.filter((x) => x.status === 'Dispatched').flatMap((x) => (db.positions.has(x.vehicle) ? [[x.name, db.positions.get(x.vehicle)!] as const] : []))))
      }
      if (method === 'planning.board') return boardOf(db, (args as Args).plan)
      if (method === 'planning.fleet') return { ...(handlers[method]!(db, args as Args) as object), busy: { vehicles: {}, drivers: {} } }
      // Most trips are made by hand in ERPNext and belong to no plan.
      const seen = method.startsWith('trips.') ? { ...db, plans: [...db.plans, NO_PLAN] } : db
      return structuredClone(await handlers[method]!(seen, args as Args, opts?.signal))
    },
  }
}
