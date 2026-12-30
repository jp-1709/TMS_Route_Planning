import { toSheet, type SheetData, type SheetValue } from '@/lib/spreadsheet'
import { minutesBetween } from '@/lib/time'
import type { ReportTrip } from '@/services/models'

/*
 * The client's two report layouts, with their own headers and number formats. Headers are not translated:
 * the files are compared column by column with the ones FERO produced.
 * In their files a trip starts when loading starts, not when the truck leaves.
 */
const started = (x: ReportTrip) => x.loading_started_at ?? x.actual_start
const between = (from?: string, to?: string) => (from && to ? minutesBetween(from, to) : null)
const stamp = (v?: string) => v?.slice(0, 19) ?? null
const fixed = (n: number | null | undefined, unit: string) => (n == null ? null : `${n.toFixed(2)} ${unit}`)
const hours = (m: number | null) => (m === null ? null : `${Math.floor(m / 60)} Hours ${(m % 60).toFixed(2)} Minutes`)
const short = (m: number | null) => (m === null ? null : `${Math.floor(m / 60)} Hours ${m % 60} Mins`)
const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : null)
const list = (v: string[]) => v.join(', ') || null
const unique = (v: string[]) => [...new Set(v)]
/** Minutes the truck finished after its planned end. */
const delay = (x: ReportTrip) => between(x.planned_end, x.actual_end)

type Column = [string, (x: ReportTrip) => SheetValue]
const TRIP_LIST: Column[] = [
  ['Trip Number', (x) => x.name], ['Movement Date', (x) => x.movement_date], ['Status', (x) => x.status],
  ['Customers', (x) => list(unique(x.locations))], ['Job Numbers', (x) => list(x.order_numbers)], ['Order Numbers', (x) => list(x.order_numbers)], ['Order Reference Numbers', (x) => list(x.references)],
  ['Total Trip Items', (x) => x.items], ['Total Trip Jobs', (x) => x.jobs], ['Total Quantity', (x) => x.qty],
  ['Driver', (x) => x.driver_name], ['Driver Employee ID', (x) => x.employee_id || null], ['Vehicle', (x) => x.vehicle],
  ['Vehicle Weight', (x) => fixed(x.payload_kg, 'KG')], ['Total Weight', (x) => fixed(x.total_weight_kg, 'KG')], ['Weight Utilization', (x) => fixed(percent(x.total_weight_kg, x.payload_kg), '%')],
  ['Vehicle Volume', (x) => fixed(x.capacity_cbm, 'CBM')], ['Total Volume', (x) => fixed(x.total_cbm, 'CBM')], ['Volume Utilization', (x) => fixed(percent(x.total_cbm, x.capacity_cbm), '%')],
  ['Estimated Start Datetime', (x) => stamp(x.planned_start)], ['Estimated End Datetime', (x) => stamp(x.planned_end)], ['Actual Start Datetime', (x) => stamp(started(x))], ['Actual End Datetime', (x) => stamp(x.actual_end)],
  ['Start Odometer Reading', (x) => x.start_odometer ?? null], ['End Odometer Reading', (x) => x.end_odometer ?? null],
  ['Planned Total Distance', (x) => (x.planned_distance_km ? x.planned_distance_km.toFixed(2) : null)], ['Actual Distance Travelled', (x) => x.actual_distance_km ?? null],
  ['Planned Total Duration', (x) => hours(between(x.planned_start, x.planned_end))], ['Actual Duration', (x) => hours(between(started(x), x.actual_end))],
  // Their count is the warehouse, the outlets and the way back.
  ['Total Stop Count', (x) => x.stops + 2], ['Source Stop Count', () => 1], ['Destination Stop Count', (x) => x.stops],
  ['Source Processing Start Time', (x) => stamp(x.loading_started_at)], ['Source Processing End Time', (x) => (x.loading_started_at ? stamp(x.actual_start) : null)],
  ['Total Source Processing Time', (x) => short(between(x.loading_started_at, x.actual_start))],
  ['Total Destination Processing Time', (x) => (x.actual_end ? short(x.unloading_minutes) : null)],
  ['Total Traveling Time', (x) => { const out = between(x.actual_start, x.actual_end); return out === null ? null : short(Math.max(0, out - x.unloading_minutes)) }],
  ['Delayed', (x) => { const d = delay(x); return d === null ? null : d > 0 ? 'Yes' : 'No' }], ['Trip Delay', (x) => { const d = delay(x); return d !== null && d > 0 ? short(d) : null }],
  ['Created By', (x) => x.owner || null], ['Created On', (x) => stamp(x.creation)], ['Remarks', (x) => x.delay_note || null], ['Branches', (x) => x.warehouse_name || null], ['Completed By Type', () => null],
]

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
/** One sentence for all trips of a warehouse on a day, as their planners write it, with this trip's delay reason after it. */
export function reasons(rows: ReportTrip[]) {
  const days = Map.groupBy(rows, (x) => `${x.movement_date} ${x.warehouse_name}`)
  return (x: ReportTrip) => {
    const day = days.get(`${x.movement_date} ${x.warehouse_name}`)!
    const n = day.length
    const cbm = day.reduce((sum, t) => sum + t.total_cbm, 0)
    const outlets = new Set(day.flatMap((t) => t.locations)).size
    const why = `${WORDS[n] ?? n} ${n === 1 ? 'truck was' : 'trucks were'} allocated for delivery to manage the operation of ${cbm.toFixed(2)} cbm, ${outlets} ${outlets === 1 ? 'outlet' : 'outlets'}`
    return x.delay_reason ? `${why}. Delay: ${x.delay_reason}${x.delay_note ? `, ${x.delay_note}` : ''}` : why
  }
}

function kpiColumns(rows: ReportTrip[]): Column[] {
  const reason = reasons(rows)
  const minutes = (x: ReportTrip) => between(started(x), x.actual_end)
  return [
    ['Date', (x) => x.movement_date], ['Branch Name', (x) => x.warehouse_name || null], ['Reference Number', (x) => x.name], ['Trip Date', (x) => x.movement_date], ['Status', (x) => x.status],
    ['Actual Start Time', (x) => stamp(started(x))], ['Actual End Time', (x) => stamp(x.actual_end)], ['Driver', (x) => x.driver_name], ['Vehicle Number', (x) => x.vehicle],
    ['Actual Duration', (x) => hours(minutes(x))], ['Actual Duration (mins)', minutes],
    ['Total Orders', (x) => x.jobs], ['Total Order Items', (x) => x.qty], ['Total Volume (CBM)', (x) => Math.round(x.total_cbm * 1000) / 1000], ['Total Weight (Kg)', (x) => Math.round(x.total_weight_kg * 10) / 10],
    ['Customer Drop Point', (x) => x.stops], ['Warehouse Drop Point', () => 1],
    ['Vehicle Tonnage Utilization %', (x) => percent(x.total_weight_kg, x.payload_kg)], ['Vehicle Volume Utilization %', (x) => percent(x.total_cbm, x.capacity_cbm)],
    ['Truck Utilization (Operational 10HRS)', (x) => { const m = minutes(x); return m === null ? null : percent(m, 600) }], ['Reason', reason],
  ]
}

const sheet = (name: string, columns: Column[], rows: ReportTrip[]): SheetData =>
  toSheet({ sheet: name, columns: columns.map(([header, value]) => ({ header, type: rows.some((x) => typeof value(x) === 'number') ? 'number' : 'text', width: Math.max(14, header.length + 2), value })) }, rows)

/** One workbook with both layouts. */
export const clientSheets = (rows: ReportTrip[]): SheetData[] => [sheet('Trip List Report', TRIP_LIST, rows), sheet('REPORT', kpiColumns(rows), rows)]
