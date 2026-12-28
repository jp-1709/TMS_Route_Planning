import { afterEach, expect, it, vi } from 'vitest'
import { api, setTransport } from '@/services/api'
import { ConflictError } from '@/services/errors'
import { createFrappeTransport } from '@/services/frappeTransport'
import { DOCTYPE } from '@/services/transport'

const reply = (status: number, body: object) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))
const make = () => createFrappeTransport({ baseUrl: 'https://erp.example.com/', csrfToken: () => 'tok' })
afterEach(() => vi.unstubAllGlobals())

it('sends the modified timestamp with session cookie and CSRF token', async () => {
  const fetch = reply(200, { data: { name: 'R1' } })
  vi.stubGlobal('fetch', fetch)
  await make().update(DOCTYPE.item, 'R/1', { weight_kg: 2 }, '2026-12-01 10:00:00.000001')
  const [url, init] = fetch.mock.calls[0]!
  expect(url).toBe('https://erp.example.com/api/resource/Item/R%2F1')
  expect(init).toMatchObject({ method: 'PUT', credentials: 'include', headers: { 'X-Frappe-CSRF-Token': 'tok' } })
  expect(JSON.parse(init!.body as string)).toEqual({ weight_kg: 2, modified: '2026-12-01 10:00:00.000001' })
})
it('turns a timestamp mismatch into a conflict and unwraps server messages', async () => {
  vi.stubGlobal('fetch', reply(417, { exc_type: 'TimestampMismatchError', _server_messages: JSON.stringify([JSON.stringify({ message: 'Document has been <b>modified</b>' })]) }))
  const error = await make().update(DOCTYPE.item, 'R1', {}, 'x').catch((e: unknown) => e)
  expect(error).toBeInstanceOf(ConflictError)
  expect((error as Error).message).toBe('Document has been modified')
})
it('reports an unreachable server as a network error', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  await expect(make().call('workspace.session', {})).rejects.toMatchObject({ kind: 'network' })
})
it('reads Frappe checkboxes, times and empty fields', async () => {
  const doc = { name: 'V1', vehicle_type: 'MAN', payload_t: 25, length_m: 5, width_m: 2.5, height_m: 4, cbm: 50, status: 'Idle', permits: [], shift_start: '6:30:00', shift_end: '18:30:00', overnight_allowed: 0, default_driver: null, approved_customers: ['A'], audit_expiry: null, temperature_capability: ['Dry'] }
  vi.stubGlobal('fetch', reply(200, { message: { rows: [doc], total: 1 } }))
  setTransport(make())
  expect((await api.resources.vehicles.list())[0]).toMatchObject({ shiftStart: '06:30', shiftEnd: '18:30', overnightAllowed: false, auditExpiry: undefined })
})
