import { round } from '@/domain/cbm'
import { BLOCKER_TEXT } from '@/domain/fleet'
import { ApiError, ConflictError } from './errors'
import { createLiveClient, type LiveClient } from './live/client'
import { buildDb, cmPer, kgPer, RULES, type LiveDb } from './live/map'
import { LiveStore } from './live/store'
import { collection, query } from './mock/db'
import { attention, find, handlers } from './mock/handlers'
import { dayDoc } from './mock/report-handlers'
import { DOCTYPE, type DocTypeName, type Transport } from './transport'
import type { DistributionOrder, Driver, FrappeDoc, Item, LayoutDoc, Outlet, Plan, PlanBoardDoc, Session, Vehicle } from './types'

/** Methods that only read. Their rules are the same as in the demo, on other records. */
const READS = new Set(['orders.tab_counts', 'orders.detail', 'planning.list', 'planning.fleet', 'planning.jobs', 'trips.list', 'trips.detail', 'reports.trips', 'imports.existing_references'])
const NO_PLAN: Plan = { ...RULES, name: '', plan_name: 'Not from a route plan', customer: '', warehouse: '', movement_date: '', status: 'Finalized', vehicles: [], drivers: [], orders: [], unassigned: [], trips: [] }
const POLL_MS = 3_000
const SOLVE_LIMIT_MS = 10 * 60_000

type Args = Record<string, unknown>
const refuse = (what: string) => new ApiError('validation', `${what} is not connected to ERPNext yet. Nothing was changed. Make this change in ERPNext.`)

/** Works on the DocTypes of quantbit_3pl and quantbit_routing_optimization as they are. See docs/live-connection.md. */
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
  const boardOf = (db: LiveDb, name: unknown) => {
    const plan = find(db.plans, String(name), 'Plan')
    const board = structuredClone(handlers['planning.board']!({ ...db, plans: [plan] }, { plan: plan.name })) as PlanBoardDoc
    for (const [v, why] of Object.entries(board.blocked)) if (why === BLOCKER_TEXT.audit_missing) delete board.blocked[v]
    return board
  }

  /** The plan as it is now, refused when it is no longer the one the user was looking at. */
  async function openPlan(name: unknown, modified: unknown) {
    const db = await load(true)
    const plan = find(db.plans, String(name), 'Plan')
    if (plan.modified !== modified) throw new ConflictError('Someone else changed this plan after you opened it.', plan as unknown as Record<string, unknown>)
    if (plan.status !== 'Draft') throw new ApiError('validation', `Plan ${plan.plan_name} is ${plan.status} and is locked.`)
    return { db, plan }
  }

  async function createPlan(input: Plan): Promise<{ name: string }> {
    const db = await load(true)
    const orders = input.orders.map((id) => find(db.orders, id, 'Order'))
    const gone = orders.find((o) => o.status !== 'Pending' || (o.plan && db.plans.find((p) => p.name === o.plan)?.status === 'Draft'))
    if (gone) throw new ApiError('validation', `Order ${gone.name} was changed or planned in the meantime. Choose the jobs again.`)
    const company = String(store.table('Transport Job').get(orders[0]?.name ?? '')?.company ?? '')
    const plan_start = `${input.movement_date} ${input.driver_shift_start.slice(0, 5)}:00`
    const home = db.warehouses.find((w) => w.name === input.warehouse)
    // ERPNext works out each row itself: places, windows, the load that is still open and whether it may share a truck.
    const jobs = await Promise.all(orders.map((o) => client.get<object>('quantbit_routing_optimization.api.job_details', { job: o.name, plan_start, company })))
    const vehicles = input.vehicles.map((id, i) => {
      const v = find(db.vehicles, id, 'Vehicle')
      return {
        vehicle: id, driver: input.drivers[i] || null, vehicle_type: v.vehicle_type, capacity_weight: round(v.payload_t * 1000, 3), capacity_volume: v.cbm, cost_per_km: Number(store.table('Transport Vehicle Type').get(v.vehicle_type)?.standard_cost_per_km ?? 0),
        start_location: home?.name, start_lat: home?.latitude, start_lng: home?.longitude,
      }
    })
    const doc = await client.insert<{ name: string }>('Route Plan Run', { plan_date: input.movement_date, company, adapter: 'TMS', plan_start, depot_location: home?.name, jobs, vehicles })
    await load(true)
    return { name: doc.name }
  }

  async function solve(name: string, signal?: AbortSignal) {
    const { queued } = await client.post<{ queued: number }>('quantbit_routing_optimization.api.solve_plan', { name }, signal)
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

  /** ERPNext decides the stop order. What a planner can decide is the truck of a job, and then the plan is solved again. */
  async function savePlan(plan: Plan, db: LiveDb, layout: LayoutDoc) {
    const truckOf = (trips: { vehicle: string; stops: { orders: string[] }[] }[]) => new Map(trips.flatMap((x) => x.stops.flatMap((s) => s.orders.map((o) => [o, x.vehicle] as const))))
    const before = truckOf(db.trips.filter((x) => plan.trips.includes(x.name)))
    const after = truckOf(layout.trips)
    const moved = [...after].filter(([job, truck]) => before.get(job) !== truck)
    if ([...before.keys()].some((job) => !after.has(job))) throw refuse('Taking a job off a trip')
    if (!moved.length) throw refuse('Changing the order of stops')
    if (moved.length > 1) throw refuse('Moving several jobs at once')
    const [job, vehicle] = moved[0]!
    await client.post('quantbit_routing_optimization.api.move_job', { name: plan.name, job, vehicle })
    return boardOf(await load(true), plan.name)
  }

  const writes: Record<string, (args: Args, signal?: AbortSignal) => Promise<unknown>> = {
    'planning.create': ({ plan }) => createPlan(plan as Plan),
    'planning.generate': async ({ plan, modified }, signal) => {
      await openPlan(plan, modified)
      return solve(String(plan), signal)
    },
    'planning.save': async ({ plan: name, modified, layout }) => {
      const { db, plan } = await openPlan(name, modified)
      return savePlan(plan, db, layout as LayoutDoc)
    },
    'planning.finalize': async ({ plan, modified }) => {
      await openPlan(plan, modified)
      await client.post('quantbit_routing_optimization.api.accept_plan', { name: String(plan) })
      return boardOf(await load(true), plan)
    },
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

  return {
    async list(doctype, params) {
      const page = query(collection(await load(), doctype), doctype, params)
      if (doctype !== DOCTYPE.order) return page
      return { ...page, rows: page.rows.map((r) => {
        const { items, ...head } = r as DistributionOrder
        return { ...head, line_count: items.length }
      }) }
    },
    get: async (doctype, name) => find(collection(await load(), doctype), name, doctype),
    insert: (doctype) => Promise.reject(refuse(doctype === DOCTYPE.savedView ? 'Saving a view' : `Creating a new ${doctype}`)),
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
