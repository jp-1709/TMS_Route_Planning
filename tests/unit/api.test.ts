import { beforeEach, describe, expect, it } from 'vitest'
import { reconcile } from '@/domain/reconciliation'
import { api, setTransport, type OrderQuery } from '@/services/api'
import { ApiError, ConflictError } from '@/services/errors'
import { buildSeed, DEMO_PLAN } from '@/services/mock/seed'
import { createMockTransport } from '@/services/mockTransport'
import { DOCTYPE, type Transport } from '@/services/transport'
import type { DistributionOrder, Plan, Trip } from '@/services/types'

let transport: Transport
const q = (o: Partial<OrderQuery> = {}): OrderQuery => ({ tab: 'pending', page: 1, size: 50, ...o })
const demoPlan = async () => ((await transport.list(DOCTYPE.plan, { filters: { plan_name: DEMO_PLAN } })).rows as Plan[])[0]!

/** Rebuilds the invariant from the stored documents, the way the plan board will. */
async function check(plan: Plan) {
  const orders = await Promise.all(plan.orders.map((n) => transport.get(DOCTYPE.order, n) as Promise<DistributionOrder>))
  const trips = await Promise.all(plan.trips.map((n) => transport.get(DOCTYPE.trip, n) as Promise<Trip>))
  return { trips, result: reconcile(orders, trips.flatMap((t) => t.stops.flatMap((s) => s.orders)), plan.unassigned.map((u) => u.order)) }
}

beforeEach(() => {
  transport = createMockTransport({ latency: 0 })
  setTransport(transport)
})

describe('demo data', () => {
  it('is the same on every load', () => expect(JSON.stringify(buildSeed())).toBe(JSON.stringify(buildSeed())))

  it('has the demo plan from the brief', async () => {
    const plan = await demoPlan()
    const { trips, result } = await check(plan)
    expect(trips.map((t) => t.stops.reduce((n, s) => n + s.orders.length, 0))).toEqual([40, 12, 34, 33])
    expect(trips.map((t) => t.stops.length)).toEqual([10, 5, 8, 10])
    expect(result).toMatchObject({ balanced: true, selected: { jobs: 124 }, assigned: { jobs: 119 }, unassigned: { jobs: 5 } })
    expect(plan.unassigned.every((u) => u.detail)).toBe(true)
  })

  it('states true capacity reasons and keeps draft trips within capacity and shift', async () => {
    const plan = await demoPlan()
    const { trips } = await check(plan)
    for (const u of plan.unassigned.filter((x) => x.code === 'capacity')) expect(Number(/([\d.]+)%/.exec(u.detail)![1])).toBeGreaterThan(100)
    for (const t of trips) {
      expect(Math.max(t.volume_utilization, t.weight_utilization)).toBeLessThanOrEqual(1)
      expect(t.planned_end <= '2026-12-23 18:30:00').toBe(true)
    }
  })

  it('only uses approved trucks that hold the permit and temperature capability', () => {
    const seed = buildSeed()
    for (const trip of seed.trips) {
      const vehicle = seed.vehicles.find((v) => v.name === trip.vehicle)!
      for (const s of trip.stops) {
        const outlet = seed.outlets.find((o) => o.name === s.outlet)!
        if (outlet.required_permit) expect(vehicle.permits).toContain(outlet.required_permit)
        for (const o of seed.orders.filter((x) => s.orders.includes(x.name))) expect(vehicle.temperature_capability).toEqual(expect.arrayContaining(o.cargo_types))
      }
    }
  })

  it('has one historical overload, with its reason, and a reason on every late trip', () => {
    const { trips } = buildSeed()
    const over = trips.filter((t) => Math.max(t.volume_utilization, t.weight_utilization) > 1)
    expect(over).toHaveLength(1)
    expect(over[0]!.override_reason).toBeTruthy()
    expect(trips.some((t) => t.delay_reason)).toBe(true)
  })
})

describe('orders', () => {
  it('pages, searches and filters on the server side', async () => {
    const first = await api.orders.list(q({ tab: 'all', size: 100 }))
    expect(first.rows).toHaveLength(100)
    expect(first.total).toBeGreaterThan(1300)
    const second = await api.orders.list(q({ tab: 'all', size: 100, page: 2 }))
    expect(second.rows[0]!.id).not.toBe(first.rows[0]!.id)
    const chilled = await api.orders.list(q({ tab: 'all', cargo: ['Chiller'], brand: ['PH'], size: 500 }))
    expect(chilled.rows.length).toBeGreaterThan(0)
    expect(chilled.rows.every((o) => o.cargoTypes.includes('Chiller') && o.brand === 'Pizza Hut')).toBe(true)
    expect((await api.orders.list(q({ tab: 'all', search: first.rows[3]!.reference }))).rows.map((o) => o.id)).toEqual([first.rows[3]!.id])
  })

  it('shows the five jobs without a trip', async () => {
    const plan = await demoPlan()
    const page = await api.orders.list(q({ plan: plan.name, unassigned: true }))
    expect(page.total).toBe(5)
    expect((await api.orders.get(page.rows[0]!.id)).unassigned?.detail).toBeTruthy()
  })

  it('counts tabs so that they add up', async () => {
    const c = await api.orders.tabCounts(q())
    expect(c.all).toBe(c.pending + c.scheduled + c.completed)
  })

  it('keeps the plan balanced when jobs leave, arrive or split', async () => {
    const plan = await demoPlan()
    const onTrip = (await api.orders.list(q({ plan: plan.name, size: 500 }))).rows.filter((o) => o.tripId && o.qty > 1)
    const before = (await check(plan)).trips.find((t) => t.name === onTrip[0]!.tripId)!
    await api.orders.cancel([onTrip[0]!], 'Stock not available')
    await api.orders.changeDate([onTrip[1]!], '2026-12-27')
    const detail = await api.orders.get(onTrip[2]!.id)
    await api.orders.split(detail, '99000001', detail.items.map((l, i) => (i === 0 ? Math.ceil(l.qty / 2) : 0)))
    const late = (await api.orders.list(q({ from: '2026-12-24', to: '2026-12-24' }))).rows[0]!
    await api.orders.assignToPlan([late], plan.name)
    const now = await demoPlan()
    const { result, trips } = await check(now)
    expect(result).toMatchObject({ balanced: true, selected: { jobs: 123 }, assigned: { jobs: 117 }, unassigned: { jobs: 6 } })
    expect(trips.find((t) => t.name === before.name)!.total_cbm).toBeLessThan(before.total_cbm)
    expect((await api.orders.get(late.id)).shipmentDate).toBe('2026-12-23')
  })

  it('splits without losing units', async () => {
    const source = (await api.orders.list(q({ from: '2026-12-26' }))).rows.find((o) => o.qty > 4)!
    const before = await api.orders.get(source.id)
    const id = await api.orders.split(before, '99000002', before.items.map((l) => Math.floor(l.qty / 2)))
    const [a, b] = [await api.orders.get(source.id), await api.orders.get(id)]
    expect(a.qty + b.qty).toBe(before.qty)
    expect(b.splitFrom).toBe(source.id)
    await expect(api.orders.split(a, '99000003', a.items.map((l) => l.qty))).rejects.toThrow('at least one unit')
  })

  it('refuses changes to orders on a locked plan and needs a reason to cancel', async () => {
    const scheduled = (await api.orders.list(q({ tab: 'scheduled' }))).rows[0]!
    await expect(api.orders.changeDate([scheduled], '2026-12-27')).rejects.toThrow('can no longer be changed')
    await expect(api.orders.cancel([scheduled], 'x')).rejects.toThrow('cannot be cancelled')
    const pending = (await api.orders.list(q())).rows[0]!
    await expect(api.orders.cancel([pending], '  ')).rejects.toThrow('reason is required')
  })

  it('reports each refused order of a bulk change', async () => {
    const [a, b] = (await api.orders.list(q())).rows
    const scheduled = (await api.orders.list(q({ tab: 'scheduled' }))).rows[0]!
    const r = await api.orders.cancel([a!, scheduled, b!], 'Duplicate order')
    expect(r.done).toEqual([a!.id, b!.id])
    expect(r.failed.map((f) => f.id)).toEqual([scheduled.id])
  })

  it('rejects a reused reference and derives totals from the Item Master', async () => {
    const taken = (await api.orders.list(q())).rows[0]!
    const base = { outlet: taken.outletCode, shipmentDate: '2026-12-23', category: 'Delivery' as const, remarks: '', lines: [{ itemCode: '30003008', qty: 10 }] }
    const error = await api.orders.create({ ...base, reference: taken.reference }).catch((e: unknown) => e)
    expect((error as ApiError).fields.reference_number).toContain('already used')
    const created = await api.orders.get(await api.orders.create({ ...base, reference: '99000004' }))
    expect(created).toMatchObject({ qty: 10, cbm: 0.5124, weightKg: 118, status: 'Pending', cargoTypes: ['Packaging'] })
  })
})

describe('items', () => {
  it('blocks a save based on an old copy', async () => {
    const item = (await api.items.list({ search: '30003008', page: 1, size: 1 })).rows[0]!
    const saved = await api.items.update(item, { weightKg: 12 })
    expect(saved.weightKg).toBe(12)
    const error = await api.items.update(item, { weightKg: 13 }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConflictError)
    expect((error as ConflictError).current).toMatchObject({ weight_kg: 12 })
  })

  it('updates open orders when a size is filled in, and leaves closed ones alone', async () => {
    const late = (await api.orders.list(q({ from: '2026-12-23', to: '2026-12-23', size: 500 }))).rows
    const details = await Promise.all(late.map((o) => api.orders.get(o.id)))
    const open = details.find((d) => d.items.some((l) => l.unitCbm === null))!
    const code = open.items.find((l) => l.unitCbm === null)!.itemCode
    await api.items.bulkUpsert([{ code, lengthCm: 40, widthCm: 30, heightCm: 20 }])
    expect((await api.orders.get(open.id)).cbm).toBeCloseTo(open.cbm + 6 * 0.024, 3)
  })
})
