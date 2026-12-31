import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, setTransport } from '@/services/api'
import { evaluateRoute } from '@/domain/planning'
import { ConflictError } from '@/services/errors'
import { createLiveClient, toLiveError } from '@/services/live/client'
import { createLiveTransport } from '@/services/liveTransport'
import { totalsOf } from '@/features/planning/board/totals'

type Row = Record<string, unknown> & { name: string }
const T1 = '2026-12-01 08:00:00.000001'
const T2 = '2026-12-01 09:00:00.000001'
const row = (name: string, more: object = {}): Row => ({ name, owner: 'a@b.c', creation: T1, modified: T1, docstatus: 1, ...more })
const job = (name: string, more: object = {}) => row(name, { job_date: '2026-12-01', planned_pickup: '2026-12-02 06:00:00.5', transport_request: `R-${name}`, customer: 'ACME', company: 'ILS', origin: 'DC', destination: 'OUT', cargo_weight: 1000, cargo_volume: 5, number_of_packages: 10, operational_status: 'Open', ...more })

/** A small Frappe: lists with `=`, `>`, `>=` and `in`, child rows through their parent, and a log of what was asked. */
function site() {
  const tables: Record<string, Row[]> = {
    'Transport Job': [job('J1'), job('J2'), job('J3', { operational_status: 'Completed' }), job('J4', { destination: 'NOWHERE' })],
    'Transport Request': [row('R-J1', { customer_reference: 'PO-1', source_doctype: 'WMS Shipment Order', source_document: 'WSO-1' })],
    'WMS Shipment Order': [row('WSO-1', { operational_status: 'Outbound In Progress' })],
    'Transport Trip': [row('T1', { trip_status: 'In Transit', vehicle: 'V1', driver: 'D1', origin: 'DC', planned_start: '2026-12-02 06:00:00', planned_end: '2026-12-02 10:00:00', allocated_weight: 1000, allocated_volume: 5, route_plan_run: null })],
    'Route Plan Run': [row('P1', { docstatus: 0, plan_date: '2026-12-02', company: 'ILS', status: 'Solved', plan_start: '2026-12-02 06:00:00', depot_location: 'DC' })],
    'Route Plan Type': [],
    Vehicle: [row('V1', { docstatus: 0, tms_active: 1, tms_vehicle_type: 'BOX', tms_maximum_weight: 2000, tms_maximum_volume: 10, tms_current_status: 'Available', tms_last_position_lat: 23.5, tms_last_position_lng: 58, tms_last_position_at: T1 }), row('V2', { docstatus: 0, tms_active: 1, tms_vehicle_type: 'BOX', tms_maximum_weight: 2000, tms_maximum_volume: 10 })],
    'Transport Vehicle Type': [row('BOX', { standard_cost_per_km: 2 })],
    Driver: [row('D1', { full_name: 'Said', status: 'Active', expiry_date: '2030-01-01', tms_shift_start_time: '6:30:00' })],
    'Logistics Location': [row('DC', { active: 1, location_name: 'Barka DC', latitude: 23.6, longitude: 57.9 }), row('OUT', { active: 1, location_name: 'Outlet', latitude: 23.4, longitude: 58.2 }), row('NOWHERE', { active: 1, location_name: 'No place', latitude: 0, longitude: 0 })],
    Item: [row('I1', { is_stock_item: 1, disabled: 0, item_name: 'Box', stock_uom: 'Nos', custom_wms_length: 300, custom_wms_width: 200, custom_wms_height: 100, custom_wms_dimension_uom: 'mm', weight_per_unit: 500, weight_uom: 'Gram' })],
  }
  const lines: Record<string, Row[]> = {
    items: [{ name: 'R-J1', line: 1, item: 'I1', item_description: 'Box', quantity: 10, gross_weight: 1000, volume: 5 }],
    stops: [{ name: 'T1', line: 2, stop_type: 'Delivery', location: 'OUT', transport_job: 'J3', stop_status: 'Completed' }, { name: 'T1', line: 1, stop_type: 'Pickup', location: 'DC', transport_job: 'J3', stop_status: 'Completed' }],
    allocations: [{ name: 'T1', line: 1, transport_job: 'J3', allocation_status: 'Delivered' }],
    jobs: ['J1', 'J2', 'J4'].map((transport_job, i) => ({ name: 'P1', line: i + 1, transport_job })),
    vehicles: [{ name: 'P1', line: 1, vehicle: 'V1', driver: 'D1' }, { name: 'P1', line: 2, vehicle: 'V2', driver: null }],
    results: [['Start', 'DC', null], ['Delivery', 'OUT', 'J1'], ['Delivery', 'OUT', 'J2'], ['End', 'DC', null]].map(([stop_type, location, reference_name], i) => ({ name: 'P1', line: i + 1, vehicle: 'V1', sequence: i + 1, stop_type, location, reference_name, planned_arrival: `2026-12-02 0${7 + i}:00:00`, planned_departure: `2026-12-02 0${7 + i}:15:00`, leg_distance_km: 10 })),
    unassigned: [{ name: 'P1', line: 1, reference_name: 'J4', reason: 'Location NOWHERE has no latitude and longitude' }],
    tms_documents: [],
  }
  const reads: { doctype: string; fields: string[]; filters: [string, string, unknown][] }[] = []
  const writes: [string, string, Record<string, unknown>][] = []
  const deny = new Set<string>()
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const { pathname, searchParams } = new URL(url, 'http://site')
    const send = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
    if (init.method) {
      const body = JSON.parse(init.body as string) as Record<string, unknown>
      expect(init.headers).toMatchObject({ 'X-Frappe-CSRF-Token': 'tok' })
      writes.push([init.method, decodeURIComponent(pathname), body])
      if (pathname.endsWith('commit_orders')) {
        const refs = (body.orders as { reference_number: string }[]).map((o) => o.reference_number)
        if (refs.includes('DOWN')) return send({ exception: 'TimeoutError: too slow' }, 500)
        return send({ message: { created: refs.filter((r) => r !== 'BAD'), failed: refs.filter((r) => r === 'BAD').map((name) => ({ name, message: 'Item X is unknown.' })) } })
      }
      return send({ message: { queued: 0 }, data: { name: 'P2' } })
    }
    if (pathname === '/desk') return send('<script>frappe.csrf_token = "tok";</script>')
    const method = pathname.split('/').at(-1)
    if (method === 'frappe.client.get_time_zone') return send({ message: { time_zone: 'Asia/Muscat' } })
    if (method === 'frappe.auth.get_logged_user') return send({ message: 'a@b.c' })
    if (method === 'quantbit_3pl.quantbit_routing_optimization.api.plan_side') return send({ message: { manage: true, log: [{ at: '2026-12-02 07:00:00', by: 'a@b.c', text: 'Reopened: late order' }] } })
    if (method === 'quantbit_3pl.quantbit_routing_optimization.api.job_details') return send({ message: { transport_job: searchParams.get('job'), weight: 1000 } })
    const q = { doctype: searchParams.get('doctype')!, fields: JSON.parse(searchParams.get('fields')!) as string[], filters: JSON.parse(searchParams.get('filters')!) as [string, string, unknown][] }
    if (deny.has(q.doctype)) return send({ exc_type: 'PermissionError' }, 403)
    reads.push(q)
    const table = q.fields.find((f) => f.includes('.'))?.split('.')[0]
    const keep = (r: Row) => q.filters.every(([k, op, v]) => !(k in r) || (op === 'in' ? (v as unknown[]).includes(r[k]) : op === '=' ? r[k] === v : op === '>' ? (r[k] as number) > (v as number) : op === '<' ? (r[k] as number) < (v as number) : (r[k] as string) >= (v as string)))
    return send({ message: (table ? lines[table]! : tables[q.doctype]!).filter(keep) })
  })
  vi.stubGlobal('fetch', fetch)
  return { tables, lines, reads, writes, deny }
}

let s: ReturnType<typeof site>
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-02T04:00:00Z') })
  s = site()
  setTransport(createLiveTransport())
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  setTransport(null)
})
const all = { tab: 'all', page: 1, size: 50 } as const

it('shows transport jobs as orders, with links and status from trips and plans', async () => {
  const { rows } = await api.orders.list({ ...all, sort: 'id' })
  expect(rows.map((o) => [o.id, o.reference, o.status, o.planId, o.tripId])).toEqual([['J1', 'PO-1', 'Pending', 'P1', null], ['J2', 'J2', 'Pending', 'P1', null], ['J3', 'J3', 'Completed', null, 'T1'], ['J4', 'J4', 'Pending', 'P1', null]])
  expect((await api.orders.get('J1')).items[0]).toMatchObject({ itemCode: 'I1', qty: 10, weightKg: 1000, cbm: 5 })
})
it('takes the cargo type from the items when the job has no temperature class', async () => {
  s.tables.Item!.push(row('I2', { is_stock_item: 1, disabled: 0, item_name: 'Ice', custom_wms_temperature_class: 'FROZEN' }))
  s.lines.items!.push({ name: 'R-J1', line: 2, item: 'I2', item_description: 'Ice', quantity: 1, gross_weight: 1, volume: 1 })
  expect((await api.orders.get('J1')).cargoTypes).toEqual(['Dry', 'Frozen'])
})
it('converts units of items and reads empty coordinates as missing', async () => {
  expect((await api.items.get('I1'))).toMatchObject({ lengthCm: 30, widthCm: 20, heightCm: 10, weightKg: 0.5, cbm: 0.006 })
  expect((await api.resources.outlets.list()).find((o) => o.name === 'NOWHERE')).toMatchObject({ latitude: null, longitude: null })
  expect((await api.resources.drivers.list())[0]).toMatchObject({ shiftStart: '06:30', driverName: 'Said' })
})
it('uses the clock of the site and the last known position of a truck', async () => {
  expect(await api.workspace.session()).toMatchObject({ today: '2026-12-02', now: '2026-12-02 08:00:00', live: true, demo: false })
  const { trips } = await api.reports.day('2026-12-02')
  expect(trips.find((x) => x.name === 'T1')?.position).toMatchObject({ latitude: 23.5, longitude: 58 })
  expect(trips.find((x) => x.name === 'P1/V1')?.position).toBeUndefined()
})
it('shows a trip that belongs to no plan', async () => {
  const trip = await api.trips.get('T1')
  expect(trip).toMatchObject({ status: 'Dispatched', plan: { name: '' }, weightUtilization: 0.5 })
  expect(trip.stops).toMatchObject([{ outlet: 'OUT', outcome: 'Delivered', deliveredQty: 10 }])
})
it('shares requests, then asks only for what changed and the lines of it', async () => {
  await Promise.all([api.orders.list(all), api.trips.list({ page: 1, size: 50 }), api.workspace.attention()])
  const first = s.reads.length
  expect(new Set(s.reads.map((r) => r.doctype + r.fields[1])).size).toBe(first)
  await api.orders.list(all)
  expect(s.reads.length).toBe(first)

  s.reads.length = 0
  Object.assign(s.tables['Transport Trip']![0]!, { modified: T2, trip_status: 'Completed' })
  vi.advanceTimersByTime(5_000)
  expect((await api.trips.get('T1')).status).toBe('Completed')
  expect(s.reads.find((r) => r.doctype === 'Transport Trip')!.filters).toContainEqual(['modified', '>=', T1])
  const lines = s.reads.filter((r) => r.fields.some((f) => f.includes('.')))
  expect(lines.map((r) => [r.doctype, r.filters.at(-1)])).toEqual([['Transport Trip', ['name', 'in', ['T1']]], ['Transport Trip', ['name', 'in', ['T1']]]])

  // Deleted records show up only when everything is read again.
  s.tables['Transport Job']!.splice(0, 1)
  vi.advanceTimersByTime(6 * 60_000)
  expect((await api.orders.list(all)).total).toBe(3)
})
it('keeps every selected job on the board, with the reason of the optimizer', async () => {
  const board = await api.planning.board('P1')
  expect(board.layout.trips).toMatchObject([{ vehicle: 'V1', stops: [{ outlet: 'OUT', jobs: ['J1', 'J2'] }] }])
  expect(board.layout.unassigned).toMatchObject([{ job: 'J4', code: 'no_coordinates' }])
  expect(board.selected).toEqual(['J1', 'J2', 'J4'])
})
it('says so when the account may not see route plans, and still shows orders', async () => {
  s.deny.add('Route Plan Run')
  expect((await api.orders.list(all)).total).toBe(4)
  await expect(api.planning.board('P1')).rejects.toMatchObject({ kind: 'permission' })
})

it('saves only the changed fields, with the timestamp the user saw', async () => {
  await api.resources.outlets.update({ name: 'NOWHERE', modified: T1 }, { outletName: 'No place', latitude: 23.1, longitude: 58.4 })
  expect(s.writes).toEqual([['PUT', '/api/resource/Logistics Location/NOWHERE', { latitude: 23.1, longitude: 58.4, modified: T1 }]])
  s.writes.length = 0
  await api.items.update({ id: 'I1', modified: T1 }, { heightCm: 20, weightKg: 1 })
  expect(s.writes[0]![2]).toEqual({ custom_wms_height: 200, weight_per_unit: 1000, weight_uom: 'Gram', custom_wms_unit_volume: 0.012, modified: T1 })
})
const order = (reference: string) => ({ reference, outlet: 'OUT', date: '2026-12-03', category: 'Delivery' as const, service: '', source: 'DC', addressType: '', remarks: '', lines: [{ item: 'I1', qty: 2 }] })
it('imports in small blocks and keeps what was saved when a later block fails', async () => {
  const names = Array.from({ length: 12 }, (_, i) => `R${i}`)
  const ok = await api.imports.commit('XLS-1', 'a.xlsx', [...names, 'BAD'].map(order))
  expect(ok).toEqual({ created: names, failed: [{ name: 'BAD', message: 'Item X is unknown.' }], waiting: [] })
  expect(s.writes.map(([, path, body]) => [path, (body.orders as unknown[]).length])).toEqual([['/api/method/quantbit_3pl.ils_tms.order_import.commit_orders', 10], ['/api/method/quantbit_3pl.ils_tms.order_import.commit_orders', 3]])
  const half = await api.imports.commit('XLS-2', 'a.xlsx', [...names.slice(0, 10), 'DOWN', 'LATER'].map(order))
  expect([half.created.length, half.failed.map((f) => f.name)]).toEqual([10, ['DOWN', 'LATER']])
  await expect(api.imports.commit('XLS-3', 'a.xlsx', [order('DOWN')])).rejects.toMatchObject({ kind: 'server' })
})
it('shows how far the warehouse is with an order', async () => {
  expect(await api.orders.get('J1')).toMatchObject({ warehouseOrder: 'WSO-1', warehouseStatus: 'Outbound In Progress' })
  expect((await api.orders.get('J2')).warehouseStatus).toBe('')
})
it('refuses what ERPNext cannot take yet and sends nothing', async () => {
  await expect(api.resources.vehicles.update({ name: 'V1', modified: T1 }, { payloadT: 3, status: 'Maintenance' })).rejects.toMatchObject({ kind: 'validation', fields: { status: expect.any(String) as string } })
  await expect(api.orders.cancel([{ id: 'J1', modified: T1 }], 'x')).rejects.toMatchObject({ kind: 'validation' })
  expect(s.writes).toEqual([])
})
it('sends the steps of a trip to ERPNext', async () => {
  await api.trips.startLoading({ name: 'T1', modified: T1 })
  await api.trips.cancel({ name: 'T1', modified: T1 }, 'Truck not needed')
  const prefix = '/api/method/quantbit_3pl.ils_tms.trip_actions.'
  expect(s.writes).toEqual([['POST', `${prefix}start_loading`, { trip: 'T1', modified: T1 }], ['POST', `${prefix}cancel`, { trip: 'T1', modified: T1, reason: 'Truck not needed' }]])
})
it('solves, stores the planner\'s layout, and accepts, overrides and cancels through the optimizer', async () => {
  const ref = { id: 'P1', modified: T1 }
  const { layout } = await api.planning.generate(ref)
  const trips = [{ vehicle: 'V2', stops: [{ outlet: 'OUT', jobs: ['J2', 'J1'], locked: true }] }]
  await api.planning.save(ref, { trips, unassigned: layout.unassigned })
  await api.planning.override(ref, 'V1', 'Asked by the client')
  await api.planning.finalize(ref)
  await api.planning.cancel(ref, 'Not needed')
  const prefix = '/api/method/quantbit_3pl.quantbit_routing_optimization.api.'
  expect(s.writes).toEqual([
    ['POST', `${prefix}solve_plan`, { name: 'P1' }], ['POST', `${prefix}save_layout`, { name: 'P1', modified: T1, trips: [{ vehicle: 'V2', stops: [{ orders: ['J2', 'J1'], locked: 1 }] }] }],
    ['POST', `${prefix}allow_overload`, { name: 'P1', modified: T1, vehicle: 'V1', reason: 'Asked by the client' }], ['POST', `${prefix}accept_plan`, { name: 'P1', modified: T1 }], ['POST', `${prefix}cancel_plan`, { name: 'P1', modified: T1, reason: 'Not needed' }],
  ])
  await expect(api.planning.finalize({ id: 'P1', modified: 'older' })).rejects.toBeInstanceOf(ConflictError)
  expect(s.writes).toHaveLength(5)
})
it('reads the rules, rights and history of a plan, and signs off loads above its limit', async () => {
  Object.assign(s.tables['Route Plan Run']![0]!, { plan_name: 'Monday', plan_type: 'Daily', fill_percent: 50, average_speed_kmh: 55, driver_shift_start: '5:00:00', driver_shift_end: '18:00:00' })
  const board = await api.planning.board('P1')
  expect(board).toMatchObject({ name: 'Monday', canOverride: true, ctx: { rules: { averageSpeedKmh: 55, driverShiftStart: '05:00', driverShiftEnd: '18:00', overnight: false, signAbove: 0.5 } } })
  expect(board.activity[0]).toMatchObject({ text: 'Reopened: late order' })
  const issues = () => evaluateRoute(board.ctx, board.trucks.find((x) => x.id === 'V1')!, board.layout.trips[0]!.stops).issues.filter((i) => i.level !== 'warn').map((i) => [i.level, i.code])
  expect(issues()).toEqual([['over', 'weight'], ['over', 'volume']])
  board.trucks.find((x) => x.id === 'V1')!.kg = 1500
  expect(issues()).toContainEqual(['block', 'weight'])
})
it('frees the jobs of a cancelled plan', async () => {
  Object.assign(s.tables['Route Plan Run']![0]!, { status: 'Cancelled', cancel_reason: 'Rain' })
  expect(await api.planning.board('P1')).toMatchObject({ status: 'Cancelled', selected: [], cancelReason: 'Rain' })
  expect((await api.orders.get('J1')).planId).toBeNull()
})
it('offers plan types as templates and saves a new one', async () => {
  s.tables['Route Plan Type']!.push(row('Daily', { active: 1, plan_type_name: 'Daily', customer: 'ACME', warehouse: 'DC', fill_percent: 90, minutes_per_stop: 12 }))
  const [only, ...rest] = await api.resources.templates.list()
  expect(rest).toEqual([])
  expect(only).toMatchObject({ name: 'Daily', customer: 'ACME', warehouse: 'DC', fillRatio: 0.9, fixedMinutesPerStop: 12 })
  await api.resources.templates.update({ name: 'Daily', modified: T1 }, { fillRatio: 0.8 })
  expect(s.writes).toEqual([['PUT', '/api/resource/Route Plan Type/Daily', { fill_percent: 80, modified: T1 }]])
})

it('tells a lost sign-in from a missing right, and a duplicate from an edit conflict', () => {
  expect(toLiveError(403, null, true).kind).toBe('auth')
  expect(toLiveError(403, null, false).kind).toBe('permission')
  expect(toLiveError(409, { exc_type: 'DuplicateEntryError' }, false).kind).toBe('validation')
  expect(toLiveError(417, { exc_type: 'TimestampMismatchError' }, false)).toBeInstanceOf(ConflictError)
})
it('fetches a new token once when the old one is refused', async () => {
  let token = 1
  const sent: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit = {}) => {
    if (!init.method) return new Response(`csrf_token = "t${token++}"`)
    sent.push((init.headers as Record<string, string>)['X-Frappe-CSRF-Token']!)
    return sent.length === 1 ? new Response('{"exc_type":"CSRFTokenError"}', { status: 400 }) : new Response('{"message":1}')
  }))
  expect(await createLiveClient('').post('x', {})).toBe(1)
  expect(sent).toEqual(['t1', 't2'])
})
it('keeps the board working when a trip of an accepted plan was given another truck', async () => {
  s.tables.Vehicle!.push(row('V3', { docstatus: 0, tms_active: 1, tms_vehicle_type: 'BOX', tms_maximum_weight: 2000, tms_maximum_volume: 10 }))
  s.tables['Route Plan Run']![0]!.status = 'Accepted'
  Object.assign(s.tables['Transport Trip']![0]!, { route_plan_run: 'P1', vehicle: 'V3' })
  const board = await api.planning.board('P1')
  expect(board.trucks.map((x) => [x.id, x.driver])).toEqual([['V1', 'D1'], ['V2', ''], ['V3', 'D1']])
  expect(totalsOf(board, board.layout).trips).toBe(1)
})
