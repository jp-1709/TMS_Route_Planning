import { durationText, isLate } from '@/domain/trip'
import { lateness } from '@/domain/report'
import { t } from '@/i18n'
import { EMPTY, fmtCbm, fmtDate, fmtDateTime, fmtInt, fmtKg, fmtPct } from '@/lib/format'
import type { SheetExport, SheetValue } from '@/lib/spreadsheet'
import { minutesBetween } from '@/lib/time'
import type { ReportTrip } from '@/services/models'

/**
 * Every column the Trip List report can show. Screen, Excel file and print view read this one list.
 * A customer format is a choice and an order of these ids, saved as a view.
 */
export interface ReportColumn {
  id: string
  header: string
  /** Used on screen, where the full header would be cut off. */
  short?: string
  type: 'text' | 'number' | 'date' | 'datetime' | 'duration'
  /** Excel number format. */
  format?: string
  /** Typed value for Excel and for sorting. */
  value: (x: ReportTrip) => SheetValue
  /** Shown on screen and paper. */
  text: (x: ReportTrip) => string
  /** Screen pixels. Excel widths follow from it. */
  width: number
  /** Which columns stay when the screen is narrow. 1 is kept longest. */
  priority: number
  /** Not in the standard set. */
  extra?: true
}
const orDash = <V>(v: V | null | undefined, show: (v: V) => string) => (v == null || v === '' ? EMPTY : show(v))
const actual = (x: ReportTrip) => (x.actual_start && x.actual_end ? minutesBetween(x.actual_start, x.actual_end) : null)
const late = (x: ReportTrip) => lateness(x)

const text = (id: string, header: string, width: number, priority: number, value: (x: ReportTrip) => string | undefined): ReportColumn => ({ id, header, type: 'text', width, priority, value: (x) => value(x) || null, text: (x) => value(x) || EMPTY })
const number = (id: string, header: string, width: number, priority: number, value: (x: ReportTrip) => number | null | undefined, show: (n: number) => string, format = '0'): ReportColumn => ({ id, header, type: 'number', format, width, priority, value: (x) => value(x) ?? null, text: (x) => orDash(value(x), show) })
const time = (id: string, header: string, priority: number, value: (x: ReportTrip) => string | undefined): ReportColumn => ({ id, header, type: 'datetime', width: 158, priority, value: (x) => value(x) ?? null, text: (x) => orDash(value(x), fmtDateTime) })
const span = (id: string, header: string, priority: number, value: (x: ReportTrip) => number | null): ReportColumn => ({ id, header, type: 'duration', width: 110, priority, value, text: (x) => orDash(value(x), durationText) })
const extra = (c: ReportColumn): ReportColumn => ({ ...c, extra: true })
const short = (label: string, c: ReportColumn): ReportColumn => ({ ...c, short: label })
const km = (n: number) => `${fmtInt(Math.round(n))}`

export const REPORT_COLUMNS: ReportColumn[] = [
  text('trip', 'Trip ID', 96, 0, (x) => x.name),
  { id: 'date', header: 'Movement date', type: 'date', width: 118, priority: 1, value: (x) => x.movement_date, text: (x) => fmtDate(x.movement_date) },
  extra(text('status', 'Status', 110, 24, (x) => t(x.status))),
  extra(text('customer', 'Customer', 150, 25, (x) => x.customer_name)),
  short('Delivery locations', text('locations', 'Customer delivery locations', 210, 9, (x) => x.locations.join(', '))),
  short('Items', number('items', 'Total trip items', 90, 15, (x) => x.items, fmtInt)),
  short('Jobs', number('jobs', 'Total trip jobs', 90, 8, (x) => x.jobs, fmtInt)),
  short('Quantity', number('qty', 'Total quantity', 92, 14, (x) => x.qty, fmtInt)),
  extra(number('stops', 'Stops', 80, 26, (x) => x.stops, fmtInt)),
  text('driver', 'Driver', 140, 3, (x) => x.driver_name),
  short('Employee ID', text('employee', 'Driver employee ID', 110, 13, (x) => x.employee_id)),
  text('vehicle', 'Vehicle', 90, 2, (x) => x.vehicle),
  extra(text('type', 'Vehicle type', 160, 27, (x) => x.vehicle_type)),
  short('Payload kg', number('payload', 'Vehicle weight (kg)', 100, 18, (x) => x.payload_kg, fmtInt)),
  short('Load kg', number('weight', 'Total weight (kg)', 100, 16, (x) => x.total_weight_kg, fmtKg, '#,##0.0')),
  short('Weight %', number('weightUse', 'Weight utilization %', 100, 5, (x) => x.weight_utilization, fmtPct, '0.0%')),
  short('Truck m³', number('capacity', 'Vehicle volume (m³)', 100, 19, (x) => x.capacity_cbm, fmtCbm, '0.000')),
  short('Load m³', number('volume', 'Total volume (m³)', 100, 17, (x) => x.total_cbm, fmtCbm, '0.000')),
  short('Volume %', number('volumeUse', 'Volume utilization %', 100, 4, (x) => x.volume_utilization, fmtPct, '0.0%')),
  time('plannedStart', 'Estimated start', 20, (x) => x.planned_start),
  time('plannedEnd', 'Estimated end', 21, (x) => x.planned_end),
  time('actualStart', 'Actual start', 22, (x) => x.actual_start),
  time('actualEnd', 'Actual end', 23, (x) => x.actual_end),
  span('planned', 'Planned duration', 10, (x) => minutesBetween(x.planned_start, x.planned_end)),
  span('actual', 'Actual duration', 11, actual),
  // Minutes, because Excel cannot show a negative time.
  { id: 'variance', header: 'Variance (min)', short: 'Variance', type: 'number', format: '+0;-0;0', width: 100, priority: 6, value: late, text: (x) => orDash(late(x), (m) => (m > 0 ? `+${m}` : m < 0 ? `−${-m}` : '0')) },
  text('reason', 'Delay reason', 140, 7, (x) => x.delay_reason && t(x.delay_reason)),
  extra(text('note', 'Delay note', 180, 28, (x) => x.delay_note)),
  short('Start km', number('startKm', 'Start odometer (km)', 104, 30, (x) => x.start_odometer, fmtInt)),
  short('End km', number('endKm', 'End odometer (km)', 104, 31, (x) => x.end_odometer, fmtInt)),
  short('Actual km', number('actualKm', 'Actual distance (km)', 104, 12, (x) => x.actual_distance_km, km)),
  short('Planned km', number('plannedKm', 'Planned distance (km)', 104, 12.5, (x) => x.planned_distance_km, km, '0.0')),
  extra(text('override', 'Override reason', 220, 29, (x) => x.override_reason)),
]
const BY_ID = new Map(REPORT_COLUMNS.map((c) => [c.id, c]))
export const STANDARD = REPORT_COLUMNS.filter((c) => !c.extra).map((c) => c.id)
/** Unknown ids are dropped, so a saved format survives a column that no longer exists. */
export function pickColumns(ids: readonly string[] | undefined): ReportColumn[] {
  const known = [...new Set(ids)].flatMap((id) => BY_ID.get(id) ?? [])
  return known.length ? known : pickColumns(STANDARD)
}

export const tripListSheet = (columns: ReportColumn[]): Pick<SheetExport<ReportTrip>, 'sheet' | 'columns'> => ({
  sheet: 'Trip List',
  columns: columns.map((c) => ({ header: t(c.header), type: c.type, format: c.format, width: Math.round(c.type === 'datetime' ? 18 : Math.min(40, c.width / 7)), value: c.value })),
})
export const isLateTrip = (x: ReportTrip, threshold: number) => isLate(late(x) ?? 0, threshold)

export function sortTrips(rows: ReportTrip[], sort: string | undefined) {
  const column = BY_ID.get((sort ?? '').replace(/^-/, ''))
  if (!column) return rows
  const dir = sort!.startsWith('-') ? -1 : 1
  return [...rows].sort((a, b) => {
    const [x, y] = [column.value(a), column.value(b)]
    // Empty cells stay at the end in both directions.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return (x < y ? -1 : x > y ? 1 : 0) * dir
  })
}
