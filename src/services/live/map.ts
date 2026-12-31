import { round, unitCbm } from '@/domain/cbm'
import type { OrderStatus, PlanStatus, TripStatus } from '@/domain/status'
import { addMinutes } from '@/lib/time'
import type { MockDb } from '../mock/db'
import type {
  CargoType, Customer, DayTripDoc, DistributionOrder, DistributionOrderItem, Driver, Item, Outlet, Plan, PlanningTemplate, PlanRuleFields, StopOutcome, Trip, TripStop, UnassignedCode, UnassignedJob, Vehicle, Warehouse,
} from '../types'
import type { Row } from './store'

/** What the mapping reads. `LiveStore` is one. */
export interface Records {
  table: (doctype: string) => ReadonlyMap<string, Row>
  children: (doctype: string, parent: string) => readonly Row[]
}

const str = (v: unknown) => (v == null ? '' : String(v))
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
/** ERPNext stores an empty number as 0. */
const some = (v: unknown) => num(v) || null
const wall = (v: unknown) => str(v).slice(0, 19) || undefined
const day = (v: unknown) => str(v).slice(0, 10)
const stampsOf = (r: Row) => ({ name: r.name, owner: str(r.owner), creation: wall(r.creation), modified: r.modified })
const clockTime = (v: unknown, otherwise: string) => (v ? str(v).padStart(8, '0').slice(0, 5) : otherwise)

export function cargoOf(temperatureClass: unknown): CargoType {
  const text = str(temperatureClass).toLowerCase()
  return /froz/.test(text) ? 'Frozen' : /chill|cool/.test(text) ? 'Chiller' : /ambient/.test(text) ? 'Ambient' : 'Dry'
}

const TO_CM: Record<string, number> = { mm: 0.1, millimeter: 0.1, cm: 1, centimeter: 1, m: 100, meter: 100, inch: 2.54 }
/** Items without a dimension unit are taken as centimetres. */
export const cmPer = (uom: unknown) => TO_CM[str(uom).toLowerCase()] ?? 1
export const kgPer = (uom: unknown) => (/^(g|gram)$/i.test(str(uom)) ? 0.001 : /^(t|tonne)$/i.test(str(uom)) ? 1000 : 1)

function item(r: Row): Item {
  const cm = (v: unknown) => (some(v) === null ? null : round(num(v) * cmPer(r.custom_wms_dimension_uom), 2))
  const size = { length_cm: cm(r.custom_wms_length), width_cm: cm(r.custom_wms_width), height_cm: cm(r.custom_wms_height) }
  const cbm = some(r.custom_wms_unit_volume) ?? unitCbm(size)
  return {
    ...stampsOf(r), item_code: r.name, description: str(r.item_name) || r.name, packaging_type: str(r.stock_uom), ...size,
    weight_kg: some(r.weight_per_unit) && round(num(r.weight_per_unit) * kgPer(r.weight_uom), 4), cbm: cbm && round(cbm, 6), cargo_type: cargoOf(r.custom_wms_temperature_class),
  }
}

const outlet = (r: Row): Outlet => {
  const placed = !!num(r.latitude) && !!num(r.longitude)
  return {
    ...stampsOf(r), outlet_name: str(r.location_name) || r.name, customer: '', brand: '', region: str(r.city), latitude: placed ? num(r.latitude) : null, longitude: placed ? num(r.longitude) : null,
    window_start: r.tms_access_time_from ? clockTime(r.tms_access_time_from, '') : undefined, window_end: r.tms_access_time_to ? clockTime(r.tms_access_time_to, '') : undefined, required_permit: null,
  }
}

const OUT_OF_USE = ['In Maintenance', 'Out of Service', 'Blocked', 'Disposed']
function vehicle(r: Row, src: Records, customers: string[], planned: Set<string>): Vehicle {
  const type = src.table('Transport Vehicle Type').get(str(r.tms_vehicle_type))
  const papers = src.children('Transport Compliance Document', r.name).filter((d) => d.expiry_date).sort((a, b) => (str(a.expiry_date) < str(b.expiry_date) ? -1 : 1))
  const allowed = str(r.tms_approved_customers).split(/[\n,]/).map((x) => x.trim()).filter(Boolean)
  const state = str(r.tms_current_status)
  return {
    ...stampsOf(r), vehicle_type: str(r.tms_vehicle_type), payload_t: (num(r.tms_maximum_weight) || num(type?.maximum_weight)) / 1000, cbm: num(r.tms_maximum_volume) || num(type?.maximum_volume),
    length_m: num(type?.length), width_m: num(type?.width), height_m: num(type?.height),
    status: OUT_OF_USE.includes(state) ? 'Maintenance' : state === 'On Trip' ? 'On Trip' : planned.has(r.name) ? 'Planned' : 'Idle',
    permits: [], shift_start: '00:00', shift_end: '23:59', overnight_allowed: true, default_driver: str(r.tms_default_driver) || undefined,
    // ERPNext reads an empty list as "any customer".
    approved_customers: allowed.length ? allowed : customers,
    // The paper that expires first decides.
    audit_certificate: papers[0] && (str(papers[0].document_number) || str(papers[0].document_type)), audit_expiry: papers[0] && day(papers[0].expiry_date), audit_optional: true,
    temperature_capability: r.tms_temperature_controlled ? ['Frozen', 'Chiller', 'Ambient', 'Dry', 'Packaging'] : ['Ambient', 'Dry', 'Packaging'], telematics_id: str(r.tms_telematics_vehicle_id) || undefined,
  }
}

function driver(r: Row, customers: string[]): Driver {
  const state = str(r.tms_current_status)
  return {
    ...stampsOf(r), driver_name: str(r.full_name) || r.name, employee_id: str(r.employee) || str(r.tms_legacy_driver_code), phone: str(r.cell_number) || undefined, licence_no: str(r.license_number) || undefined, licence_expiry: day(r.expiry_date) || undefined,
    permits: [], approved_customers: customers, shift_start: clockTime(r.tms_shift_start_time, '00:00'), shift_end: clockTime(r.tms_shift_end_time, '23:59'),
    status: r.status !== 'Active' || state === 'Blocked' ? 'Inactive' : state === 'On Leave' || state === 'Off Duty' ? 'On Leave' : state === 'On Trip' ? 'On Trip' : 'Available',
  }
}

const TRIP_STATUS: Record<string, TripStatus> = {
  Draft: 'Draft', Planned: 'Planned', Dispatched: 'Dispatched', 'In Transit': 'Dispatched', Completed: 'Completed', Closed: 'Completed',
  // The truck gave up its load to a recovery trip, which carries the orders on.
  Interrupted: 'Cancelled', Cancelled: 'Cancelled',
}
export function tripStatus(r: Row): TripStatus {
  const status = r.docstatus === 2 ? 'Cancelled' : (TRIP_STATUS[str(r.trip_status)] ?? 'Draft')
  if (status === 'Planned' && r.tms_loading_started_at) return 'Loading'
  // ERPNext completes a trip with its last stop. The app keeps it on the road until the end reading is in.
  return status === 'Completed' && r.tms_app_dispatched_at && !r.tms_app_closed_at ? 'Dispatched' : status
}
const DROPS = ['Delivery', 'Container Drop', 'Empty Return']

function outcomeOf(stop: Row, allocation: Row | undefined): StopOutcome | undefined {
  if (stop.stop_status === 'Failed' || stop.stop_status === 'Skipped') return 'Failed'
  if (stop.stop_status !== 'Completed') return undefined
  return allocation?.allocation_status === 'Failed' ? 'Failed' : allocation?.allocation_status === 'Partially Delivered' ? 'Partial' : 'Delivered'
}

function trip(r: Row, src: Records, outlets: Map<string, Outlet>, jobs: ReadonlyMap<string, Row>, trucks: ReadonlyMap<string, Vehicle>): Trip {
  const allocations = new Map(src.children('Transport Trip Allocation', r.name).map((a) => [str(a.transport_job), a]))
  const drops = src.children('Transport Trip Stop', r.name).filter((s) => DROPS.includes(str(s.stop_type)))
  // A job may be dropped in several places. It counts once, where it ends.
  const last = new Map<string, Row>()
  for (const s of drops) {
    const job = str(s.transport_job)
    const had = last.get(job)
    if (!had || str(had.location) !== str(jobs.get(job)?.destination)) last.set(job, s)
  }
  const planned_start = wall(r.planned_start) ?? `${day(r.creation)} 00:00:00`
  const planned_end = wall(r.planned_end) ?? planned_start
  const stops: TripStop[] = []
  for (const s of drops) {
    const code = str(s.location)
    const at = outlets.get(code)
    const job = str(s.transport_job)
    const mine = last.get(job) === s && jobs.has(job) ? [job] : []
    const outcome = outcomeOf(s, allocations.get(job))
    const before = stops.at(-1)
    if (before?.outlet === code) {
      before.orders.push(...mine)
      before.planned_departure = wall(s.planned_departure) ?? before.planned_departure
      before.actual_departure = wall(s.actual_departure) ?? before.actual_departure
      // One open or short job keeps the whole stop from counting as delivered.
      before.outcome = before.outcome && outcome ? (before.outcome === outcome ? outcome : 'Partial') : undefined
      continue
    }
    const arrival = wall(s.planned_arrival) ?? planned_end
    stops.push({
      idx: stops.length + 1, outlet: code, outlet_name: at?.outlet_name ?? code, latitude: at?.latitude as number, longitude: at?.longitude as number, orders: mine, planned_arrival: arrival, planned_departure: wall(s.planned_departure) ?? arrival,
      actual_arrival: wall(s.actual_arrival), actual_departure: wall(s.actual_departure) ?? wall(s.actual_arrival), outcome, note: str(s.failure_reason) || undefined,
    })
  }
  const truck = trucks.get(str(r.vehicle))
  const kg = num(r.allocated_weight)
  const cbm = num(r.allocated_volume)
  const [from, to] = [some(r.odometer_start), some(r.odometer_end)]
  return {
    ...stampsOf(r), docstatus: r.docstatus as 0 | 1 | 2, plan: str(r.route_plan_run), vehicle: str(r.vehicle), driver: str(r.driver), status: tripStatus(r), movement_date: planned_start.slice(0, 10),
    volume_utilization: truck?.cbm ? round(cbm / truck.cbm, 4) : 0, weight_utilization: truck?.payload_t ? round(kg / truck.payload_t / 1000, 4) : 0, total_cbm: cbm, total_weight_kg: kg,
    planned_distance_km: num(r.planned_distance), actual_distance_km: some(r.actual_distance) ?? (from && to && to > from ? to - from : undefined), planned_start, planned_end, actual_start: wall(r.actual_start), actual_end: wall(r.actual_end),
    start_odometer: from ?? undefined, end_odometer: to ?? undefined, cancel_reason: r.trip_status === 'Interrupted' ? `Interrupted. ${str(r.interrupted_reason)}`.trim() : str(r.tms_cancel_reason) || undefined,
    delay_reason: str(r.tms_delay_reason) || undefined, loading_started_at: wall(r.tms_loading_started_at), warehouse: str(r.origin) || undefined, delay_note: str(r.tms_delay_note) || undefined, loaded: JSON.parse(str(r.tms_loaded_lines) || '[]') as string[], stops,
  }
}

const ORDER_STATUS: Record<string, OrderStatus> = { Dispatched: 'In Transit', 'In Transit': 'In Transit', Delivered: 'Completed', Completed: 'Completed', 'Partially Delivered': 'Partially Delivered', Failed: 'Failed', Cancelled: 'Cancelled' }

/** The cargo of a job. A request with one job shows its own lines, otherwise the job is one line. */
function linesOf(r: Row, src: Records, alone: boolean): DistributionOrderItem[] {
  // A job that mixes temperatures has no class of its own. Then each item tells what it is.
  const cargo = (code: unknown) => cargoOf(r.temperature_class || src.table('Item').get(str(code))?.custom_wms_temperature_class)
  const line = (code: unknown, description: string, qty: number, kg: number, cbm: number): DistributionOrderItem => ({
    item_code: str(code), description, qty, cargo_type: cargo(code), weight_kg: qty && kg ? round(kg / qty, 4) : null, cbm: qty && cbm ? round(cbm / qty, 6) : null,
  })
  const rows = src.children('Transport Request Item', str(r.transport_request))
  if (alone && rows.length) return rows.map((x) => line(x.item, str(x.item_description), num(x.quantity) || num(x.number_of_packages), num(x.gross_weight), num(x.volume)))
  const only = rows.length === 1 ? rows[0] : undefined
  return [line(only?.item, [...new Set(rows.map((x) => str(x.item_description)))].filter(Boolean).join(', ') || 'Cargo', num(r.number_of_packages), num(r.cargo_weight), num(r.cargo_volume))]
}

export function reasonCode(reason: string): UnassignedCode {
  return /latitude|coordinates/i.test(reason) ? 'no_coordinates' : /larger than/i.test(reason) ? 'capacity' : /time window/i.test(reason) ? 'time_window' : 'not_routed'
}

/** The optimizer's own figures: 15 minutes at a stop, 40 km/h (Routing Settings). */
export const RULES: PlanRuleFields = {
  fill_ratio: 1, average_speed_kmh: 40, max_jobs_per_trip: 50, overnight: true, driver_shift_start: '06:00', driver_shift_end: '23:59', address_window_start: '00:00', address_window_end: '23:59', fixed_minutes_per_stop: 15, variable_minutes_per_unit: 0,
}

/** The rules kept on a plan or a plan type. A blank one falls back to the optimizer's own figure. */
const rulesOf = (r: Row): PlanRuleFields => ({
  fill_ratio: num(r.fill_percent) / 100 || RULES.fill_ratio, average_speed_kmh: num(r.average_speed_kmh) || RULES.average_speed_kmh, max_jobs_per_trip: num(r.max_jobs_per_trip) || RULES.max_jobs_per_trip,
  overnight: r.driver_shift_end ? !!r.overnight : RULES.overnight, driver_shift_start: clockTime(r.driver_shift_start, str(r.plan_start).slice(11, 16) || RULES.driver_shift_start), driver_shift_end: clockTime(r.driver_shift_end, RULES.driver_shift_end),
  address_window_start: clockTime(r.delivery_from, RULES.address_window_start), address_window_end: clockTime(r.delivery_to, RULES.address_window_end), fixed_minutes_per_stop: num(r.minutes_per_stop) || RULES.fixed_minutes_per_stop, variable_minutes_per_unit: num(r.minutes_per_unit),
})
/** One rule as ERPNext keeps it. */
export const RULE_TO_ERP: { [K in keyof PlanRuleFields]: (v: unknown) => object } = {
  fill_ratio: (v) => ({ fill_percent: round(Number(v) * 100, 2) }), average_speed_kmh: (v) => ({ average_speed_kmh: v }), max_jobs_per_trip: (v) => ({ max_jobs_per_trip: v }), overnight: (v) => ({ overnight: v ? 1 : 0 }),
  driver_shift_start: (v) => ({ driver_shift_start: `${v as string}:00` }), driver_shift_end: (v) => ({ driver_shift_end: `${v as string}:00` }), address_window_start: (v) => ({ delivery_from: `${v as string}:00` }), address_window_end: (v) => ({ delivery_to: `${v as string}:00` }),
  fixed_minutes_per_stop: (v) => ({ minutes_per_stop: v }), variable_minutes_per_unit: (v) => ({ minutes_per_unit: v }),
}
export const rulesToErp = (p: PlanRuleFields): object => Object.assign({}, ...(Object.keys(RULE_TO_ERP) as (keyof PlanRuleFields)[]).map((k) => RULE_TO_ERP[k](p[k])))

export interface LiveDb extends MockDb {
  /** Last known place of each truck, from its telematics unit. */
  positions: Map<string, NonNullable<DayTripDoc['position']>>
}

/** Turns ERPNext records into the documents the screens work with. Every link is looked up in an index, so the work grows with the number of records only. */
export function buildDb(src: Records): LiveDb {
  const jobs = src.table('Transport Job')
  const requests = src.table('Transport Request')
  const picked = src.table('WMS Shipment Order')
  const customers = [...new Set([...jobs.values()].map((j) => str(j.customer)).filter(Boolean))].sort()
  const outlets = new Map([...src.table('Logistics Location').values()].map((r) => [r.name, outlet(r)]))
  const tripRows = [...src.table('Transport Trip').values()]
  const waiting = new Set(tripRows.filter((r) => tripStatus(r) === 'Planned').map((r) => str(r.vehicle)))
  const vehicles = new Map([...src.table('Vehicle').values()].map((r) => [r.name, vehicle(r, src, customers, waiting)]))
  const drivers = [...src.table('Driver').values()].map((r) => driver(r, customers))
  const trips = tripRows.map((r) => trip(r, src, outlets, jobs, vehicles))

  // Newest trip last, so it wins when a job was moved from one trip to another.
  const tripOf = new Map<string, Trip>()
  for (const x of [...trips].sort((a, b) => (a.name < b.name ? -1 : 1))) if (x.status !== 'Cancelled') for (const s of x.stops) for (const id of s.orders) tripOf.set(id, x)
  const jobsOfRequest = new Map<string, number>()
  for (const j of jobs.values()) jobsOfRequest.set(str(j.transport_request), (jobsOfRequest.get(str(j.transport_request)) ?? 0) + 1)

  // ---- Plans
  const liveTrips = Map.groupBy(trips.filter((x) => x.plan && x.status !== 'Cancelled'), (x) => x.plan)
  const planOf = new Map<string, string>()
  const plans = [...src.table('Route Plan Run').values()].sort((a, b) => (a.name < b.name ? -1 : 1)).map((r): Plan => {
    const fleet = src.children('Route Plan Vehicle', r.name).filter((x) => vehicles.has(str(x.vehicle)))
    const accepted = r.status === 'Accepted'
    const cancelled = r.status === 'Cancelled' || r.docstatus === 2
    const chosen = new Set((cancelled ? [] : src.children('Route Plan Job', r.name)).map((x) => str(x.transport_job)).filter((id) => jobs.has(id)))
    const mine = cancelled ? [] : accepted ? (liveTrips.get(r.name) ?? []) : proposed(r, src, outlets, vehicles, jobs, chosen)
    if (!accepted) trips.push(...mine)
    for (const v of fleet) {
      const one = v.overload_reason && mine.find((x) => x.vehicle === v.vehicle)
      if (one) Object.assign(one, { override_reason: str(v.overload_reason), override_by: str(v.overload_by) })
    }
    const on = new Set(mine.flatMap((x) => x.stops.flatMap((s) => s.orders)))
    // A trip may have been given more jobs in ERPNext after the plan was accepted.
    const orders = [...new Set([...chosen, ...on])]
    const reasons = new Map(src.children('Route Plan Unassigned', r.name).map((u) => [str(u.reference_name), str(u.reason)]))
    const unassigned = orders.filter((id) => !on.has(id)).map((order): UnassignedJob => {
      const reason = reasons.get(order)
      return reason ? { order, code: reasonCode(reason), detail: reason } : { order, code: 'not_routed', detail: accepted ? 'Its trip was cancelled or changed in ERPNext' : 'The plan has not been generated yet' }
    })
    // A truck swapped in ERPNext after the plan was accepted carries its trip, so the plan has to know it too.
    const planned = new Set(fleet.map((x) => str(x.vehicle)))
    const swapped = mine.filter((x) => !planned.has(x.vehicle) && vehicles.has(x.vehicle))
    const states = mine.map((x) => x.status)
    const status: PlanStatus = cancelled ? 'Cancelled' : !accepted ? 'Draft' : states.length && states.every((s) => s === 'Completed') ? 'Completed' : states.some((s) => s === 'Dispatched' || s === 'Completed') ? 'Dispatched' : 'Finalized'
    for (const id of orders) if (status === 'Draft' || on.has(id)) planOf.set(id, r.name)
    const owners = new Set(orders.map((id) => str(jobs.get(id)!.customer)))
    return {
      ...stampsOf(r), plan_name: str(r.plan_name) || r.name, template: str(r.plan_type) || undefined, cancel_reason: str(r.cancel_reason) || undefined, customer: owners.size === 1 ? [...owners][0]! : str(src.table('Route Plan Type').get(str(r.plan_type))?.customer), warehouse: str(r.depot_location) || str(src.children('Route Plan Result Stop', r.name)[0]?.location) || str(jobs.get(orders[0] ?? '')?.origin), movement_date: day(r.plan_date), status,
      ...rulesOf(r), sign_above: num(r.fill_percent) / 100 || 1, vehicles: [...planned, ...new Set(swapped.map((x) => x.vehicle))], drivers: [...fleet.map((x) => str(x.driver)), ...new Map(swapped.map((x) => [x.vehicle, x.driver])).values()], orders, unassigned, trips: mine.map((x) => x.name), estimated_start: mine.map((x) => x.planned_start).sort()[0],
    }
  })

  const orders = [...jobs.values()].map((r): DistributionOrder => {
    const state = str(r.operational_status)
    // ERPNext keeps partly delivered quantities on the proof of delivery, which is not read here.
    const share = state === 'Delivered' || state === 'Completed' ? 1 : state === 'Failed' ? 0 : null
    const request = requests.get(str(r.transport_request))
    const warehouse = request?.source_doctype === 'WMS Shipment Order' ? picked.get(str(request.source_document)) : undefined
    const to = outlets.get(str(r.destination))
    const on = tripOf.get(r.name)
    const items = linesOf(r, src, jobsOfRequest.get(str(r.transport_request)) === 1).map((l) => (share === null ? l : { ...l, delivered_qty: l.qty * share }))
    return {
      ...stampsOf(r), docstatus: r.docstatus as 1 | 2, reference_number: str(request?.customer_reference) || str(request?.external_reference) || r.name, customer: str(r.customer), outlet: str(r.destination), outlet_name: to?.outlet_name, region: to?.region,
      shipment_date: day(r.planned_pickup) || day(r.planned_delivery) || day(r.job_date), order_category: 'Delivery', service_type: str(r.service_profile), source_address: str(r.origin), destination_address: str(r.destination), remarks: str(r.notes),
      status: r.docstatus === 2 ? 'Cancelled' : (ORDER_STATUS[state] ?? (on?.status === 'Planned' ? 'Scheduled' : 'Pending')),
      cargo_types: [...new Set(items.map((l) => l.cargo_type))], items, total_qty: num(r.number_of_packages) || items.reduce((n, l) => n + l.qty, 0), total_cbm: num(r.cargo_volume), total_weight_kg: num(r.cargo_weight),
      plan: on?.plan || planOf.get(r.name) || null, trip: on?.name ?? null, split_from: str(r.parent_transport_job) || null,
      warehouse_order: warehouse && str(request?.source_document), warehouse_status: warehouse && str(warehouse.operational_status), cancel_reason: str(r.cancellation_reason) || null,
    }
  })

  const quantity = new Map(orders.map((o) => [o.name, o.total_qty]))
  for (const x of trips) for (const s of x.stops) if (s.outcome && s.outcome !== 'Partial') s.delivered_qty = s.outcome === 'Failed' ? 0 : s.orders.reduce((n, id) => n + (quantity.get(id) ?? 0), 0)

  // ---- Places loads start from. One with coordinates comes first, because the map opens on it.
  const uses = new Map<string, number>()
  for (const j of jobs.values()) uses.set(str(j.origin), (uses.get(str(j.origin)) ?? 0) + 1)
  for (const p of plans) if (!uses.has(p.warehouse)) uses.set(p.warehouse, 0)
  const warehouses = [...uses].map(([name, n]) => ({ n, at: outlets.get(name) ?? { name, outlet_name: name, latitude: null, longitude: null } }))
    .sort((a, b) => Number(a.at.latitude == null) - Number(b.at.latitude == null) || b.n - a.n)
    .map(({ at }): Warehouse => ({ name: at.name, warehouse_name: at.outlet_name, address_code: at.name, latitude: at.latitude ?? 0, longitude: at.longitude ?? 0 }))

  const activity: MockDb['activity'] = new Map()
  for (const d of [...orders, ...trips, ...plans]) if (d.creation) activity.set(d.name, [{ at: d.creation, by: d.owner ?? '', text: 'Created in ERPNext' }])
  const positions: LiveDb['positions'] = new Map()
  for (const r of src.table('Vehicle').values())
    if (num(r.tms_last_position_lat) && num(r.tms_last_position_lng) && r.tms_last_position_at) positions.set(r.name, { latitude: num(r.tms_last_position_lat), longitude: num(r.tms_last_position_lng), at: wall(r.tms_last_position_at)! })

  return {
    orders, trips, plans, warehouses, drivers, outlets: [...outlets.values()], vehicles: [...vehicles.values()], items: [...src.table('Item').values()].map(item), brands: [], importBatches: [], savedViews: [], activity, positions,
    customers: customers.map((name): Customer => ({ name, customer_name: name })), templates: [...types(src, warehouses), ...templates(orders, warehouses, new Set([...src.table('Route Plan Type').values()].map((x) => str(x.customer))))],
    settings: { name: 'TMS Settings', delay_reasons: ['Traffic', 'Outlet not ready', 'Loading delay', 'Vehicle breakdown', 'Other'], late_threshold_minutes: 30, capacity_override_roles: [] },
  }
}

/** The plan types of ERPNext. The wizard starts from a customer, so a type for all customers is only used inside ERPNext. */
const types = (src: Records, warehouses: readonly Warehouse[]): PlanningTemplate[] =>
  [...src.table('Route Plan Type').values()].filter((r) => r.customer).sort((a, b) => (a.name < b.name ? -1 : 1)).map((r) => ({
    ...stampsOf(r), ...rulesOf(r), template_name: str(r.plan_type_name) || r.name, customer: str(r.customer), order_type: 'Delivery' as const, warehouse: str(r.warehouse) || (warehouses[0]?.name ?? ''),
  }))

/** A customer with open jobs and no plan type gets a template with the optimizer's own figures, starting where most of those jobs are picked up. */
function templates(orders: readonly DistributionOrder[], warehouses: readonly Warehouse[], typed: ReadonlySet<string>): PlanningTemplate[] {
  const open = Map.groupBy(orders.filter((o) => o.status === 'Pending' && o.customer && !typed.has(o.customer)), (o) => o.customer)
  const known = new Set(warehouses.filter((w) => w.latitude).map((w) => w.name))
  return [...open].sort(([a], [b]) => (a < b ? -1 : 1)).map(([customer, list]) => {
    const from = [...Map.groupBy(list.filter((o) => known.has(o.source_address ?? '')), (o) => o.source_address!)].sort((a, b) => b[1].length - a[1].length)[0]?.[0]
    return { ...RULES, name: customer, template_name: customer, customer, order_type: 'Delivery' as const, warehouse: from ?? warehouses[0]?.name ?? '' }
  })
}

/** What the optimizer proposes on a plan that was not accepted yet, in the shape of trips. */
function proposed(run: Row, src: Records, outlets: Map<string, Outlet>, vehicles: Map<string, Vehicle>, jobs: ReadonlyMap<string, Row>, chosen: Set<string>): Trip[] {
  const drivers = new Map(src.children('Route Plan Vehicle', run.name).map((x) => [str(x.vehicle), str(x.driver)]))
  return [...Map.groupBy(src.children('Route Plan Result Stop', run.name), (s) => str(s.vehicle))].flatMap(([id, rows]): Trip[] => {
    const truck = vehicles.get(id)
    if (!truck) return []
    const list = [...rows].sort((a, b) => num(a.sequence) - num(b.sequence))
    const stops: TripStop[] = []
    for (const s of list) {
      const job = str(s.reference_name)
      if (s.stop_type !== 'Delivery' || !chosen.has(job)) continue
      const code = str(s.location)
      const before = stops.at(-1)
      const arrival = wall(s.planned_arrival) ?? `${day(run.plan_date)} 00:00:00`
      const departure = wall(s.planned_departure) ?? arrival
      if (before?.outlet === code) {
        before.orders.push(job)
        before.planned_departure = departure
        if (s.locked) before.locked = true
      } else stops.push({ idx: stops.length + 1, outlet: code, outlet_name: outlets.get(code)?.outlet_name ?? code, latitude: outlets.get(code)?.latitude as number, longitude: outlets.get(code)?.longitude as number, orders: [job], planned_arrival: arrival, planned_departure: departure, ...(s.locked ? { locked: true } : {}) })
    }
    if (!stops.length) return []
    const loads = stops.flatMap((s) => s.orders.map((o) => jobs.get(o)!))
    const kg = loads.reduce((n, j) => n + num(j.cargo_weight), 0)
    const cbm = loads.reduce((n, j) => n + num(j.cargo_volume), 0)
    const start = wall(list[0]!.planned_departure) ?? wall(list[0]!.planned_arrival) ?? stops[0]!.planned_arrival
    return [{
      name: `${run.name}/${id}`, creation: wall(run.creation), modified: run.modified, owner: str(run.owner), docstatus: 0, plan: run.name, vehicle: id, driver: drivers.get(id) ?? '', status: 'Draft', movement_date: day(run.plan_date),
      volume_utilization: truck.cbm ? round(cbm / truck.cbm, 4) : 0, weight_utilization: truck.payload_t ? round(kg / truck.payload_t / 1000, 4) : 0, total_cbm: cbm, total_weight_kg: kg,
      planned_distance_km: round(list.reduce((n, s) => n + num(s.leg_distance_km), 0), 1), planned_start: start, planned_end: wall(list.at(-1)!.planned_arrival) ?? addMinutes(start, 0), stops,
    }]
  })
}

