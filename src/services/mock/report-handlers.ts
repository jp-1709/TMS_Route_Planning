import { round } from '@/domain/cbm'
import { mean, onTimeRate, orderFlow, recordIncomplete } from '@/domain/report'
import { isOverCapacity } from '@/domain/utilization'
import { addDays, minutesBetween } from '@/lib/time'
import type { LatLng } from '@/domain/geo'
import type { DayDoc, DayTripDoc, DistributionOrder, Trip, TripReportDoc } from '../types'
import { now, type MockDb } from './db'
import { positionsOf } from './positions'

type Args = Record<string, unknown>
const sum = <T>(list: readonly T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0)
const index = <T extends { name: string }>(list: readonly T[]) => new Map(list.map((x) => [x.name, x]))
const live = (x: Trip) => x.status !== 'Draft' && x.status !== 'Cancelled'

/** `at` is the time of the answer. `positionsFor` finds the trucks on the road, by trip. */
export async function dayDoc(db: MockDb, date: string, at: string, positionsFor: (trips: readonly Trip[], home: LatLng) => Promise<Map<string, DayTripDoc['position']>>): Promise<DayDoc> {
  const orders = db.orders.filter((o) => o.shipment_date === date && o.status !== 'Cancelled')
  const outlets = index(db.outlets)
  const trips = db.trips.filter((x) => x.movement_date === date && x.status !== 'Cancelled')
  const states = new Map(trips.map((x) => [x.name, x.status]))
  const vehicles = index(db.vehicles)
  const drivers = index(db.drivers)
  // Known item with size and weight, and an outlet the map can find.
  const complete = (o: DistributionOrder) => outlets.get(o.outlet)?.latitude != null && o.items.every((l) => l.cbm && l.weight_kg)
  const home = db.warehouses[0]!
  const positions = await positionsFor(trips, { lat: home.latitude, lng: home.longitude })
  return {
    now: at,
    kpi: {
      from_date: date, to_date: date, pending_orders: orders.filter((o) => o.status === 'Pending').length, planned_orders: orders.filter((o) => o.trip).length, trips: trips.length,
      avg_volume_utilization: mean(trips.map((x) => x.volume_utilization)), avg_weight_utilization: mean(trips.map((x) => x.weight_utilization)), stops: sum(trips, (x) => x.stops.length),
      distance_km: round(sum(trips, (x) => x.planned_distance_km), 1), on_time_rate: onTimeRate(trips, db.settings.late_threshold_minutes), closed_trips: trips.filter((x) => x.status === 'Completed').length,
    },
    flow: orderFlow(orders.map((o) => ({ status: o.status, complete: complete(o), trip: states.get(o.trip ?? '') ?? null }))),
    warehouse: { warehouse_name: home.warehouse_name, latitude: home.latitude, longitude: home.longitude },
    trips: trips.map((x) => ({
      name: x.name, plan: x.plan, vehicle: x.vehicle, status: x.status, volume_utilization: x.volume_utilization, weight_utilization: x.weight_utilization, total_cbm: x.total_cbm, total_weight_kg: x.total_weight_kg, planned_start: x.planned_start, planned_end: x.planned_end,
      driver_name: drivers.get(x.driver)?.driver_name ?? x.driver, capacity_cbm: vehicles.get(x.vehicle)?.cbm ?? 0, payload_kg: (vehicles.get(x.vehicle)?.payload_t ?? 0) * 1000, jobs: sum(x.stops, (s) => s.orders.length),
      stops: x.stops.map(({ outlet, outlet_name, latitude, longitude, outcome, planned_arrival, actual_arrival }) => ({ outlet, outlet_name, latitude, longitude, outcome, planned_arrival, actual_arrival })),
      position: positions.get(x.name),
    })),
  }
}

export const reportHandlers: Record<string, (db: MockDb, args: Args) => unknown> = {
  'reports.day': (db, { date }) => {
    const at = now()
    return dayDoc(db, String(date), at, (trips, home) => positionsOf(trips, home, at))
  },

  /** A trip matches a brand when it carries at least one order of it. Its figures are always those of the whole truck. */
  'reports.trips': (db, { from, to, customer, brand, vehicle, driver, start = 0, page_length = 500 }) => {
    const any = (list: unknown, value: string) => !(list as string[] | undefined)?.length || (list as string[]).includes(value)
    const orders = index(db.orders)
    const plans = index(db.plans)
    const vehicles = index(db.vehicles)
    const drivers = index(db.drivers)
    const customers = index(db.customers)
    const warehouses = index(db.warehouses)
    const rows = db.trips
      .filter((x) => live(x) && x.movement_date >= String(from) && x.movement_date <= String(to) && any(vehicle, x.vehicle) && any(driver, x.driver) && (!customer || plans.get(x.plan)?.customer === customer))
      .flatMap((x): TripReportDoc[] => {
        const list = x.stops.flatMap((s) => s.orders.flatMap((id) => orders.get(id) ?? []))
        if ((brand as string[] | undefined)?.length && !list.some((o) => any(brand, o.brand ?? ''))) return []
        const v = vehicles.get(x.vehicle)
        const d = drivers.get(x.driver)
        const owner = plans.get(x.plan)?.customer ?? ''
        const count = (status: string) => list.filter((o) => o.status === status).length
        const { name, plan, movement_date, status, total_cbm, total_weight_kg, volume_utilization, weight_utilization, planned_start, planned_end, actual_start, actual_end, delay_reason, delay_note, start_odometer, end_odometer, actual_distance_km, planned_distance_km, override_reason, override_by } = x
        return [{
          name, plan, movement_date, status, vehicle: x.vehicle, total_cbm, total_weight_kg, volume_utilization, weight_utilization, planned_start, planned_end, actual_start, actual_end, delay_reason, delay_note, start_odometer, end_odometer, actual_distance_km, planned_distance_km, override_reason, override_by,
          customer: owner, customer_name: customers.get(owner)?.customer_name ?? owner, locations: x.stops.map((s) => s.outlet_name), items: sum(list, (o) => o.items.length), jobs: list.length, qty: sum(list, (o) => o.total_qty),
          jobs_delivered: count('Completed'), jobs_partial: count('Partially Delivered'), jobs_failed: count('Failed'), stops: x.stops.length, stops_done: x.stops.filter((s) => s.outcome).length,
          order_numbers: list.map((o) => o.name), references: list.flatMap((o) => o.reference_number || []), loading_started_at: x.loading_started_at, owner: x.owner, creation: x.creation,
          unloading_minutes: sum(x.stops, (s) => (s.actual_arrival && s.actual_departure ? minutesBetween(s.actual_arrival, s.actual_departure) : 0)),
          warehouse_name: warehouses.get(x.warehouse ?? plans.get(x.plan)?.warehouse ?? '')?.warehouse_name ?? x.warehouse ?? '',
          driver: x.driver, driver_name: d?.driver_name ?? x.driver, employee_id: d?.employee_id ?? '', vehicle_type: v?.vehicle_type ?? '', payload_kg: (v?.payload_t ?? 0) * 1000, capacity_cbm: v?.cbm ?? 0,
        }]
      })
      .sort((a, b) => (a.movement_date < b.movement_date ? -1 : a.movement_date > b.movement_date ? 1 : a.name < b.name ? -1 : 1))
    return { rows: rows.slice(start as number, (start as number) + (page_length as number)), total: rows.length }
  },
}

/** Trips and plans that need a planner or a dispatcher. */
export function tripAlerts(db: MockDb, today: string) {
  const out: object[] = []
  const over = db.trips.filter((x) => (x.status === 'Draft' || x.status === 'Planned' || x.status === 'Loading') && !x.override_reason && isOverCapacity(x.volume_utilization, x.weight_utilization))
  for (const [plan, list] of Map.groupBy(over, (x) => x.plan)) out.push({ kind: 'over_capacity', count: list.length, ref: plan, label: db.plans.find((p) => p.name === plan)?.plan_name })
  const gaps = db.trips.filter((x) => recordIncomplete(x, db.settings.late_threshold_minutes))
  if (gaps.length) out.push({ kind: 'trip_record', count: gaps.length, ref: gaps.map((x) => x.movement_date).sort()[0] })
  for (const p of db.plans) if (p.status === 'Draft' && p.movement_date <= addDays(today, 1)) out.push({ kind: 'draft_plan', count: 1, ref: p.name, label: p.plan_name })
  return out
}
