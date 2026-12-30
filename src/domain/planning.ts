import type { CargoType } from '@/services/types'
import { roadKm, type LatLng } from './geo'
import { utilization, utilizationBand } from './utilization'

/**
 * The rules of a delivery plan, without React or network. The plan board, the mock server and the
 * planning engine all use these functions, so a figure shown while dragging is the figure that is saved.
 * Times are minutes after midnight of the movement date.
 */
export interface Job {
  id: string
  reference: string
  outlet: string
  cbm: number
  kg: number
  qty: number
  lines: number
  cargo: CargoType[]
}
export interface Place {
  id: string
  name: string
  region: string
  lat: number | null
  lng: number | null
  windowStart?: string
  windowEnd?: string
  permit?: string | null
}
/** An approved vehicle together with the driver chosen for it. */
export interface Truck {
  id: string
  type: string
  cbm: number
  kg: number
  permits: string[]
  cargo: CargoType[]
  shiftStart: string
  shiftEnd: string
  overnight: boolean
  driver: string
  driverName: string
  /** Set when the vehicle or driver may not be used on the movement date. */
  blocked?: string
}
export interface PlanRules {
  fillRatio: number
  averageSpeedKmh: number
  maxJobsPerTrip: number
  overnight: boolean
  driverShiftStart: string
  driverShiftEnd: string
  addressWindowStart: string
  addressWindowEnd: string
  fixedMinutesPerStop: number
  variableMinutesPerUnit: number
  /** Share of a truck above which a load needs a reason. Set by a server that also refuses any weight above the payload. */
  signAbove?: number
}
export interface PlanContext {
  jobs: ReadonlyMap<string, Job>
  places: ReadonlyMap<string, Place>
  origin: LatLng
  rules: PlanRules
}

export interface LayoutStop {
  outlet: string
  jobs: string[]
  /** Keeps its position when the trip is optimized again. */
  locked?: boolean
}
export interface LayoutTrip {
  vehicle: string
  /** Trip number, once the server has given one. */
  name?: string
  stops: LayoutStop[]
  override?: { reason: string; by: string }
}
export type UnassignedReason = 'capacity' | 'permit' | 'time_window' | 'temperature' | 'no_coordinates' | 'not_routed'
export interface Unassigned {
  job: string
  code: UnassignedReason
  detail: string
}
/** Who drives what. Every job of the plan is on exactly one stop or in `unassigned`. */
export interface Layout {
  trips: LayoutTrip[]
  unassigned: Unassigned[]
}

export type IssueLevel = 'block' | 'over' | 'warn'
export interface RouteIssue {
  /** `block` can never be finalized, `over` needs an override, `warn` is for information. */
  level: IssueLevel
  code: 'volume' | 'weight' | 'permit' | 'temperature' | 'no_coordinates' | 'vehicle' | 'window' | 'shift' | 'max_jobs'
  text: string
  params: (string | number)[]
}
export interface RouteStop extends LayoutStop {
  name: string
  lat: number | null
  lng: number | null
  arrival: number
  departure: number
  late: boolean
}
export interface Route {
  stops: RouteStop[]
  km: number
  start: number
  end: number
  cbm: number
  kg: number
  qty: number
  lines: number
  jobs: number
  volume: number
  weight: number
  issues: RouteIssue[]
}

export const toMinutes = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}
const later = (a: string, b: string) => (toMinutes(a) > toMinutes(b) ? a : b)
const earlier = (a: string, b: string) => (toMinutes(a) < toMinutes(b) ? a : b)
export const tripJobs = (trip: LayoutTrip) => trip.stops.flatMap((s) => s.jobs)

export function loadOf(ids: readonly string[], jobs: PlanContext['jobs']) {
  let cbm = 0
  let kg = 0
  for (const id of ids) {
    const j = jobs.get(id)
    if (!j) continue
    cbm += j.cbm
    kg += j.kg
  }
  return { cbm, kg }
}

/** Why this truck may never carry this job. Capacity and time are judged on the whole trip instead. */
export function carryBlock(truck: Truck, job: Job, place: Place | undefined): Omit<RouteIssue, 'level'> | null {
  if (!place || place.lat == null || place.lng == null) return { code: 'no_coordinates', text: '{0} has no map coordinates', params: [place?.name ?? job.outlet] }
  if (truck.blocked) return { code: 'vehicle', text: '{0} cannot be used: {1}', params: [truck.id, truck.blocked] }
  if (place.permit && !truck.permits.includes(place.permit)) return { code: 'permit', text: '{0} or its driver has no permit {1}', params: [truck.id, place.permit] }
  const cold = job.cargo.find((c) => !truck.cargo.includes(c))
  if (cold) return { code: 'temperature', text: '{0} is not certified for {1} cargo', params: [truck.id, cold] }
  return null
}

export function shiftOf(truck: Truck, rules: PlanRules) {
  const start = toMinutes(later(rules.driverShiftStart, truck.shiftStart))
  const overnight = rules.overnight && truck.overnight
  const end = overnight ? 1440 + toMinutes(rules.driverShiftEnd) : toMinutes(earlier(rules.driverShiftEnd, truck.shiftEnd))
  return { start, end }
}

/** Times, distance, load and problems of one trip. */
export function evaluateRoute(ctx: PlanContext, truck: Truck, stops: readonly LayoutStop[]): Route {
  const { rules, jobs, places, origin } = ctx
  const shift = shiftOf(truck, rules)
  const issues: RouteIssue[] = []
  const seen = new Set<string>()
  const add = (level: IssueLevel, issue: Omit<RouteIssue, 'level'>) => {
    const key = issue.text + issue.params.join()
    if (seen.has(key)) return
    seen.add(key)
    issues.push({ level, ...issue })
  }
  let here = origin
  let clock = shift.start
  let km = 0
  let cbm = 0
  let kg = 0
  let qty = 0
  let lines = 0
  let count = 0
  const out = stops.map((s): RouteStop => {
    const place = places.get(s.outlet)
    let units = 0
    for (const id of s.jobs) {
      const j = jobs.get(id)
      if (!j) continue
      cbm += j.cbm
      kg += j.kg
      units += j.qty
      lines += j.lines
      count++
      const block = carryBlock(truck, j, place)
      if (block) add('block', block)
    }
    qty += units
    const at = place?.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : here
    const leg = roadKm(here, at)
    km += leg
    here = at
    clock += (leg / rules.averageSpeedKmh) * 60
    const open = toMinutes(place?.windowStart ?? rules.addressWindowStart)
    const close = toMinutes(place?.windowEnd ?? rules.addressWindowEnd)
    // A truck that is early waits at the outlet.
    if (clock < open) clock = open
    const arrival = clock
    const late = arrival > close
    if (late) add('warn', { code: 'window', text: '{0} is reached at {1}, after it closes at {2}', params: [place?.name ?? s.outlet, clockText(arrival), clockText(close)] })
    clock += rules.fixedMinutesPerStop + units * rules.variableMinutesPerUnit
    return { ...s, name: place?.name ?? s.outlet, lat: place?.lat ?? null, lng: place?.lng ?? null, arrival, departure: clock, late }
  })
  const back = roadKm(here, origin)
  km += back
  const end = clock + (back / rules.averageSpeedKmh) * 60
  const volume = utilization(cbm, truck.cbm)
  const weight = utilization(kg, truck.kg)
  const limit = rules.signAbove ?? 1
  if (rules.signAbove && utilizationBand(weight) === 'over') add('block', { code: 'weight', text: '{0} kg more than {1} may carry', params: [(kg - truck.kg).toFixed(1), truck.id] })
  else if (utilizationBand(weight / limit) === 'over') add('over', { code: 'weight', text: 'Over payload by {0} kg', params: [(kg - truck.kg * limit).toFixed(1)] })
  if (utilizationBand(volume / limit) === 'over') add('over', { code: 'volume', text: 'Over volume by {0} m³', params: [(cbm - truck.cbm * limit).toFixed(3)] })
  if (end > shift.end) add('warn', { code: 'shift', text: 'Returns at {0}, after the shift ends at {1}', params: [clockText(end), clockText(shift.end)] })
  if (count > rules.maxJobsPerTrip) add('warn', { code: 'max_jobs', text: '{0} jobs, the limit is {1}', params: [count, rules.maxJobsPerTrip] })
  return { stops: out, km, start: shift.start, end, cbm, kg, qty, lines, jobs: count, volume, weight, issues }
}

/** `14:05`, or `02:10 +1` after midnight. */
export function clockText(minutes: number) {
  const m = Math.round(minutes)
  const day = Math.floor(m / 1440)
  const text = `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  return day ? `${text} +${day}` : text
}

// ---- Changing a layout -------------------------------------------------------
// Trips that a change does not touch keep their identity, so the board redraws only the others.

const pointOf = (ctx: PlanContext, outlet: string): LatLng | null => {
  const p = ctx.places.get(outlet)
  return p?.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null
}

/** Where a new stop adds the least distance, and how much. */
export function bestInsertion(ctx: PlanContext, stops: readonly LayoutStop[], outlet: string): { index: number; km: number } {
  const at = pointOf(ctx, outlet)
  if (!at) return { index: stops.length, km: 0 }
  const points = [ctx.origin, ...stops.map((s) => pointOf(ctx, s.outlet) ?? ctx.origin), ctx.origin]
  let best = { index: stops.length, km: Infinity }
  for (let i = 0; i <= stops.length; i++) {
    // Two locked stops in a row stay together.
    if (stops[i - 1]?.locked && stops[i]?.locked) continue
    const km = roadKm(points[i]!, at) + roadKm(at, points[i + 1]!) - roadKm(points[i]!, points[i + 1]!)
    if (km < best.km - 1e-9) best = { index: i, km }
  }
  return best.km === Infinity ? { index: stops.length, km: 0 } : best
}

function insertJobs(ctx: PlanContext, stops: LayoutStop[], ids: readonly string[], at?: number): LayoutStop[] {
  const out = [...stops]
  let next = at
  for (const id of ids) {
    const outlet = ctx.jobs.get(id)!.outlet
    const i = out.findIndex((s) => s.outlet === outlet)
    if (i >= 0) out[i] = { ...out[i]!, jobs: [...out[i]!.jobs, id] }
    else {
      out.splice(next ?? bestInsertion(ctx, out, outlet).index, 0, { outlet, jobs: [id] })
      if (next !== undefined) next++
    }
  }
  return out
}

/** Moves jobs to a vehicle, or off all trips when `vehicle` is null. */
export function moveJobs(ctx: PlanContext, layout: Layout, ids: readonly string[], vehicle: string | null, at?: number): Layout {
  const moving = new Set(ids.filter((id) => ctx.jobs.has(id)))
  // Jobs already there stay where they are.
  if (vehicle) for (const id of layout.trips.find((x) => x.vehicle === vehicle)?.stops.flatMap((s) => s.jobs) ?? []) moving.delete(id)
  else for (const u of layout.unassigned) moving.delete(u.job)
  if (!moving.size) return layout
  const list = ids.filter((id) => moving.has(id))
  let trips = layout.trips.map((trip) => {
    if (!trip.stops.some((s) => s.jobs.some((j) => moving.has(j)))) return trip
    const stops = trip.stops.map((s) => (s.jobs.some((j) => moving.has(j)) ? { ...s, jobs: s.jobs.filter((j) => !moving.has(j)) } : s)).filter((s) => s.jobs.length)
    return { ...trip, stops, override: undefined }
  })
  let unassigned = layout.unassigned.filter((u) => !moving.has(u.job))
  if (vehicle) {
    if (!trips.some((x) => x.vehicle === vehicle)) trips.push({ vehicle, stops: [] })
    trips = trips.map((x) => (x.vehicle === vehicle ? { ...x, stops: insertJobs(ctx, x.stops, list, at), override: undefined } : x))
  } else unassigned = [...unassigned, ...list.map((job): Unassigned => ({ job, code: 'not_routed', detail: 'Taken off its trip by the planner' }))]
  return { trips: trips.filter((x) => x.stops.length), unassigned }
}

const patchTrip = (layout: Layout, vehicle: string, stops: (s: LayoutStop[]) => LayoutStop[]): Layout => ({
  ...layout, trips: layout.trips.map((x) => (x.vehicle === vehicle ? { ...x, stops: stops(x.stops) } : x)),
})
export function moveStop(layout: Layout, vehicle: string, from: number, to: number): Layout {
  const count = layout.trips.find((x) => x.vehicle === vehicle)?.stops.length ?? 0
  if (from === to || to < 0 || to >= count) return layout
  return patchTrip(layout, vehicle, (stops) => {
    const out = [...stops]
    out.splice(to, 0, out.splice(from, 1)[0]!)
    return out
  })
}
export const toggleLock = (layout: Layout, vehicle: string, index: number) =>
  patchTrip(layout, vehicle, (stops) => stops.map((s, i) => (i === index ? { ...s, locked: !s.locked } : s)))

/** Shortens a trip by reversing stretches between locked stops. Locked stops keep their position. */
export function optimizeStops(ctx: PlanContext, stops: readonly LayoutStop[]): LayoutStop[] {
  const route = [...stops]
  const point = (i: number) => (i < 0 || i >= route.length ? ctx.origin : (pointOf(ctx, route[i]!.outlet) ?? ctx.origin))
  const length = () => {
    let km = 0
    for (let i = 0; i <= route.length; i++) km += roadKm(point(i - 1), point(i))
    return km
  }
  const free = route.map((s) => !s.locked)
  let best = length()
  for (let round = 0, better = true; better && round < 60; round++) {
    better = false
    for (let i = 0; i < route.length - 1; i++) {
      for (let j = i + 1; j < route.length; j++) {
        // Reverse the unlocked stops between i and j in place. With no locks this is plain 2-opt.
        if (!free[i] || !free[j]) continue
        const spots: number[] = []
        for (let k = i; k <= j; k++) if (free[k]) spots.push(k)
        const before = spots.map((k) => route[k]!)
        spots.forEach((k, n) => (route[k] = before[before.length - 1 - n]!))
        const km = length()
        if (km < best - 1e-6) {
          best = km
          better = true
        } else spots.forEach((k, n) => (route[k] = before[n]!))
      }
    }
  }
  return route
}
export const optimizeTrip = (ctx: PlanContext, layout: Layout, vehicle: string) => patchTrip(layout, vehicle, (stops) => optimizeStops(ctx, stops))

/** Checks that each selected job appears exactly once. Returns the jobs that do not. */
export function lostJobs(selected: readonly string[], layout: Layout): { missing: string[]; unexpected: string[] } {
  const left = new Set(selected)
  const unexpected: string[] = []
  for (const id of [...layout.trips.flatMap(tripJobs), ...layout.unassigned.map((u) => u.job)]) if (!left.delete(id)) unexpected.push(id)
  return { missing: [...left], unexpected }
}
