import { beforeEach, describe, expect, it } from 'vitest'
import { kpiPack, lateness, onTimeRate, orderFlow, recordIncomplete, type PackTrip } from '@/domain/report'
import { pickColumns, REPORT_COLUMNS, sortTrips, STANDARD } from '@/features/reports/columns'
import { kpiHtml, tripListHtml } from '@/features/reports/report-print'
import { packSheets } from '@/features/reports/pack-sheets'
import { api, setTransport } from '@/services/api'
import { createMockTransport } from '@/services/mockTransport'

const trip = (over: Partial<PackTrip> = {}): PackTrip => ({
  name: 'T1', movement_date: '2026-12-01', status: 'Completed', planned_start: '2026-12-01 06:30:00', planned_end: '2026-12-01 14:30:00', actual_start: '2026-12-01 06:30:00', actual_end: '2026-12-01 14:45:00',
  jobs: 10, jobs_delivered: 9, jobs_partial: 1, jobs_failed: 0, stops: 5, stops_done: 5, volume_utilization: 0.8, weight_utilization: 0.6, planned_distance_km: 100, actual_distance_km: 110, ...over,
})
const late = (minutes: number, reason?: string, over: Partial<PackTrip> = {}) => trip({ actual_end: `2026-12-01 ${String(14 + Math.floor((30 + minutes) / 60)).padStart(2, '0')}:${String((30 + minutes) % 60).padStart(2, '0')}:00`, delay_reason: reason, ...over })

describe('report rules', () => {
  it('counts a trip as on time up to the limit, and open trips not at all', () => {
    expect(lateness(trip())).toBe(15)
    expect(onTimeRate([trip(), late(16, 'Traffic'), trip({ status: 'Dispatched', actual_end: undefined })], 15)).toBe(0.5)
    expect(onTimeRate([trip({ status: 'Planned' })], 15)).toBeNull()
  })
  it('ranks delay reasons and adds up their share', () => {
    const p = kpiPack([late(20, 'Traffic'), late(30, 'Traffic'), late(60, 'Weather'), late(40), trip()], 15)
    expect(p.delays.map((d) => [d.reason, d.trips, d.minutes, d.share])).toEqual([['Traffic', 2, 50, 0.5], ['Weather', 1, 60, 0.75], [null, 1, 40, 1]])
  })
  it('compares distances only for trips that have both', () => {
    const p = kpiPack([trip(), trip({ status: 'Dispatched', actual_end: undefined, actual_distance_km: undefined })], 15)
    expect([p.trips, p.closed, p.plannedKm, p.actualKm]).toEqual([2, 1, 100, 110])
  })
  it('lists trips above 100% and leaves exactly full ones out', () => {
    expect(kpiPack([trip({ volume_utilization: 1 }), trip({ name: 'T2', weight_utilization: 1.1875 })], 15).over.map((x) => x.name)).toEqual(['T2'])
  })
  it('groups by day, and by month over long periods', () => {
    expect(kpiPack([trip(), trip({ movement_date: '2026-12-03' })], 15).periods.map((d) => d.key)).toEqual(['2026-12-01', '2026-12-03'])
    expect(kpiPack([trip(), trip({ movement_date: '2026-09-03' })], 15).periods.map((d) => d.key)).toEqual(['2026-09', '2026-12'])
    expect(kpiPack([], 15)).toMatchObject({ trips: 0, volume: 0, onTime: null, periods: [], delays: [] })
  })
  it('finds closed trips without an odometer reading or a delay reason', () => {
    const ok = { start_odometer: 1, end_odometer: 2 }
    expect(recordIncomplete({ ...trip(), ...ok }, 15)).toBe(false)
    expect(recordIncomplete({ ...trip(), start_odometer: 1 }, 15)).toBe(true)
    expect(recordIncomplete({ ...late(20), ...ok }, 15)).toBe(true)
  })
  it('follows orders through the day', () => {
    expect(orderFlow([{ status: 'Pending', complete: false, trip: null }, { status: 'Pending', complete: true, trip: 'Draft' }, { status: 'Completed', complete: true, trip: 'Completed' }])).toEqual({ received: 3, validated: 2, planned: 2, finalized: 1, dispatched: 1, closed: 1 })
  })
})

describe('reports on the mock server', () => {
  beforeEach(() => setTransport(createMockTransport({ latency: 0 })))
  const month = { from: '2026-12-01', to: '2026-12-31' }
  it('gives the Control Tower the demo day', async () => {
    const d = await api.reports.day('2026-12-23')
    expect(d.kpi).toMatchObject({ plannedOrders: 119, trips: 4, stops: 33, onTimeRate: null })
    expect(d.flow).toMatchObject({ planned: 119, finalized: 0 })
  })
  it('leaves drafts out and agrees with the trip screens', async () => {
    const rows = await api.reports.trips(month)
    expect(rows.some((x) => x.name === 'T001303')).toBe(false)
    const x = rows[0]!
    const t = await api.trips.get(x.name)
    expect([x.jobs, x.qty, x.stops]).toEqual([t.stops.reduce((n, s) => n + s.orders.length, 0), t.stops.reduce((n, s) => n + s.qty, 0), t.stops.length])
    expect(rows.filter((r) => r.volume_utilization > 1 || r.weight_utilization > 1).every((r) => r.override_reason)).toBe(true)
  })
  it('filters by vehicle, driver and brand', async () => {
    const all = await api.reports.trips(month)
    const vehicle = await api.reports.trips({ ...month, vehicle: ['4620YM'] })
    expect(vehicle.length).toBe(all.filter((x) => x.vehicle === '4620YM').length)
    const ph = await api.reports.trips({ ...month, brand: ['PH'] })
    expect(ph.length).toBeGreaterThan(0)
    expect(ph.every((x) => x.locations.some((l) => l.startsWith('Pizza Hut')))).toBe(true)
    expect(await api.reports.trips({ ...month, customer: 'nobody' })).toEqual([])
  })
  it('reports an unapproved overload and an unfinished draft as topics', async () => {
    const list = await api.workspace.attention()
    expect(list.find((x) => x.kind === 'draft_plan')).toMatchObject({ label: 'ILSKFC23122026' })
    expect(list.some((x) => x.kind === 'over_capacity')).toBe(false)
  })
  it('has every column of the brief once, in a set that can be changed', async () => {
    expect(STANDARD).toHaveLength(27)
    expect(new Set(REPORT_COLUMNS.map((c) => c.id)).size).toBe(REPORT_COLUMNS.length)
    expect(pickColumns(['weight', 'gone', 'trip', 'trip']).map((c) => c.id)).toEqual(['weight', 'trip'])
    expect(pickColumns(['gone'])).toHaveLength(27)
    const rows = await api.reports.trips(month)
    const sorted = sortTrips(rows, '-variance').map((x) => lateness(x))
    expect(sorted[0]).toBeGreaterThan(15)
    expect(sorted.at(-1)).toBeNull()
  })
  it('exports typed values and escapes what is printed', async () => {
    const rows = (await api.reports.trips(month)).map((x) => ({ ...x, driver_name: '<b>x</b>' }))
    const pack = kpiPack(rows, 15)
    const sheets = packSheets(pack, rows, 15, 'Dec')
    expect(new Set(sheets.map((s) => s.sheet)).size).toBe(5)
    const list = sheets.at(-1)!
    expect(typeof list.rows[0]![list.columns.findIndex((c) => c.header === 'Volume utilization %')]).toBe('number')
    expect(tripListHtml(rows, pickColumns(undefined), 'Dec')).not.toContain('<b>x</b>')
    expect(kpiHtml(pack, 15, 'Dec')).toContain('T001261')
  })
})
