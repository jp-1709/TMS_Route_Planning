import type { LatLng } from '@/domain/geo'
import { along, loadNetwork, type RoadNetwork } from '@/lib/road-network'
import { minutesBetween, parseWall } from '@/lib/time'
import type { DayTripDoc, Trip } from '../types'

const STRAIGHT: Pick<RoadNetwork, 'path'> = { path: (a, b) => [[a.lng, a.lat], [b.lng, b.lat]] }

/** Stands in for the telematics units: a truck on the road moves along its way at the planned speed. */
export async function positionsOf(trips: readonly Trip[], home: LatLng, now: string) {
  const out = new Map<string, NonNullable<DayTripDoc['position']>>()
  const moving = trips.filter((x) => x.status === 'Dispatched' && x.actual_start)
  if (!moving.length) return out
  const roads = await loadNetwork().catch(() => STRAIGHT)
  for (const x of moving) {
    // Stops are recorded in any order. The truck comes from the last one that has a result.
    const done = x.stops.findLastIndex((s) => s.outcome)
    const next = x.stops[done + 1]
    const from = x.stops[done]
    const left = from ? (from.actual_departure ?? from.planned_departure) : x.actual_start!
    const minutes = Math.max(1, minutesBetween(from?.planned_departure ?? x.planned_start, next?.planned_arrival ?? x.planned_end))
    const point = (s?: { latitude: number; longitude: number }) => (s ? { lat: s.latitude, lng: s.longitude } : home)
    const share = (parseWall(now).getTime() - parseWall(left).getTime()) / 60_000 / minutes
    const { lat, lng, heading } = along(roads.path(point(from), point(next)), share)
    out.set(x.name, { latitude: lat, longitude: lng, heading: Math.round(heading), at: now })
  }
  return out
}
