import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, setTransport } from '@/services/api'
import { ConflictError } from '@/services/errors'
import { createLiveClient, toLiveError } from '@/services/live/client'
import { createLiveTransport } from '@/services/liveTransport'

type Row = Record<string, unknown> & { name: string }
const T1 = '2026-12-01 08:00:00.000001'
const T2 = '2026-12-01 09:00:00.000001'
const row = (name: string, more: object = {}): Row => ({ name, owner: 'a@b.c', creation: T1, modified: T1, docstatus: 1, ...more })
const job = (name: string, more: object = {}) => row(name, { job_date: '2026-12-01', planned_pickup: '2026-12-02 06:00:00.5', transport_request: `R-${name}`, customer: 'ACME', company: 'ILS', origin: 'DC', destination: 'OUT', cargo_weight: 1000, cargo_volume: 5, number_of_packages: 10, operational_status: 'Open', ...more })

/** A small Frappe: lists with `=`, `>`, `>=` and `in`, child rows through their parent, and a log of what was asked. */
function site() {
  const tables: Record<string, Row[]> = {
    'Transport Job': [job('J1'), job('J2'), job('J3', { operational_status: 'Completed' }), job('J4', { destination: 'NOWHERE' })],
    'Transport Request': [row('R-J1', { customer_reference: 'PO-1' })],
    'Transport Trip': [row('T1', { trip_status: 'In Transit', vehicle: 'V1', driver: 'D1', origin: 'DC', planned_start: '2026-12-02 06:00:00', planned_end: '2026-12-02 10:00:00', allocated_weight: 1000, allocated_volume: 5, route_plan_run: null })],
    'Route Plan Run': [row('P1', { docstatus: 0, plan_date: '2026-12-02', company: 'ILS', status: 'Solved', plan_start: '2026-12-02 06:00:00', depot_location: 'DC' })],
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
      return send({ message: { queued: 0 }, data: { name: 'P2' } })
    }
    if (pathname === '/desk') return send('<script>frappe.csrf_token = "tok";</script>')
    const method = pathname.split('/').at(-1)
    if (method === 'frappe.client.get_time_zone') return send({ message: { time_zone: 'Asia/Muscat' } })
    if (method === 'frappe.auth.get_logged_user') return send({ message: 'a@b.c' })
    if (method === 'quantbit_routing_optimization.api.job_details') return send({ message: { transport_job: searchParams.get('job'), weight: 1000 } })
    const q = { doctype: searchParams.get('doctype')!, fields: JSON.parse(searchParams.get('fields')!) as string[], filters: JSON.parse(searchParams.get('filters')!) as [string, string, unknown][] }
    if (deny.has(q.doctype)) return send({ exc_type: 'PermissionError' }, 403)
    reads.push(q)
    const table = q.fields.find((f) => f.includes('.'))?.split('.')[0]
    const keep = (r: Row) => q.filters.every(([k, op, v]) => !(k in r) || (op === 'in' ? (v as unknown[]).includes(r[k]) : op === '=' ? r[k] === v : op === '>' ? (r[k] as number) > (v as number) : (r[k] as string) >= (v as string)))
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
it('refuses what ERPNext cannot take yet and sends nothing', async () => {
  await expect(api.resources.vehicles.update({ name: 'V1', modified: T1 }, { payloadT: 3, status: 'Maintenance' })).rejects.toMatchObject({ kind: 'validation', fields: { status: expect.any(String) as string } })
  await expect(api.orders.cancel([{ id: 'J1', modified: T1 }], 'x')).rejects.toMatchObject({ kind: 'validation' })
  await expect(api.trips.startLoading({ name: 'T1', modified: T1 })).rejects.toMatchObject({ kind: 'validation' })
  expect(s.writes).toEqual([])
})
it('solves, moves one job and accepts through the optimizer', async () => {
  const ref = { id: 'P1', modified: T1 }
  const { layout } = await api.planning.generate(ref)
  await api.planning.finalize(ref)
  const [first] = layout.trips
  await api.planning.save(ref, { ...layout, trips: [{ ...first!, stops: [{ outlet: 'OUT', jobs: ['J1'] }] }, { vehicle: 'V2', stops: [{ outlet: 'OUT', jobs: ['J2'] }] }] })
  const prefix = '/api/method/quantbit_routing_optimization.api.'
  expect(s.writes).toEqual([['POST', `${prefix}solve_plan`, { name: 'P1' }], ['POST', `${prefix}accept_plan`, { name: 'P1' }], ['POST', `${prefix}move_job`, { name: 'P1', job: 'J2', vehicle: 'V2' }]])
  await expect(api.planning.save(ref, { trips: [{ ...first!, stops: [{ outlet: 'OUT', jobs: ['J2', 'J1'] }] }], unassigned: layout.unassigned })).rejects.toMatchObject({ kind: 'validation' })
  await expect(api.planning.finalize({ id: 'P1', modified: 'older' })).rejects.toBeInstanceOf(ConflictError)
  expect(s.writes).toHaveLength(3)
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
