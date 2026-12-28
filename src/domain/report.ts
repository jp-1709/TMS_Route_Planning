import { minutesBetween } from '@/lib/time'
import type { TripStatus } from './status'
import { isLate, overrun } from './trip'
import { isOverCapacity } from './utilization'

/** The figures of the Control Tower, the reports and the mock server. All three use these rules, so they never disagree. */
export interface Timed {
  status: TripStatus
  planned_start: string
  planned_end: string
  actual_start?: string
  actual_end?: string
}
/** Minutes over plan of a closed trip. Null while it is open. */
export const lateness = (x: Timed) => (x.status === 'Completed' && x.actual_start && x.actual_end ? overrun(x, x.actual_start, x.actual_end) : null)

/** Closed trips within the lateness limit, as a share of all closed trips. Null when none is closed. */
export function onTimeRate(trips: readonly Timed[], threshold: number): number | null {
  const closed = trips.map(lateness).filter((m) => m !== null)
  return closed.length ? closed.filter((m) => !isLate(m, threshold)).length / closed.length : null
}
export const mean = (list: readonly number[]) => (list.length ? list.reduce((n, x) => n + x, 0) / list.length : 0)
const sum = <T>(list: readonly T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0)

/** A closed trip that lacks what the customer report needs. Only possible for records that did not come through the close form. */
export function recordIncomplete(x: Timed & { start_odometer?: number; end_odometer?: number; delay_reason?: string }, threshold: number) {
  const late = lateness(x)
  return x.status === 'Completed' && (x.start_odometer == null || x.end_odometer == null || late === null || (isLate(late, threshold) && !x.delay_reason))
}

export interface FlowOrder {
  status: string
  complete: boolean
  trip: TripStatus | null
}
export interface Flow {
  received: number
  validated: number
  planned: number
  finalized: number
  dispatched: number
  closed: number
}
/** How far the orders of one day have come. Cancelled orders are left out by the caller. */
export function orderFlow(orders: readonly FlowOrder[]): Flow {
  const on = (...states: TripStatus[]) => orders.filter((o) => o.trip && states.includes(o.trip)).length
  return {
    received: orders.length,
    validated: orders.filter((o) => o.complete).length,
    planned: on('Draft', 'Planned', 'Loading', 'Dispatched', 'Completed'),
    finalized: on('Planned', 'Loading', 'Dispatched', 'Completed'),
    dispatched: on('Dispatched', 'Completed'),
    closed: on('Completed'),
  }
}

/** One trip in the reports, as the pack needs it. */
export interface PackTrip extends Timed {
  name: string
  movement_date: string
  jobs: number
  jobs_delivered: number
  jobs_partial: number
  jobs_failed: number
  stops: number
  stops_done: number
  volume_utilization: number
  weight_utilization: number
  planned_distance_km: number
  actual_distance_km?: number
  delay_reason?: string
}
export interface PackPeriod {
  /** `YYYY-MM-DD`, or `YYYY-MM` when the period is grouped by month. */
  key: string
  trips: number
  jobs: number
  delivered: number
  stops: number
  volume: number
  weight: number
  onTime: number | null
}
export interface Pack<T extends PackTrip> {
  trips: number
  closed: number
  jobs: number
  delivered: number
  partial: number
  failed: number
  stops: number
  stopsDone: number
  onTime: number | null
  volume: number
  weight: number
  /** Closed trips only, so both distances cover the same trips. */
  plannedKm: number
  actualKm: number
  periods: PackPeriod[]
  /** Most frequent reason first. `share` is cumulative. */
  delays: { reason: string | null; trips: number; minutes: number; share: number }[]
  over: T[]
}
/** Above this many days the trends are drawn by month. */
const MAX_DAYS = 62

export function kpiPack<T extends PackTrip>(rows: readonly T[], threshold: number): Pack<T> {
  const dates = rows.map((x) => x.movement_date).sort()
  const span = dates.length ? minutesBetween(dates[0]!, dates.at(-1)!) / 1440 : 0
  const length = span > MAX_DAYS ? 7 : 10
  const periods = [...Map.groupBy(rows, (x) => x.movement_date.slice(0, length))]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, list]): PackPeriod => ({
      key, trips: list.length, jobs: sum(list, (x) => x.jobs), delivered: sum(list, (x) => x.jobs_delivered), stops: sum(list, (x) => x.stops),
      volume: mean(list.map((x) => x.volume_utilization)), weight: mean(list.map((x) => x.weight_utilization)), onTime: onTimeRate(list, threshold),
    }))
  const late = rows.filter((x) => isLate(lateness(x) ?? 0, threshold))
  const delays = [...Map.groupBy(late, (x) => x.delay_reason ?? null)]
    .map(([reason, list]) => ({ reason, trips: list.length, minutes: sum(list, (x) => lateness(x)!), share: 0 }))
    .sort((a, b) => b.trips - a.trips || b.minutes - a.minutes)
  let running = 0
  for (const d of delays) d.share = (running += d.trips) / late.length
  const closed = rows.filter((x) => x.status === 'Completed')
  const measured = closed.filter((x) => x.actual_distance_km != null)
  return {
    trips: rows.length, closed: closed.length, jobs: sum(rows, (x) => x.jobs), delivered: sum(rows, (x) => x.jobs_delivered), partial: sum(rows, (x) => x.jobs_partial), failed: sum(rows, (x) => x.jobs_failed),
    stops: sum(rows, (x) => x.stops), stopsDone: sum(rows, (x) => x.stops_done), onTime: onTimeRate(rows, threshold), volume: mean(rows.map((x) => x.volume_utilization)), weight: mean(rows.map((x) => x.weight_utilization)),
    plannedKm: sum(measured, (x) => x.planned_distance_km), actualKm: sum(measured, (x) => x.actual_distance_km!), periods, delays,
    over: rows.filter((x) => isOverCapacity(x.volume_utilization, x.weight_utilization)),
  }
}
