import { beforeEach, describe, expect, it } from 'vitest'
import { driverBlockers, expiryState, vehicleBlockers } from '@/domain/fleet'
import { api, setTransport } from '@/services/api'
import { ApiError, ConflictError } from '@/services/errors'
import { createMockTransport } from '@/services/mockTransport'

const today = '2026-12-22'
const fieldsOf = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x)
  expect(e).toBeInstanceOf(ApiError)
  return Object.keys((e as ApiError).fields).sort()
}

describe('expiry', () => {
  it.each([['2026-12-21', 'expired'], ['2026-12-22', 'soon'], ['2027-01-21', 'soon'], ['2027-01-22', 'ok'], [undefined, 'missing']])('%s is %s', (date, state) => expect(expiryState(date, today)).toBe(state))

  it('blocks expired, unaudited, unapproved and unavailable fleet', () => {
    const v = { status: 'Idle' as const, audit_expiry: '2027-05-01', approved_customers: ['A'] }
    expect(vehicleBlockers(v, today, 'A')).toEqual([])
    expect(vehicleBlockers(v, today, 'B')).toEqual(['not_approved'])
    expect(vehicleBlockers(v, '2027-05-02', 'A')).toEqual(['audit_expired'])
    expect(vehicleBlockers({ status: 'Maintenance', approved_customers: [] }, today)).toEqual(['maintenance', 'audit_missing', 'not_approved'])
    expect(driverBlockers({ status: 'On Leave', licence_expiry: '2026-01-01', approved_customers: ['A'] }, today, 'A')).toEqual(['on_leave', 'licence_expired'])
  })
})

describe('master records', () => {
  beforeEach(() => setTransport(createMockTransport({ latency: 0 })))
  const { vehicles, drivers, outlets, customers, templates } = api.resources
  const pick = async <T extends { name: string }>(list: Promise<T[]>, name: string) => (await list).find((x) => x.name === name)!

  it('derives CBM and refuses an unapproved default driver', async () => {
    const v = await pick(vehicles.list(), '1786YM')
    expect((await vehicles.update(v, { lengthM: 2 })).cbm).toBe(12.5)
    await customers.create({ name: 'NEW', customerName: 'New customer' })
    const fresh = await pick(vehicles.list(), '1786YM')
    expect(await fieldsOf(vehicles.update(fresh, { approvedCustomers: ['QSR-OMAN', 'NEW'] }))).toEqual(['default_driver'])
  })

  it('requires a unique employee ID', async () => {
    expect(await fieldsOf(drivers.create({ driverName: 'X', employeeId: '', approvedCustomers: ['QSR-OMAN'], shiftStart: '06:30', shiftEnd: '18:30', status: 'Available', permits: [] }))).toEqual(['employee_id'])
    const [a, b] = await drivers.list()
    expect(await fieldsOf(drivers.update(b!, { employeeId: a!.employeeId }))).toEqual(['employee_id'])
  })

  it('reports a conflict instead of overwriting', async () => {
    const old = await pick(vehicles.list(), '1765YM')
    await vehicles.update(old, { telematicsId: 'T1' })
    await expect(vehicles.update(old, { telematicsId: 'T2' })).rejects.toBeInstanceOf(ConflictError)
  })

  it('renames an outlet on its open orders only', async () => {
    const o = await pick(outlets.list(), '4100')
    await outlets.update(o, { outletName: 'KFC Mabela Mall' })
    const names = async (tab: 'pending' | 'completed') => new Set((await api.orders.list({ tab, outlet: ['4100'], page: 1, size: 100 })).rows.map((r) => r.outletName))
    expect([...(await names('pending'))].every((n) => n === 'KFC Mabela Mall')).toBe(true)
    expect((await names('completed')).has('KFC Mabela Mall')).toBe(false)
  })

  it('checks template and settings limits', async () => {
    const [p] = await templates.list()
    expect(await fieldsOf(templates.update(p!, { fillRatio: 1.2, driverShiftEnd: '05:00' }))).toEqual(['driver_shift_end', 'fill_ratio'])
    const [s] = await api.settings.list()
    expect(await fieldsOf(api.settings.update(s!, { delayReasons: [], lateThresholdMinutes: -1 }))).toEqual(['delay_reasons', 'late_threshold_minutes'])
  })
})
