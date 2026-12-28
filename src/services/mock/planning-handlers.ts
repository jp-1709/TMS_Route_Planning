import { carryBlock, evaluateRoute, lostJobs, tripJobs, type Layout, type Truck } from '@/domain/planning'
import { canTransition, isOrderEditable, type OrderStatus, type PlanStatus, type TripStatus } from '@/domain/status'
import { isOverCapacity } from '@/domain/utilization'
import { round } from '@/domain/cbm'
import { isIsoDate } from '@/lib/time'
import { ApiError } from '../errors'
import { toPlanOrder } from '../plan-mapping'
import { PLAN_RULES, type LayoutDoc, type Plan, type PlanBoardDoc, type PlanRuleFields, type PlanSummaryDoc, type Role, type Trip } from '../types'
import { DEMO_USER, now, stamp, type MockDb } from './db'
import { runEngine } from './engine'
import { assertLatest, find, log, releaseFromPlan } from './handlers'
import { blockOf, busyOn, layoutOf, planContext, tripsOf, truckFor } from './plan-context'
import { DEMO_TODAY } from './seed'
import { tripFigures } from './tripEstimate'

const ROLES: Role[] = ['Planner', 'Admin']
const canOverride = (db: MockDb) => ROLES.some((r) => db.settings.capacity_override_roles.includes(r))
const planOf = (db: MockDb, name: unknown) => find(db.plans, name as string, 'Plan')

function draftOf(db: MockDb, name: unknown, modified?: unknown): Plan {
  const plan = planOf(db, name)
  if (modified !== undefined) assertLatest(plan, modified as string)
  if (plan.status !== 'Draft') throw new ApiError('validation', `Plan ${plan.plan_name} is ${plan.status} and is locked.`)
  return plan
}
const reasonOf = (reason: unknown) => {
  const text = String(reason ?? '').trim()
  if (!text) throw new ApiError('validation', 'A reason is required.', { reason: 'Enter a reason.' })
  return text
}

function board(db: MockDb, plan: Plan): PlanBoardDoc {
  const names = new Set(plan.orders)
  const orders = db.orders.filter((o) => names.has(o.name)).map(toPlanOrder)
  const outlets = new Set(orders.map((o) => o.outlet))
  const blocked: Record<string, string> = {}
  for (const v of plan.vehicles) {
    const b = truckFor(db, plan, v).blocked
    if (b) blocked[v] = b
  }
  return {
    plan, trips: tripsOf(db, plan), orders, blocked,
    outlets: db.outlets.filter((o) => outlets.has(o.name)),
    vehicles: db.vehicles.filter((v) => plan.vehicles.includes(v.name)),
    drivers: db.drivers.filter((d) => plan.drivers.includes(d.name)),
    warehouse: db.warehouses.find((w) => w.name === plan.warehouse)!,
    activity: [...(db.activity.get(plan.name) ?? [])].reverse(),
    can_override: canOverride(db),
  }
}

/** Stores a layout: checks it, keeps trip numbers, and recalculates every trip. */
function store(db: MockDb, plan: Plan, layout: Layout) {
  const { missing, unexpected } = lostJobs(plan.orders, layout)
  if (missing.length || unexpected.length) throw new ApiError('validation', 'Some jobs are missing from the plan or appear twice. Nothing was saved.')
  const ctx = planContext(db, plan)
  const trucks = new Map<string, Truck>()
  for (const trip of layout.trips) {
    if (!plan.vehicles.includes(trip.vehicle) || trucks.has(trip.vehicle)) throw new ApiError('validation', `Vehicle ${trip.vehicle} is not on this plan or has two trips.`)
    const truck = truckFor(db, plan, trip.vehicle)
    trucks.set(trip.vehicle, truck)
    for (const s of trip.stops) if (s.jobs.some((j) => ctx.jobs.get(j)!.outlet !== s.outlet)) throw new ApiError('validation', 'A job is on the stop of another outlet.')
  }
  const before = tripsOf(db, plan)
  // A job may stay where it is when a rule was broken later, but it cannot be moved into a breach.
  for (const trip of layout.trips) {
    const already = new Set(before.find((x) => x.vehicle === trip.vehicle)?.stops.flatMap((s) => s.orders))
    for (const id of tripJobs(trip)) {
      const job = ctx.jobs.get(id)!
      const block = already.has(id) ? null : carryBlock(trucks.get(trip.vehicle)!, job, ctx.places.get(job.outlet))
      if (block) throw new ApiError('validation', block.text.replace(/\{(\d)\}/g, (_, i: string) => String(block.params[Number(i)])))
    }
  }
  const at = stamp()
  const taken = new Set(before.map((x) => x.name))
  let next = db.trips.reduce((n, x) => Math.max(n, Number(x.name.slice(1))), 0)
  const trips = layout.trips.filter((x) => x.stops.length).map((x): Trip => {
    const old = before.find((b) => b.vehicle === x.vehicle)
    // An undone removal gets its number back.
    const reuse = x.name && !taken.has(x.name) && !db.trips.some((d) => d.name === x.name) ? x.name : undefined
    const same = old && [...tripJobs(x)].sort().join() === old.stops.flatMap((s) => s.orders).sort().join()
    return {
      name: old?.name ?? reuse ?? `T${String(++next).padStart(6, '0')}`,
      owner: old?.owner ?? DEMO_USER, creation: old?.creation ?? at, modified: at, docstatus: 0,
      plan: plan.name, vehicle: x.vehicle, driver: trucks.get(x.vehicle)!.driver, status: 'Draft', movement_date: plan.movement_date,
      ...tripFigures(ctx, trucks.get(x.vehicle)!, x.stops, plan.movement_date),
      // An override was given for one load. It ends when the load changes.
      ...(same && old.override_reason && { override_reason: old.override_reason, override_by: old.override_by }),
    }
  })
  db.trips = [...db.trips.filter((x) => x.plan !== plan.name || x.status === 'Cancelled'), ...trips]
  const tripOf = new Map(trips.flatMap((x) => x.stops.flatMap((s) => s.orders.map((o) => [o, x.name] as const))))
  for (const o of db.orders) if (o.plan === plan.name) o.trip = tripOf.get(o.name) ?? null
  Object.assign(plan, { trips: trips.map((x) => x.name), unassigned: layout.unassigned.map((u) => ({ order: u.job, code: u.code, detail: u.detail })), modified: at, estimated_start: trips.map((x) => x.planned_start).sort()[0] })
}

const fromDoc = (l: LayoutDoc): Layout => ({
  trips: l.trips.map((x) => ({ vehicle: x.vehicle, name: x.name, stops: x.stops.map((s) => ({ outlet: s.outlet, jobs: s.orders, ...(s.locked && { locked: true }) })) })),
  unassigned: l.unassigned.map((u) => ({ job: u.order, code: u.code, detail: u.detail })),
})

const TRIP: Partial<Record<PlanStatus, TripStatus>> = { Draft: 'Draft', Finalized: 'Planned', Cancelled: 'Cancelled' }
const ORDER: Partial<Record<PlanStatus, OrderStatus>> = { Draft: 'Pending', Finalized: 'Scheduled', Cancelled: 'Pending' }
/** Moves a plan and everything on its trips to the next status together. */
function advance(db: MockDb, plan: Plan, to: PlanStatus) {
  if (!canTransition('plan', plan.status, to)) throw new ApiError('validation', `Plan ${plan.plan_name} is ${plan.status}. It cannot become ${to}.`)
  const at = stamp()
  for (const trip of tripsOf(db, plan)) {
    if (to === 'Draft' && trip.status === 'Loading') throw new ApiError('validation', `Trip ${trip.name} is being loaded. Stop the loading first.`)
    if (!canTransition('trip', trip.status, TRIP[to]!)) throw new ApiError('validation', `Trip ${trip.name} is ${trip.status} already.`)
    Object.assign(trip, { status: TRIP[to]!, modified: at })
    for (const o of db.orders) if (o.trip === trip.name) Object.assign(o, { status: ORDER[to]!, modified: at })
  }
  Object.assign(plan, { status: to, modified: at })
  for (const id of plan.vehicles) {
    const v = db.vehicles.find((x) => x.name === id)!
    if (v.status !== 'Idle' && v.status !== 'Planned') continue
    v.status = db.trips.some((x) => x.vehicle === id && x.status === 'Planned') ? 'Planned' : 'Idle'
  }
}

const drafts = new WeakMap<MockDb, { state: string; saved_at: string }>()

type Args = Record<string, unknown>
export const planningHandlers: Record<string, (db: MockDb, args: Args, signal?: AbortSignal) => unknown> = {
  'planning.list': (db, { search, status, order_by, start = 0, page_length = 50 }) => {
    const needle = String(search ?? '').toLowerCase()
    const states = (status as PlanStatus[] | undefined) ?? []
    const rows = db.plans
      .filter((p) => (!states.length || states.includes(p.status)) && (!needle || p.plan_name.toLowerCase().includes(needle)))
      .map((p): PlanSummaryDoc => {
        const trips = tripsOf(db, p)
        const mean = (k: 'volume_utilization' | 'weight_utilization') => (trips.length ? round(trips.reduce((n, x) => n + x[k], 0) / trips.length, 4) : 0)
        return {
          name: p.name, plan_name: p.plan_name, movement_date: p.movement_date, status: p.status, trips: trips.length, selected: p.orders.length, assigned: p.orders.length - p.unassigned.length,
          volume_utilization: mean('volume_utilization'), weight_utilization: mean('weight_utilization'), distance_km: round(trips.reduce((n, x) => n + x.planned_distance_km, 0), 1), created_by: p.owner ?? '',
        }
      })
    const [key, dir] = String(order_by ?? 'movement_date desc').split(' ') as [keyof PlanSummaryDoc, string | undefined]
    rows.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : a.name < b.name ? -1 : 1) * (dir === 'desc' ? -1 : 1))
    return { rows: rows.slice(start as number, (start as number) + (page_length as number)), total: rows.length }
  },

  'planning.fleet': (db, { date, customer }) => {
    const previous = db.plans.filter((p) => p.customer === customer && p.movement_date < String(date) && p.status !== 'Cancelled').sort((a, b) => (a.movement_date < b.movement_date ? 1 : -1))[0]
    return { busy: busyOn(db, String(date)), previous: previous ? tripsOf(db, previous).map((x) => x.vehicle) : [], previous_date: previous?.movement_date ?? null }
  },

  'planning.jobs': (db, { date, customer }) => {
    const plans = new Map(db.plans.map((p) => [p.name, p]))
    return db.orders
      .filter((o) => o.status === 'Pending' && o.shipment_date === date && o.customer === customer && (!o.plan || plans.get(o.plan)!.status !== 'Draft'))
      .map((o) => ({ ...toPlanOrder(o), left_over: o.plan ? plans.get(o.plan)!.plan_name : undefined }))
  },

  'planning.wizard_draft': (db) => drafts.get(db) ?? null,
  'planning.save_wizard_draft': (db, { state }) => {
    if (state) drafts.set(db, { state: state as string, saved_at: now() })
    else drafts.delete(db)
    return null
  },

  'planning.create': (db, { plan: input }) => {
    const p = input as Pick<Plan, 'plan_name' | 'customer' | 'warehouse' | 'movement_date' | 'template' | 'vehicles' | 'drivers' | 'orders'> & PlanRuleFields
    const fields: Record<string, string> = {}
    const name = p.plan_name.trim()
    if (!name) fields.plan_name = 'Enter a plan name.'
    else if (db.plans.some((x) => x.plan_name === name && x.status !== 'Cancelled')) fields.plan_name = 'Another plan has this name.'
    if (!isIsoDate(p.movement_date) || p.movement_date < DEMO_TODAY) fields.movement_date = 'Choose today or a later date.'
    if (!p.vehicles.length) fields.vehicles = 'Choose at least one vehicle.'
    p.vehicles.forEach((v, i) => {
      const block = blockOf(db, v, p.drivers[i] ?? '', p.movement_date, p.customer) ?? (p.drivers.indexOf(p.drivers[i]!) !== i ? 'Driver is chosen for two vehicles' : undefined)
      if (block) fields.vehicles ??= `${v}: ${block}`
    })
    const orders = p.orders.map((id) => find(db.orders, id, 'Order'))
    if (!orders.length) fields.orders = 'Choose at least one job.'
    const gone = orders.find((o) => !isOrderEditable(o.status) || o.customer !== p.customer || o.shipment_date !== p.movement_date || (o.plan && planOf(db, o.plan).status === 'Draft'))
    if (gone) fields.orders = `Order ${gone.name} was changed or planned in the meantime. Choose the jobs again.`
    if (Object.keys(fields).length) throw new ApiError('validation', Object.values(fields)[0]!, fields)
    const at = stamp()
    const plan: Plan = {
      name: `P${String(db.plans.reduce((n, x) => Math.max(n, Number(x.name.slice(1))), 0) + 1).padStart(5, '0')}`, owner: DEMO_USER, creation: at, modified: at, docstatus: 0,
      plan_name: name, customer: p.customer, warehouse: p.warehouse, movement_date: p.movement_date, status: 'Draft', template: p.template,
      ...(Object.fromEntries(PLAN_RULES.map((k) => [k, p[k]])) as unknown as PlanRuleFields),
      vehicles: p.vehicles, drivers: p.drivers, orders: p.orders, trips: [],
      unassigned: p.orders.map((order) => ({ order, code: 'not_routed', detail: 'The plan has not been generated yet' })),
    }
    for (const o of orders) {
      releaseFromPlan(db, o)
      o.plan = plan.name
      log(db, o.name, 'Added to plan {0}', plan.plan_name)
    }
    db.plans.push(plan)
    log(db, plan.name, 'Plan created with {0} jobs', orders.length)
    drafts.delete(db)
    return { name: plan.name }
  },

  /** The real optimizer replaces what happens in here. The reply stays the same. */
  'planning.generate': async (db, { plan: name, modified }, signal) => {
    const plan = draftOf(db, name, modified)
    const start = plan.modified
    const layout = await runEngine(planContext(db, plan), plan.vehicles.map((v) => truckFor(db, plan, v)), signal)
    assertLatest(plan, start)
    store(db, plan, layout)
    log(db, plan.name, 'Plan generated: {0} trips, {1} jobs unassigned', plan.trips.length, plan.unassigned.length)
    return board(db, plan)
  },

  'planning.board': (db, { plan }) => board(db, planOf(db, plan)),

  'planning.save': (db, { plan: name, modified, layout }) => {
    const plan = draftOf(db, name, modified)
    store(db, plan, fromDoc(layout as LayoutDoc))
    return board(db, plan)
  },

  'planning.override': (db, { plan: name, modified, vehicle, reason }) => {
    const plan = draftOf(db, name, modified)
    if (!canOverride(db)) throw new ApiError('permission', `Only these roles may override capacity: ${db.settings.capacity_override_roles.join(', ')}.`)
    const trip = tripsOf(db, plan).find((x) => x.vehicle === vehicle)
    if (!trip || !isOverCapacity(trip.volume_utilization, trip.weight_utilization)) throw new ApiError('validation', 'This trip is not over capacity.')
    const text = reasonOf(reason)
    Object.assign(trip, { override_reason: text, override_by: DEMO_USER })
    plan.modified = stamp()
    log(db, plan.name, 'Capacity override on {0} at {1}% volume and {2}% weight: {3}', trip.name, round(trip.volume_utilization * 100, 1), round(trip.weight_utilization * 100, 1), text)
    return board(db, plan)
  },

  'planning.finalize': (db, { plan: name, modified }) => {
    const plan = draftOf(db, name, modified)
    const layout = layoutOf(db, plan)
    if (!layout.trips.length) throw new ApiError('validation', 'The plan has no trips yet.')
    const { missing, unexpected } = lostJobs(plan.orders, layout)
    if (missing.length || unexpected.length) throw new ApiError('validation', 'Assigned and unassigned jobs do not add up to the selected jobs.')
    const ctx = planContext(db, plan)
    for (const trip of layout.trips) {
      const { issues } = evaluateRoute(ctx, truckFor(db, plan, trip.vehicle), trip.stops)
      if (issues.some((i) => i.level === 'block')) throw new ApiError('validation', `Trip ${trip.name} breaks a permit, cargo or vehicle rule.`)
      if (!trip.override && issues.some((i) => i.level === 'over')) throw new ApiError('validation', `Trip ${trip.name} is over capacity and has no override.`)
    }
    advance(db, plan, 'Finalized')
    log(db, plan.name, 'Finalized: {0} trips, {1} jobs unassigned', plan.trips.length, plan.unassigned.length)
    for (const o of db.orders) if (o.plan === plan.name && o.trip) log(db, o.name, 'Plan finalized, order scheduled on trip {0}', o.trip)
    return board(db, plan)
  },

  'planning.reopen': (db, { plan: name, modified, reason }) => {
    const plan = planOf(db, name)
    assertLatest(plan, modified as string)
    const text = reasonOf(reason)
    advance(db, plan, 'Draft')
    log(db, plan.name, 'Reopened: {0}', text)
    for (const o of db.orders) if (o.plan === plan.name && o.trip) log(db, o.name, 'Plan {0} reopened: {1}', plan.plan_name, text)
    return board(db, plan)
  },

  /** The orders become free again. The plan itself stays for reference, without jobs. */
  'planning.cancel': (db, { plan: name, modified, reason }) => {
    const plan = planOf(db, name)
    assertLatest(plan, modified as string)
    const text = reasonOf(reason)
    advance(db, plan, 'Cancelled')
    for (const o of db.orders) {
      if (o.plan !== plan.name) continue
      Object.assign(o, { plan: null, trip: null })
      log(db, o.name, 'Released because plan {0} was cancelled', plan.plan_name)
    }
    db.trips = db.trips.filter((x) => x.plan !== plan.name)
    Object.assign(plan, { cancel_reason: text, trips: [], orders: [], unassigned: [] })
    log(db, plan.name, 'Cancelled: {0}', text)
    return board(db, plan)
  },
}
