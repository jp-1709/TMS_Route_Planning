import type { CargoType } from '@/services/types'
import { addDays, minutesBetween } from '@/lib/time'
import type { StopOutcome } from '@/services/types'

/** The rules of a running trip. The forms and the mock server both use them, so both give the same answer. */
export interface LoadSource {
  outlet: string
  name: string
  lines: { code: string; description: string; cargo: CargoType; qty: number }[]
}
export interface LoadLine {
  /** Stays the same when orders are added elsewhere, so check marks survive. */
  key: string
  code: string
  description: string
  cargo: CargoType
  qty: number
}
export interface LoadStop {
  outlet: string
  name: string
  /** Position in the delivery order, from 1. */
  stop: number
  groups: { cargo: CargoType; lines: LoadLine[] }[]
  keys: string[]
}
/** Last stop first, because what is loaded first comes off last. Equal items of one stop are added up. */
export function loadList(stops: readonly LoadSource[]): LoadStop[] {
  return stops
    .map((s, i): LoadStop => {
      const lines = new Map<string, LoadLine>()
      for (const l of s.lines) {
        const key = `${s.outlet}|${l.cargo}|${l.code}`
        const had = lines.get(key)
        if (had) had.qty += l.qty
        else lines.set(key, { key, ...l })
      }
      const groups = [...Map.groupBy(lines.values(), (l) => l.cargo)].map(([cargo, list]) => ({ cargo, lines: list.sort((a, b) => a.code.localeCompare(b.code)) })).sort((a, b) => a.cargo.localeCompare(b.cargo))
      return { outlet: s.outlet, name: s.name, stop: i + 1, groups, keys: [...lines.keys()] }
    })
    .reverse()
}

export function outcomeOf(ordered: number, delivered: number): StopOutcome {
  return delivered >= ordered ? 'Delivered' : delivered > 0 ? 'Partial' : 'Failed'
}

export interface Planned {
  planned_start: string
  planned_end: string
}
/** Minutes the trip took longer than planned. Negative when it was faster. */
export const overrun = (trip: Planned, start: string, end: string) => minutesBetween(start, end) - minutesBetween(trip.planned_start, trip.planned_end)
export const isLate = (minutes: number, threshold: number) => minutes > threshold

/** `1h 28m`. The sign is left to the caller's wording. */
export function durationText(minutes: number) {
  const m = Math.abs(Math.round(minutes))
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

/** A clock time as a full timestamp. A time before `after` belongs to the next day. */
export function timeAfter(time: string, after: string): string {
  const day = after.slice(0, 10)
  const same = `${day} ${time}:00`
  return same < `${after.slice(0, 16)}:00` ? `${addDays(day, 1)} ${time}:00` : same
}

type Errors = Record<string, string>
const reading = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0

export function dispatchErrors(d: { actual_start?: string; start_odometer?: number | null }): Errors {
  const e: Errors = {}
  if (!d.actual_start) e.actual_start = 'Enter the start time.'
  if (d.start_odometer == null) e.start_odometer = 'The start odometer is required.'
  else if (!reading(d.start_odometer)) e.start_odometer = 'Enter whole kilometres.'
  return e
}

export function stopErrors(s: { actual_arrival?: string; actual_departure?: string; note?: string }, start: string, ordered: number, delivered: number): Errors {
  const e: Errors = {}
  if (!s.actual_arrival) e.actual_arrival = 'Enter the arrival time.'
  else if (s.actual_arrival < start) e.actual_arrival = 'The trip had not started yet.'
  if (!s.actual_departure) e.actual_departure = 'Enter the departure time.'
  else if (s.actual_arrival && s.actual_departure < s.actual_arrival) e.actual_departure = 'Departure is before arrival.'
  if (delivered < ordered && !s.note?.trim()) e.note = 'Write down why not everything was delivered.'
  return e
}

export function closeErrors(
  c: { actual_end?: string; end_odometer?: number | null; delay_reason?: string; delay_note?: string },
  trip: Planned & { actual_start?: string; start_odometer?: number; stops: readonly { actual_departure?: string; outcome?: StopOutcome }[] },
  rules: { threshold: number; reasons: readonly string[] },
): Errors {
  const e: Errors = {}
  const open = trip.stops.filter((s) => !s.outcome).length
  if (open) e.stops = open === 1 ? 'One stop has no result yet.' : `${open} stops have no result yet.`
  const last = trip.stops.map((s) => s.actual_departure ?? '').sort().at(-1)
  if (!c.actual_end) e.actual_end = 'Enter the end time.'
  else if (last && c.actual_end < last) e.actual_end = 'The trip cannot end before it left the last stop.'
  if (c.end_odometer == null) e.end_odometer = 'The end odometer is required.'
  else if (!reading(c.end_odometer)) e.end_odometer = 'Enter whole kilometres.'
  else if (c.end_odometer < (trip.start_odometer ?? 0)) e.end_odometer = `Must be at least the start reading, ${trip.start_odometer}.`
  if (c.actual_end && trip.actual_start && isLate(overrun(trip, trip.actual_start, c.actual_end), rules.threshold)) {
    if (!c.delay_reason || !rules.reasons.includes(c.delay_reason)) e.delay_reason = 'This trip is late. Choose the reason.'
    else if (c.delay_reason === 'Other' && !c.delay_note?.trim()) e.delay_note = 'Describe the reason.'
  }
  return e
}
