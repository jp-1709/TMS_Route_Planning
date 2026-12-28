import { beforeEach, describe, expect, it } from 'vitest'
import { closeErrors, durationText, loadList, outcomeOf, overrun, timeAfter } from '@/domain/trip'
import { api, setTransport } from '@/services/api'
import { createMockTransport } from '@/services/mockTransport'

describe('trip rules', () => {
  const trip = { planned_start: '2026-12-23 06:30:00', planned_end: '2026-12-23 14:39:00', actual_start: '2026-12-23 06:30:00', start_odometer: 100, stops: [{ outcome: 'Delivered' as const, actual_departure: '2026-12-23 13:00:00' }] }
  const rules = { threshold: 15, reasons: ['Traffic', 'Other'] }
  it('measures the example of the brief: planned 8h 9m, actual 9h 37m is 1h 28m late', () => {
    expect(durationText(overrun(trip, trip.actual_start, '2026-12-23 16:07:00'))).toBe('1h 28m')
  })
  it('needs both odometers, and a reason only above the limit', () => {
    expect(Object.keys(closeErrors({ actual_end: '2026-12-23 14:54:00' }, trip, rules))).toEqual(['end_odometer'])
    expect(closeErrors({ actual_end: '2026-12-23 14:54:00', end_odometer: 100 }, trip, rules)).toEqual({})
    expect(Object.keys(closeErrors({ actual_end: '2026-12-23 14:55:00', end_odometer: 99 }, trip, rules))).toEqual(['end_odometer', 'delay_reason'])
    expect(Object.keys(closeErrors({ actual_end: '2026-12-23 14:55:00', end_odometer: 200, delay_reason: 'Other' }, trip, rules))).toEqual(['delay_note'])
  })
  it('reads a time before the start as the next day', () => {
    expect(timeAfter('01:10', '2026-12-31 22:00:00')).toBe('2027-01-01 01:10:00')
    expect(timeAfter('22:00', '2026-12-31 22:00:00')).toBe('2026-12-31 22:00:00')
  })
  it('loads the last stop first and adds up equal items', () => {
    const line = (code: string, qty: number, cargo: 'Frozen' | 'Dry' = 'Frozen') => ({ code, description: '', cargo, qty })
    const list = loadList([{ outlet: 'A', name: 'A', lines: [line('1', 2), line('1', 3)] }, { outlet: 'B', name: 'B', lines: [line('2', 1), line('3', 1, 'Dry')] }])
    expect(list.map((s) => [s.stop, s.groups.map((g) => g.cargo)])).toEqual([[2, ['Dry', 'Frozen']], [1, ['Frozen']]])
    expect(list[1]!.groups[0]!.lines[0]!.qty).toBe(5)
  })
  it('grades a delivery', () => expect([outcomeOf(5, 5), outcomeOf(5, 1), outcomeOf(5, 0)]).toEqual(['Delivered', 'Partial', 'Failed']))
})

describe('trips on the mock server', () => {
  beforeEach(() => setTransport(createMockTransport({ latency: 0 } as never)))
  const planned = async () => (await api.trips.list({ date: '2026-12-24', page: 1, size: 50 })).rows
  it('runs a trip from loading to closed and moves plan and orders along', async () => {
    const [first, second] = await planned()
    let x = await api.trips.startLoading(await api.trips.get(first!.name))
    expect(await api.trips.check(x.name, x.load[0]!.keys, true)).toHaveLength(x.load[0]!.keys.length)
    // The plan cannot be reopened under a truck that is being loaded.
    await expect(api.planning.reopen(await api.planning.board(first!.plan), 'x')).rejects.toThrow(/being loaded/)
    // The same vehicle is still out today.
    const today = (await api.trips.list({ date: '2026-12-22', page: 1, size: 50 })).rows.find((r) => r.vehicle === x.vehicle)
    const go = { actualStart: x.plannedStart, startOdometer: 300_000 }
    if (today) {
      await expect(api.trips.dispatch(x, go)).rejects.toThrow(/Close that trip first/)
      let t = await api.trips.get(today.name)
      for (const s of t.stops.filter((s) => !s.outcome)) t = await api.trips.recordStop(t, { outlet: s.outlet, actualArrival: s.plannedArrival, actualDeparture: s.plannedDeparture, note: '', short: [] })
      t = await api.trips.close(t, { actualEnd: t.plannedEnd, endOdometer: t.startOdometer! + 90 })
      expect(t.actualDistanceKm).toBe(90)
    }
    x = await api.trips.dispatch(x, go)
    expect((await api.planning.board(first!.plan)).status).toBe('Dispatched')
    const [stop] = x.stops
    const order = stop!.orders[0]!
    const short = order.items.map((_, line) => ({ order: order.id, line, qty: 0 }))
    await expect(api.trips.recordStop(x, { outlet: stop!.outlet, actualArrival: stop!.plannedArrival, actualDeparture: stop!.plannedDeparture, note: '', short })).rejects.toMatchObject({ kind: 'validation' })
    x = await api.trips.recordStop(x, { outlet: stop!.outlet, actualArrival: stop!.plannedArrival, actualDeparture: stop!.plannedDeparture, note: 'Refused', short })
    expect((await api.orders.get(order.id)).status).toBe('Failed')
    await expect(api.trips.close(x, { actualEnd: x.plannedEnd, endOdometer: 300_100 })).rejects.toThrow(/no result yet/)
    // Corrected while the trip is open.
    x = await api.trips.recordStop(x, { outlet: stop!.outlet, actualArrival: stop!.plannedArrival, actualDeparture: stop!.plannedDeparture, note: '', short: [] })
    expect((await api.orders.get(order.id)).status).toBe('Completed')

    const other = await api.trips.cancel(await api.trips.get(second!.name), 'Road closed')
    expect(other.status).toBe('Cancelled')
    const board = await api.planning.board(first!.plan)
    expect(board.layout.trips.flatMap((l) => l.stops.flatMap((s) => s.jobs)).length + board.layout.unassigned.length).toBe(board.selected.length)
  })
  it('has seeded trips whose loads were allowed on their trucks', async () => {
    const rows = (await api.trips.list({ page: 1, size: 200 })).rows
    expect(rows.filter((r) => r.volumeUtilization > 1 || r.weightUtilization > 1).every((r) => r.overridden)).toBe(true)
  })
})
