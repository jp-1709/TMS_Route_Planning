import { afterEach, expect, it, vi } from 'vitest'
import { api, setTransport } from '@/services/api'
import { createMockTransport } from '@/services/mockTransport'
import { createLiveTransport } from '@/services/liveTransport'
import type { LiveClient } from '@/services/live/client'
import { validateOrdersSearch } from '@/features/orders/search'

afterEach(() => setTransport(createMockTransport()))

it('adds picked orders once and refuses blocked ones', async () => {
  setTransport(createMockTransport())
  const before = await api.orders.wmsReady()
  expect(before.picking.length).toBeGreaterThan(0)
  const good = before.ready.find((o) => !o.problem)!
  const bad = before.ready.find((o) => o.problem)!
  expect((await api.orders.addFromWms([good.order, bad.order])).map((r) => r.state)).toEqual(['Sent', 'Failed'])
  expect((await api.orders.wmsReady()).ready.map((o) => o.order)).not.toContain(good.order)
  expect((await api.orders.addFromWms([good.order]))[0]!.state).toBe('Failed')
})

it('sends blocks of ten to ERPNext and reports a block that failed', async () => {
  const blocks: string[][] = []
  const client = {
    get: async () => [],
    post: vi.fn(async (_m: string, a: { orders: string[] }) => {
      blocks.push(a.orders)
      if (blocks.length === 2) throw new Error('too slow')
      return a.orders.map((order) => ({ order, state: 'Sent', message: '' }))
    }),
  } as unknown as LiveClient
  setTransport(createLiveTransport({ client }))
  const done = await api.orders.addFromWms(Array.from({ length: 25 }, (_, i) => `W${i}`))
  expect(blocks.map((b) => b.length)).toEqual([10, 10])
  expect(done.filter((r) => r.state === 'Sent')).toHaveLength(10)
  expect(done.filter((r) => r.state === 'Failed')).toHaveLength(15)
  expect(client.post).toHaveBeenCalledWith('quantbit_3pl.ils_tms.wms_orders.add', { orders: blocks[0] })
})

it('keeps the tab in the address', () => expect(validateOrdersSearch({ wms: true })).toEqual({ wms: true }))
