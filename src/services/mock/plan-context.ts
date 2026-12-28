import { pairBlock } from '@/domain/fleet'
import type { Layout, PlanContext, Truck } from '@/domain/planning'
import { toContext, toLayout, toPlanOrder, toTruck } from '../plan-mapping'
import type { Plan, Trip } from '../types'
import type { MockDb } from './db'

export const tripsOf = (db: MockDb, plan: Plan): Trip[] => plan.trips.map((n) => db.trips.find((x) => x.name === n)!)
export const layoutOf = (db: MockDb, plan: Plan): Layout => toLayout(tripsOf(db, plan), plan.unassigned)

export function planContext(db: MockDb, plan: Plan): PlanContext {
  const names = new Set(plan.orders)
  return toContext(db.orders.filter((o) => names.has(o.name)).map(toPlanOrder), db.outlets, db.warehouses.find((w) => w.name === plan.warehouse)!, plan)
}

/** Vehicles and drivers that other plans of the same day use. A locked plan only holds the ones that drive. */
export function busyOn(db: MockDb, date: string, except?: string) {
  const vehicles: Record<string, string> = {}
  const drivers: Record<string, string> = {}
  for (const p of db.plans) {
    if (p.movement_date !== date || p.status === 'Cancelled' || p.name === except) continue
    const driving = new Set(tripsOf(db, p).map((x) => x.vehicle))
    p.vehicles.forEach((v, i) => {
      if (p.status !== 'Draft' && !driving.has(v)) return
      vehicles[v] = p.plan_name
      if (p.drivers[i]) drivers[p.drivers[i]] = p.plan_name
    })
  }
  return { vehicles, drivers }
}

export const blockOf = (db: MockDb, vehicle: string, driver: string, date: string, customer: string, except?: string) =>
  pairBlock(db.vehicles.find((v) => v.name === vehicle), db.drivers.find((d) => d.name === driver), date, customer, busyOn(db, date, except))

/** Closed and running plans keep their figures, so only open plans are checked. */
const isOpen = (plan: Plan) => plan.status === 'Draft' || plan.status === 'Finalized'
export function truckFor(db: MockDb, plan: Plan, vehicle: string): Truck {
  const driver = plan.drivers[plan.vehicles.indexOf(vehicle)] ?? ''
  const blocked = isOpen(plan) ? blockOf(db, vehicle, driver, plan.movement_date, plan.customer, plan.name) : undefined
  return toTruck(db.vehicles.find((v) => v.name === vehicle)!, db.drivers.find((d) => d.name === driver), blocked)
}
