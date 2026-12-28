export interface LatLng {
  lat: number
  lng: number
}

/** Straight-line distance is multiplied by this until the backend supplies road distances. */
export const ROAD_FACTOR = 1.3

export function haversineKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

export const roadKm = (a: LatLng, b: LatLng) => haversineKm(a, b) * ROAD_FACTOR

/** Greedy stop order from the origin. The Phase 3 engine refines this with 2-opt. */
export function nearestNeighbour<T extends LatLng>(origin: LatLng, points: readonly T[]): T[] {
  const left = [...points]
  const route: T[] = []
  let here: LatLng = origin
  while (left.length) {
    let best = 0
    for (let i = 1; i < left.length; i++) if (haversineKm(here, left[i]!) < haversineKm(here, left[best]!)) best = i
    const next = left.splice(best, 1)[0]!
    route.push(next)
    here = next
  }
  return route
}
