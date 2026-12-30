import { closeErrors, dispatchErrors, isLate, loadList, outcomeOf, overrun, stopErrors } from '@/domain/trip'
import { canTransition, type OrderStatus, type TripStatus } from '@/domain/status'
import { ApiError } from '../errors'
import type { Trip, TripDetailDoc, TripStop, TripSummaryDoc } from '../types'
import { now, stamp, type MockDb } from './db'
import { assertLatest, find, log } from './handlers'
import { tripsOf } from './plan-context'

type Args = Record<string, unknown>

const ordersOf = (db: MockDb, trip: Trip) => {
  const byName = new Map(db.orders.map((o) => [o.name, o]))
  return trip.stops.map((s) => s.orders.map((id) => byName.get(id)!))
}
function sources(db: MockDb, trip: Trip) {
  const lists = ordersOf(db, trip)
  return trip.stops.map((s, i) => ({ outlet: s.outlet, name: s.outlet_name, lines: lists[i]!.flatMap((o) => o.items.map((l) => ({ code: l.item_code, description: l.description ?? '', cargo: l.cargo_type, qty: l.qty }))) }))
}
const loadKeys = (db: MockDb, trip: Trip) => loadList(sources(db, trip)).flatMap((s) => s.keys)

/** Any earlier trip of the vehicle that was closed. */
const lastReading = (db: MockDb, trip: Trip) => db.trips.reduce<number | null>((n, x) => (x.vehicle === trip.vehicle && x.end_odometer != null && x.name !== trip.name && x.end_odometer > (n ?? -1) ? x.end_odometer : n), null)

function detail(db: MockDb, trip: Trip): TripDetailDoc {
  const plan = find(db.plans, trip.plan, 'Plan')
  const ids = new Set(trip.stops.flatMap((s) => s.orders))
  const v = find(db.vehicles, trip.vehicle, 'Vehicle')
  const d = db.drivers.find((x) => x.name === trip.driver)
  return {
    trip, plan: { name: plan.name, plan_name: plan.plan_name, status: plan.status, warehouse: plan.warehouse }, orders: db.orders.filter((o) => ids.has(o.name)),
    vehicle: { name: v.name, vehicle_type: v.vehicle_type, cbm: v.cbm, payload_t: v.payload_t }, driver: { driver_name: d?.driver_name ?? trip.driver, employee_id: d?.employee_id ?? '', phone: d?.phone ?? '' },
    last_odometer: lastReading(db, trip), activity: [...(db.activity.get(trip.name) ?? [])].reverse(),
  }
}

function open(db: MockDb, { trip: name, modified }: Args, ...allowed: TripStatus[]): Trip {
  const trip = find(db.trips, name as string, 'Trip')
  assertLatest(trip, modified as string | undefined)
  if (!allowed.includes(trip.status)) throw new ApiError('validation', `Trip ${trip.name} is ${trip.status}. This step is not possible now.`)
  return trip
}
const refuse = (fields: Record<string, string>) => {
  const [first] = Object.values(fields)
  if (first) throw new ApiError('validation', first, fields)
}
function advance(trip: Trip, to: TripStatus) {
  if (!canTransition('trip', trip.status, to)) throw new ApiError('validation', `Trip ${trip.name} is ${trip.status}. It cannot become ${to}.`)
  trip.status = to
  trip.modified = stamp()
}
function setFleet(db: MockDb, trip: Trip, onTrip: boolean) {
  const v = db.vehicles.find((x) => x.name === trip.vehicle)
  const d = db.drivers.find((x) => x.name === trip.driver)
  const waiting = db.trips.some((x) => x.vehicle === trip.vehicle && (x.status === 'Planned' || x.status === 'Loading'))
  if (v && v.status !== 'Maintenance') v.status = onTrip ? 'On Trip' : waiting ? 'Planned' : 'Idle'
  if (d && (d.status === 'Available' || d.status === 'On Trip')) d.status = onTrip ? 'On Trip' : 'Available'
}
/** A plan is on the road with its first trip and done with its last. */
function followPlan(db: MockDb, trip: Trip) {
  const plan = find(db.plans, trip.plan, 'Plan')
  const trips = tripsOf(db, plan)
  const to = trips.length && trips.every((x) => x.status === 'Completed') ? 'Completed' : trips.some((x) => x.status === 'Dispatched' || x.status === 'Completed') ? 'Dispatched' : null
  if (!to || plan.status === to) return
  if (plan.status === 'Finalized' && to === 'Completed') plan.status = 'Dispatched'
  if (!canTransition('plan', plan.status, to)) return
  Object.assign(plan, { status: to, modified: stamp() })
  log(db, plan.name, to === 'Completed' ? 'All trips are closed' : 'First trip dispatched')
}
const RESULT: Record<NonNullable<TripStop['outcome']>, OrderStatus> = { Delivered: 'Completed', Partial: 'Partially Delivered', Failed: 'Failed' }

export const tripHandlers: Record<string, (db: MockDb, args: Args) => unknown> = {
  'trips.list': (db, { date, status, search, order_by, start = 0, page_length = 50 }) => {
    const states = (status as TripStatus[] | undefined) ?? []
    const needle = String(search ?? '').toLowerCase()
    const drivers = new Map(db.drivers.map((d) => [d.name, d.driver_name]))
    const vehicles = new Map(db.vehicles.map((v) => [v.name, v]))
    const plans = new Map(db.plans.map((p) => [p.name, p.plan_name]))
    const rows = db.trips
      // Draft trips belong to planning and are listed only when asked for.
      .filter((x) => (!date || x.movement_date === date) && (states.length ? states.includes(x.status) : x.status !== 'Draft'))
      .map((x): TripSummaryDoc => ({
        name: x.name, plan: x.plan, plan_name: plans.get(x.plan) ?? '', movement_date: x.movement_date, status: x.status, vehicle: x.vehicle, vehicle_type: vehicles.get(x.vehicle)?.vehicle_type ?? '', driver_name: drivers.get(x.driver) ?? x.driver,
        jobs: x.stops.reduce((n, s) => n + s.orders.length, 0), stops: x.stops.length, stops_done: x.stops.filter((s) => s.outcome).length, load_lines: loadKeys(db, x).length, loaded_lines: x.loaded?.length ?? 0,
        volume_utilization: x.volume_utilization, weight_utilization: x.weight_utilization, overridden: !!x.override_reason, planned_start: x.planned_start, planned_end: x.planned_end, actual_start: x.actual_start, actual_end: x.actual_end,
        late_minutes: x.actual_start && x.actual_end ? Math.max(0, overrun(x, x.actual_start, x.actual_end)) : null, delay_reason: x.delay_reason,
      }))
      .filter((x) => !needle || `${x.name} ${x.vehicle} ${x.driver_name} ${x.plan_name}`.toLowerCase().includes(needle))
    const [key, dir] = String(order_by ?? 'name asc').split(' ') as [keyof TripSummaryDoc, string | undefined]
    rows.sort((a, b) => ((a[key] ?? '') < (b[key] ?? '') ? -1 : (a[key] ?? '') > (b[key] ?? '') ? 1 : 0) * (dir === 'desc' ? -1 : 1) || (a.name < b.name ? -1 : 1))
    return { rows: rows.slice(start as number, (start as number) + (page_length as number)), total: rows.length }
  },

  // The stand-in trucks report where they are now, not where they have been.
  'trips.track': () => [],
  'trips.detail': (db, { trip }) => detail(db, find(db.trips, trip as string, 'Trip')),

  'trips.start_loading': (db, args) => {
    const trip = open(db, args, 'Planned')
    advance(trip, 'Loading')
    log(db, trip.name, 'Loading started')
    return detail(db, trip)
  },
  /** For a reopened plan: loading has to be stopped first. */
  'trips.stop_loading': (db, args) => {
    const trip = open(db, args, 'Loading')
    advance(trip, 'Planned')
    trip.loaded = []
    log(db, trip.name, 'Loading stopped, check marks cleared')
    return detail(db, trip)
  },
  /** Several people may check one truck, so this sends single marks and needs no `modified`. */
  'trips.check': (db, { trip: name, keys, on }) => {
    const trip = open(db, { trip: name }, 'Loading')
    const known = new Set(loadKeys(db, trip))
    const next = new Set(trip.loaded)
    for (const k of keys as string[]) {
      if (!known.has(k)) throw new ApiError('validation', 'The load list has changed. Reload the trip.')
      if (on) next.add(k)
      else next.delete(k)
    }
    trip.loaded = [...next]
    return { loaded: trip.loaded }
  },

  'trips.dispatch': (db, args) => {
    const trip = open(db, args, 'Loading')
    const { actual_start, start_odometer } = args as { actual_start?: string; start_odometer?: number }
    refuse(dispatchErrors({ actual_start, start_odometer }))
    const running = db.trips.find((x) => x.vehicle === trip.vehicle && x.status === 'Dispatched')
    if (running) refuse({ vehicle: `${trip.vehicle} is still on trip ${running.name}. Close that trip first.` })
    const unchecked = loadKeys(db, trip).length - (trip.loaded?.length ?? 0)
    advance(trip, 'Dispatched')
    Object.assign(trip, { actual_start, start_odometer })
    for (const o of ordersOf(db, trip).flat()) {
      Object.assign(o, { status: 'In Transit', modified: stamp() })
      log(db, o.name, 'Trip {0} dispatched with {1}', trip.name, trip.vehicle)
    }
    setFleet(db, trip, true)
    followPlan(db, trip)
    log(db, trip.name, unchecked ? 'Dispatched at {0} km with {1} load lines unchecked' : 'Dispatched at {0} km', start_odometer!, unchecked)
    return detail(db, trip)
  },

  /** May be sent again to correct a stop until the trip is closed. `short` lists only lines that were not fully delivered. */
  'trips.record_stop': (db, args) => {
    const trip = open(db, args, 'Dispatched')
    const { outlet, actual_arrival, actual_departure, note, short } = args as Pick<TripStop, 'outlet' | 'actual_arrival' | 'actual_departure' | 'note'> & { short: { order: string; line: number; qty: number }[] }
    const stop = trip.stops.find((s) => s.outlet === outlet)
    if (!stop) throw new ApiError('not_found', 'This stop is not on the trip.')
    const orders = stop.orders.map((id) => find(db.orders, id, 'Order'))
    const less = new Map(short.map((x) => [`${x.order} ${x.line}`, x.qty]))
    for (const x of short) {
      const line = orders.find((o) => o.name === x.order)?.items[x.line]
      if (!line || !Number.isInteger(x.qty) || x.qty < 0 || x.qty > line.qty) refuse({ short: 'A delivered quantity is below 0 or above what was ordered.' })
    }
    const got = orders.map((o) => o.items.map((l, i) => less.get(`${o.name} ${i}`) ?? l.qty))
    const sum = (list: number[]) => list.reduce((n, x) => n + x, 0)
    const ordered = sum(orders.flatMap((o) => o.items.map((l) => l.qty)))
    const delivered = sum(got.flat())
    refuse(stopErrors({ actual_arrival, actual_departure, note }, trip.actual_start!, ordered, delivered))
    const again = !!stop.outcome
    Object.assign(stop, { actual_arrival, actual_departure, note: note?.trim() || undefined, delivered_qty: delivered, outcome: outcomeOf(ordered, delivered) })
    orders.forEach((o, i) => {
      const to = RESULT[outcomeOf(sum(o.items.map((l) => l.qty)), sum(got[i]!))]
      if (o.status !== to && !canTransition('order', o.status, to)) throw new ApiError('validation', `Order ${o.name} is ${o.status}.`)
      o.items.forEach((l, n) => (l.delivered_qty = got[i]![n]!))
      Object.assign(o, { status: to, modified: stamp() })
      log(db, o.name, to === 'Failed' ? 'Delivery failed at {0}' : to === 'Partially Delivered' ? 'Partly delivered at {0}' : 'Delivered at {0}', stop.outlet_name)
    })
    trip.modified = stamp()
    log(db, trip.name, again ? 'Stop {0} corrected: {1}' : 'Stop {0} recorded: {1}', stop.outlet_name, stop.outcome!)
    return detail(db, trip)
  },

  'trips.close': (db, args) => {
    const trip = open(db, args, 'Dispatched')
    const c = args as { actual_end?: string; end_odometer?: number; delay_reason?: string; delay_note?: string }
    const rules = { threshold: db.settings.late_threshold_minutes, reasons: db.settings.delay_reasons }
    refuse(closeErrors(c, trip, rules))
    const minutes = overrun(trip, trip.actual_start!, c.actual_end!)
    const late = isLate(minutes, rules.threshold)
    advance(trip, 'Completed')
    Object.assign(trip, { actual_end: c.actual_end, end_odometer: c.end_odometer, actual_distance_km: c.end_odometer! - trip.start_odometer!, ...(late && { delay_reason: c.delay_reason, delay_note: c.delay_note?.trim() || undefined }) })
    setFleet(db, trip, false)
    followPlan(db, trip)
    if (late) log(db, trip.name, 'Closed {0} minutes late: {1}', minutes, c.delay_reason!)
    else log(db, trip.name, 'Closed on time')
    return detail(db, trip)
  },

  /** The jobs go back to the plan as unassigned, so the plan still adds up. */
  'trips.cancel': (db, args) => {
    const trip = open(db, args, 'Planned', 'Loading')
    const reason = String(args.reason ?? '').trim()
    if (!reason) refuse({ reason: 'Enter a reason.' })
    const plan = find(db.plans, trip.plan, 'Plan')
    advance(trip, 'Cancelled')
    trip.cancel_reason = reason
    plan.trips = plan.trips.filter((n) => n !== trip.name)
    for (const o of ordersOf(db, trip).flat()) {
      Object.assign(o, { status: 'Pending', trip: null, modified: stamp() })
      plan.unassigned.push({ order: o.name, code: 'not_routed', detail: `Trip ${trip.name} was cancelled` })
      log(db, o.name, 'Trip {0} cancelled: {1}', trip.name, reason)
    }
    plan.modified = stamp()
    setFleet(db, trip, false)
    followPlan(db, trip)
    log(db, trip.name, 'Cancelled: {0}', reason)
    log(db, plan.name, 'Trip {0} cancelled: {1}', trip.name, reason)
    return detail(db, trip)
  },
}

/** Trips that should have moved on by now. */
export function openTrips(db: MockDb, today: string, clock = now()) {
  const old = db.trips.filter((x) => (x.status === 'Dispatched' && x.planned_end < clock) || ((x.status === 'Planned' || x.status === 'Loading') && x.movement_date < today))
  return old.length ? [{ kind: 'trip_open', count: old.length, ref: old.map((x) => x.movement_date).sort()[0] }] : []
}
