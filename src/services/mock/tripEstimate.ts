import { round } from '@/domain/cbm'
import { nearestNeighbour } from '@/domain/geo'
import { bestInsertion, evaluateRoute, type LayoutStop, type PlanContext, type Truck } from '@/domain/planning'
import { addMinutes } from '@/lib/time'
import type { Trip, TripStop } from '../types'

export type TripEstimate = Pick<
  Trip,
  'stops' | 'planned_distance_km' | 'planned_start' | 'planned_end' | 'total_cbm' | 'total_weight_kg' | 'volume_utilization' | 'weight_utilization'
>

/** Turns a stop order into the figures stored on a trip. */
export function tripFigures(ctx: PlanContext, truck: Truck, stops: readonly LayoutStop[], date: string): TripEstimate {
  const route = evaluateRoute(ctx, truck, stops)
  const at = (minutes: number) => addMinutes(`${date} 00:00:00`, Math.round(minutes))
  return {
    stops: route.stops.map((s, i): TripStop => ({
      idx: i + 1,
      outlet: s.outlet,
      outlet_name: s.name,
      latitude: s.lat ?? ctx.origin.lat,
      longitude: s.lng ?? ctx.origin.lng,
      orders: s.jobs,
      planned_arrival: at(s.arrival),
      planned_departure: at(s.departure),
      ...(s.locked && { locked: true }),
    })),
    planned_distance_km: round(route.km, 1),
    planned_start: at(route.start),
    planned_end: at(route.end),
    total_cbm: round(route.cbm, 3),
    total_weight_kg: round(route.kg, 1),
    volume_utilization: round(route.volume, 4),
    weight_utilization: round(route.weight, 4),
  }
}

/** Stops for a set of jobs: outlets already on the trip keep their order, new ones go where they add least distance. */
export function stopsFor(ctx: PlanContext, jobs: readonly string[], current: readonly LayoutStop[] = []): LayoutStop[] {
  const byOutlet = new Map<string, string[]>()
  for (const id of jobs) {
    const { outlet } = ctx.jobs.get(id)!
    byOutlet.set(outlet, [...(byOutlet.get(outlet) ?? []), id])
  }
  if (!current.length) {
    const points = [...byOutlet].map(([outlet, list]) => {
      const p = ctx.places.get(outlet)
      return { lat: p?.lat ?? ctx.origin.lat, lng: p?.lng ?? ctx.origin.lng, outlet, list }
    })
    return nearestNeighbour(ctx.origin, points).map((p) => ({ outlet: p.outlet, jobs: p.list }))
  }
  const stops = current.filter((s) => byOutlet.has(s.outlet)).map((s) => ({ ...s, jobs: byOutlet.get(s.outlet)! }))
  for (const [outlet, list] of byOutlet) if (!stops.some((s) => s.outlet === outlet)) stops.splice(bestInsertion(ctx, stops, outlet).index, 0, { outlet, jobs: list })
  return stops
}
