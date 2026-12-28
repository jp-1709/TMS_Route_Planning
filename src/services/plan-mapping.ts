import type { Job, Layout, Place, PlanContext, PlanRules, Truck } from '@/domain/planning'
import { camelDoc } from './camel'
import { PLAN_RULES, type DistributionOrder, type Driver, type LayoutDoc, type Outlet, type PlanOrder, type PlanRuleFields, type Trip, type UnassignedJob, type Vehicle, type Warehouse } from './types'

/** Documents to the neutral shapes in `domain/planning`. The board and the mock server share these. */
export const toPlanOrder = (o: DistributionOrder): PlanOrder => ({
  name: o.name, reference_number: o.reference_number, outlet: o.outlet, cargo_types: o.cargo_types, total_qty: o.total_qty, total_cbm: o.total_cbm, total_weight_kg: o.total_weight_kg, line_count: o.items.length, creation: o.creation,
})
export const toJob = (o: PlanOrder): Job => ({
  id: o.name, reference: o.reference_number, outlet: o.outlet, cbm: o.total_cbm, kg: o.total_weight_kg, qty: o.total_qty, lines: o.line_count, cargo: o.cargo_types,
})
export const toPlace = (o: Outlet): Place => ({
  id: o.name, name: o.outlet_name, region: o.region, lat: o.latitude ?? null, lng: o.longitude ?? null, windowStart: o.window_start || undefined, windowEnd: o.window_end || undefined, permit: o.required_permit,
})
export function toTruck(v: Vehicle, d: Driver | undefined, blocked?: string): Truck {
  return {
    id: v.name, type: v.vehicle_type, cbm: v.cbm, kg: v.payload_t * 1000, cargo: v.temperature_capability, overnight: v.overnight_allowed,
    // Vehicle and driver both have to hold a permit.
    permits: d ? v.permits.filter((p) => d.permits.includes(p)) : v.permits,
    shiftStart: d && d.shift_start > v.shift_start ? d.shift_start : v.shift_start,
    shiftEnd: d && d.shift_end < v.shift_end ? d.shift_end : v.shift_end,
    driver: d?.name ?? '', driverName: d?.driver_name ?? '', blocked,
  }
}
export const toRules = (p: PlanRuleFields): PlanRules => camelDoc(Object.fromEntries(PLAN_RULES.map((k) => [k, p[k]])) as unknown as PlanRuleFields)

export const toContext = (orders: readonly PlanOrder[], outlets: readonly Outlet[], warehouse: Warehouse, rules: PlanRuleFields): PlanContext => ({
  jobs: new Map(orders.map((o) => [o.name, toJob(o)])),
  places: new Map(outlets.map((o) => [o.name, toPlace(o)])),
  origin: { lat: warehouse.latitude, lng: warehouse.longitude },
  rules: toRules(rules),
})

export const toLayout = (trips: readonly Trip[], unassigned: readonly UnassignedJob[]): Layout => ({
  trips: trips.map((x) => ({
    vehicle: x.vehicle, name: x.name,
    stops: x.stops.map((s) => ({ outlet: s.outlet, jobs: s.orders, ...(s.locked && { locked: true }) })),
    ...(x.override_reason && { override: { reason: x.override_reason, by: x.override_by ?? '' } }),
  })),
  unassigned: unassigned.map((u) => ({ job: u.order, code: u.code, detail: u.detail })),
})
export const fromLayout = (l: Layout): LayoutDoc => ({
  trips: l.trips.map((x) => ({ vehicle: x.vehicle, name: x.name, stops: x.stops.map((s) => ({ outlet: s.outlet, orders: s.jobs, locked: s.locked })) })),
  unassigned: l.unassigned.map((u) => ({ order: u.job, code: u.code, detail: u.detail })),
})
