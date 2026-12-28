import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateRoute, lostJobs, moveJobs, moveStop, optimizeStops, toggleLock, tripJobs, type Layout, type PlanContext, type Truck } from '@/domain/planning'
import { generatePlan } from '@/domain/planning-engine'
import { api, setTransport } from '@/services/api'
import { ApiError, ConflictError } from '@/services/errors'
import type { BoardModel } from '@/services/models'
import { createMockTransport } from '@/services/mockTransport'

const rules = { fillRatio: 0.95, averageSpeedKmh: 60, maxJobsPerTrip: 45, overnight: false, driverShiftStart: '06:30', driverShiftEnd: '18:30', addressWindowStart: '07:00', addressWindowEnd: '18:00', fixedMinutesPerStop: 18, variableMinutesPerUnit: 0.1 }
const truck = (id: string, o: Partial<Truck> = {}): Truck => ({ id, type: 'T', cbm: 10, kg: 5000, permits: [], cargo: ['Frozen', 'Dry'], shiftStart: '06:30', shiftEnd: '18:30', overnight: false, driver: id, driverName: id, ...o })
const context = (outlets: [string, number, number, Partial<{ permit: string }>?][], jobs: [string, string, number, ('Frozen' | 'Chiller')?][]): PlanContext => ({
  origin: { lat: 23.68, lng: 57.89 }, rules,
  places: new Map(outlets.map(([id, lat, lng, o]) => [id, { id, name: id, region: 'R', lat, lng, ...o }])),
  jobs: new Map(jobs.map(([id, outlet, cbm, cargo = 'Frozen']) => [id, { id, reference: id, outlet, cbm, kg: 100, qty: 10, lines: 2, cargo: [cargo] }])),
})
const line = context([['A', 23.6, 58.0], ['B', 23.6, 58.2], ['C', 23.6, 58.4], ['D', 23.6, 58.6]], [['a1', 'A', 3], ['a2', 'A', 2], ['b1', 'B', 3], ['c1', 'C', 3], ['d1', 'D', 3]])
const all = [...line.jobs.keys()]
const complete = (l: Layout, ids = all) => expect(lostJobs(ids, l)).toEqual({ missing: [], unexpected: [] })

describe('routes', () => {
  it('waits for the window, adds processing time and returns to the warehouse', () => {
    const r = evaluateRoute(line, truck('T'), [{ outlet: 'A', jobs: ['a1', 'a2'] }])
    expect(r.start).toBe(390)
    expect(r.stops[0]!.arrival).toBeGreaterThanOrEqual(420)
    expect(r.stops[0]!.departure - r.stops[0]!.arrival).toBeCloseTo(18 + 20 * 0.1)
    expect(r).toMatchObject({ jobs: 2, lines: 4, qty: 20, cbm: 5, volume: 0.5, issues: [] })
  })
  it('separates overloads, breaches and warnings', () => {
    const codes = (t: Truck, jobs = all) => evaluateRoute(line, t, jobs.map((j) => ({ outlet: line.jobs.get(j)!.outlet, jobs: [j] }))).issues.map((i) => `${i.level} ${i.code}`)
    expect(codes(truck('T'))).toEqual(['over volume'])
    expect(codes(truck('T', { kg: 50 }), ['a1'])).toEqual(['over weight'])
    expect(codes(truck('T', { cargo: ['Dry'] }), ['a1'])).toEqual(['block temperature'])
    expect(codes(truck('T', { shiftEnd: '07:00' }), ['a1'])).toEqual(['warn shift'])
  })
  it('optimizes free stops and leaves locked ones in place', () => {
    const stops = ['D', 'A', 'C', 'B'].map((outlet) => ({ outlet, jobs: [`${outlet.toLowerCase()}1`] }))
    const free = optimizeStops(line, stops).map((s) => s.outlet).join('')
    expect(['ABCD', 'DCBA']).toContain(free)
    const locked = optimizeStops(line, stops.map((s, i) => ({ ...s, locked: i === 0 })))
    expect(locked[0]!.outlet).toBe('D')
    expect(locked.map((s) => s.outlet).slice(1).join('')).toBe('CBA')
  })
})

describe('moving jobs', () => {
  const start: Layout = { trips: [{ vehicle: 'T1', stops: [{ outlet: 'A', jobs: ['a1', 'a2'] }, { outlet: 'B', jobs: ['b1'] }], override: { reason: 'x', by: 'y' } }, { vehicle: 'T2', stops: [{ outlet: 'C', jobs: ['c1'] }] }], unassigned: [{ job: 'd1', code: 'capacity', detail: '' }] }
  it('joins the stop of the same outlet, removes empty stops and trips, and ends overrides', () => {
    let l = moveJobs(line, start, ['a2'], 'T2')
    complete(l)
    expect(l.trips[0]!.override).toBeUndefined()
    l = moveJobs(line, l, ['a1'], 'T2')
    expect(l.trips[1]!.stops.find((s) => s.outlet === 'A')!.jobs).toEqual(['a2', 'a1'])
    l = moveJobs(line, l, ['b1'], null)
    expect(l.trips.map((x) => x.vehicle)).toEqual(['T2'])
    complete(l)
  })
  it('opens a trip on an unused vehicle and keeps untouched trips identical', () => {
    const l = moveJobs(line, start, ['d1'], 'T3')
    expect(l.trips[0]).toBe(start.trips[0])
    expect(l.trips[2]).toMatchObject({ vehicle: 'T3', stops: [{ outlet: 'D', jobs: ['d1'] }] })
    expect(moveJobs(line, l, ['d1'], 'T3')).toBe(l)
  })
  it('reorders and locks stops', () => {
    expect(moveStop(start, 'T1', 0, 1).trips[0]!.stops.map((s) => s.outlet)).toEqual(['B', 'A'])
    expect(moveStop(start, 'T1', 0, 5)).toBe(start)
    expect(toggleLock(start, 'T1', 1).trips[0]!.stops[1]!.locked).toBe(true)
  })
})

describe('engine', () => {
  it('names the reason for each job it leaves out', () => {
    const ctx = context([['A', 23.6, 58.0], ['P', 23.5, 58.0, { permit: 'SUR' }], ['X', NaN, 58]], [['big', 'A', 9.8], ['ok', 'A', 4], ['permit', 'P', 1], ['cold', 'A', 1, 'Chiller']])
    ctx.jobs.get('ok')
    const l = generatePlan(ctx, [truck('T'), truck('B', { blocked: 'In maintenance' })])
    complete(l, [...ctx.jobs.keys()])
    expect(Object.fromEntries(l.unassigned.map((u) => [u.job, u.code]))).toEqual({ big: 'capacity', permit: 'permit', cold: 'temperature' })
    expect(l.trips.map((x) => [x.vehicle, tripJobs(x)])).toEqual([['T', ['ok']]])
  })
})

describe('plan service', () => {
  let board: BoardModel
  const code = async (p: Promise<unknown>) => ((await p.then(() => null, (e: unknown) => e)) as ApiError | null)?.message
  beforeEach(async () => {
    setTransport(createMockTransport({ latency: 0 }))
    board = await api.planning.board((await api.plans.drafts())[0]!.id)
  })
  const balanced = (b: BoardModel) => complete(b.layout, b.selected)

  it('opens the demo plan as described', () => {
    expect(board.layout.trips.map((x) => [tripJobs(x).length, x.stops.length])).toEqual([[40, 10], [12, 5], [34, 8], [33, 10]])
    expect(board.layout.unassigned).toHaveLength(5)
    balanced(board)
    for (const x of board.layout.trips) expect(evaluateRoute(board.ctx, board.trucks.find((k) => k.id === x.vehicle)!, x.stops).issues).toEqual([])
  })

  it('generates a plan within every limit', async () => {
    const b = await api.planning.generate(board)
    balanced(b)
    expect(b.layout.unassigned.length).toBeLessThanOrEqual(6)
    expect(new Set(b.layout.unassigned.map((u) => u.code))).toEqual(new Set(['permit', 'temperature', 'no_coordinates', 'capacity']))
    for (const x of b.layout.trips) expect(evaluateRoute(b.ctx, b.trucks.find((k) => k.id === x.vehicle)!, x.stops).issues).toEqual([])
  })

  it('blocks finalize over capacity until an authorized reason is given, and drops it when the load changes', async () => {
    const [big, , , east] = board.layout.trips
    let b = await api.planning.save(board, moveJobs(board.ctx, board.layout, tripJobs(big!).slice(0, 22), east!.vehicle))
    expect(await code(api.planning.finalize(b))).toMatch(/over capacity/)
    expect(await code(api.planning.override(b, east!.vehicle, ' '))).toMatch(/reason/)
    b = await api.planning.override(b, east!.vehicle, 'Floor loaded')
    expect(b.layout.trips.find((x) => x.vehicle === east!.vehicle)!.override).toMatchObject({ reason: 'Floor loaded' })
    const changed = await api.planning.save(b, moveJobs(b.ctx, b.layout, [tripJobs(east!)[0]!], null))
    expect(changed.layout.trips.find((x) => x.vehicle === east!.vehicle)!.override).toBeUndefined()
  })

  it('finalizes, locks, reopens with a reason and cancels', async () => {
    let b = await api.planning.finalize(board)
    expect(b.status).toBe('Finalized')
    const job = tripJobs(b.layout.trips[0]!)[0]!
    expect((await api.orders.get(job)).status).toBe('Scheduled')
    expect((await api.orders.get(b.layout.unassigned[0]!.job)).status).toBe('Pending')
    expect(await code(api.planning.save(b, b.layout))).toMatch(/locked/)
    expect(await code(api.planning.reopen(b, ''))).toMatch(/reason/)
    b = await api.planning.reopen(b, 'Late order')
    expect(b.status).toBe('Draft')
    expect((await api.orders.get(job)).status).toBe('Pending')
    b = await api.planning.cancel(b, 'Wrong date')
    expect((await api.orders.get(job)).plan).toBeNull()
  })

  it('refuses lost jobs, forbidden trucks and old copies', async () => {
    expect(await code(api.planning.save(board, { ...board.layout, unassigned: [] }))).toMatch(/missing/)
    const permit = board.layout.unassigned.find((u) => u.code === 'permit')!
    expect(await code(api.planning.save(board, moveJobs(board.ctx, board.layout, [permit.job], board.trucks[0]!.id)))).toMatch(/permit/)
    await api.planning.save(board, moveStop(board.layout, board.trucks[0]!.id, 0, 1))
    await expect(api.planning.save(board, board.layout)).rejects.toBeInstanceOf(ConflictError)
  })

  it('keeps the trip number when a removed trip is undone', async () => {
    const [first] = board.layout.trips
    const b = await api.planning.save(board, moveJobs(board.ctx, board.layout, tripJobs(first!), null))
    expect(b.layout.trips).toHaveLength(3)
    const back = await api.planning.save(b, board.layout)
    expect(back.layout.trips.find((x) => x.vehicle === first!.vehicle)!.name).toBe(first!.name)
  })

  it('creates a plan from free jobs only and refuses busy or blocked vehicles', async () => {
    const customer = 'QSR-OMAN'
    const jobs = (await api.planning.jobs('2026-12-23', customer)).map((j) => j.id)
    expect(jobs).toHaveLength(6)
    const fleet = await api.planning.fleet('2026-12-23', customer)
    expect(Object.keys(fleet.busy.vehicles)).toHaveLength(5)
    const input = { name: 'ILSTEST', customer, warehouse: 'ILS Barka DC', date: '2026-12-23', template: 'QSR daily delivery', rules: board.ctx.rules, jobs }
    expect(await code(api.planning.create({ ...input, fleet: [{ vehicle: '4620YM', driver: 'DRV-005' }] }))).toMatch(/4620YM.*on plan/)
    expect(await code(api.planning.create({ ...input, fleet: [{ vehicle: '7815BK', driver: 'DRV-010' }] }))).toMatch(/maintenance/)
    const id = await api.planning.create({ ...input, fleet: [{ vehicle: '1765YM', driver: 'DRV-001' }] })
    const b = await api.planning.generate(await api.planning.board(id))
    balanced(b)
    expect(await api.planning.jobs('2026-12-23', customer)).toEqual([])
    // What a locked plan left behind is offered again.
    const done = await api.planning.finalize(board)
    expect((await api.planning.jobs('2026-12-23', customer)).map((j) => j.leftOver)).toEqual(done.layout.unassigned.map(() => done.name))
  })
})
