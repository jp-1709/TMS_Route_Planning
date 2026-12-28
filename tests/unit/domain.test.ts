import { describe, expect, it } from 'vitest'
import { itemIssues, loadTotals, unitCbm, vehicleCbm } from '@/domain/cbm'
import { reconcile } from '@/domain/reconciliation'
import { allowedTransitions, canTransition, ORDER_STATUSES, ORDER_TABS } from '@/domain/status'
import { utilization, utilizationBand } from '@/domain/utilization'
import { addDays, isIsoDate, minutesBetween } from '@/lib/time'

describe('CBM', () => {
  it('derives unit volume from centimetres', () => expect(unitCbm({ length_cm: 61, width_cm: 24, height_cm: 35 })).toBeCloseTo(0.05124, 8))
  it('has no volume while any side is missing or zero', () => {
    expect(unitCbm({ length_cm: 61, width_cm: 24, height_cm: null })).toBeNull()
    expect(unitCbm({ length_cm: 61, width_cm: 0, height_cm: 35 })).toBeNull()
  })
  it('matches the vehicle table', () => {
    expect(vehicleCbm(3.43, 2.5, 3)).toBe(25.725)
    expect(vehicleCbm(8, 2.2, 2.4)).toBe(42.24)
    expect(vehicleCbm(3.05, 2.5, 3)).toBe(22.875)
  })
  it('sums lines by quantity', () =>
    expect(loadTotals([{ qty: 2, cbm: 0.05, weight_kg: 11.8 }, { qty: 3, cbm: null, weight_kg: 1 }])).toEqual({ total_qty: 5, total_cbm: 0.1, total_weight_kg: 26.6 }))
  it('flags missing and implausible item data', () => {
    expect(itemIssues({ length_cm: 40, width_cm: 30, height_cm: 20, weight_kg: 11 })).toEqual([])
    expect(itemIssues({ weight_kg: null })).toEqual(['missing_dimensions', 'missing_weight'])
    expect(itemIssues({ length_cm: 420, width_cm: 30, height_cm: 20, weight_kg: 11 })).toEqual(['implausible_dimensions'])
    expect(itemIssues({ length_cm: 40, width_cm: 30, height_cm: 20, weight_kg: 1100 })).toEqual(['implausible_density'])
  })
})

describe('utilization', () => {
  it.each([[0.599, 'under'], [0.6, 'good'], [0.9, 'good'], [0.901, 'near'], [1, 'near'], [1.0001, 'over'], [1.1875, 'over']])('%d is %s', (r, band) => expect(utilizationBand(r)).toBe(band))
  it('does not call a full truck over because of rounding noise', () => expect(utilizationBand(0.1 + 0.2 + 0.7)).toBe('near'))
  it('treats load without capacity as over', () => expect(utilizationBand(utilization(1, 0))).toBe('over'))
})

describe('status transitions', () => {
  it('follows the order lifecycle', () => {
    expect(canTransition('order', 'Pending', 'Scheduled')).toBe(true)
    expect(canTransition('order', 'Pending', 'Completed')).toBe(false)
    expect(canTransition('order', 'In Transit', 'Failed')).toBe(true)
    expect(allowedTransitions('order', 'Cancelled')).toEqual([])
  })
  it('lets a finalized plan reopen, but not a dispatched one', () => {
    expect(canTransition('plan', 'Finalized', 'Draft')).toBe(true)
    expect(canTransition('plan', 'Dispatched', 'Draft')).toBe(false)
  })
  it('loads before dispatching a trip', () => {
    expect(canTransition('trip', 'Planned', 'Dispatched')).toBe(false)
    expect(canTransition('trip', 'Loading', 'Dispatched')).toBe(true)
  })
  it('shows every status in the All tab', () => expect(ORDER_TABS.all).toEqual(ORDER_STATUSES))
})

describe('reconciliation', () => {
  const order = (name: string, total_qty: number, lines: number) => ({ name, total_qty, items: Array.from({ length: lines }) })
  const selected = [order('A', 5, 2), order('B', 3, 1), order('C', 1, 1)]
  it('balances when every job has a place', () => {
    const r = reconcile(selected, ['A'], ['B', 'C'])
    expect(r.balanced).toBe(true)
    expect(r.assigned).toEqual({ jobs: 1, lines: 2, qty: 5 })
    expect(r.unassigned).toEqual({ jobs: 2, lines: 2, qty: 4 })
  })
  it('names lost jobs', () => expect(reconcile(selected, ['A'], ['B'])).toMatchObject({ balanced: false, missing: ['C'] }))
  it('names jobs that appear twice or were never selected', () => expect(reconcile(selected, ['A', 'B'], ['B', 'C', 'Z'])).toMatchObject({ balanced: false, unexpected: ['B', 'Z'] }))
})

describe('dates', () => {
  it('stays in wall-clock time', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(minutesBetween('2026-12-05 06:30:00', '2026-12-05 16:07:00')).toBe(577)
    expect(isIsoDate('2026-02-30')).toBe(false)
  })
})
