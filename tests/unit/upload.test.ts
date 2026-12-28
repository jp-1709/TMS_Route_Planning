import { describe, expect, it } from 'vitest'
import { parseItemSheet } from '@/features/items/upload'
import { validateOrdersSearch } from '@/features/orders/search'
import { fitColumns } from '@/components/data/data-table'

describe('item upload', () => {
  it('finds the header below a title, accepts text numbers and keeps blanks out', () => {
    const r = parseItemSheet([
      ['Item list December', null, null, null],
      ['Item No.', 'Description', 'Length (cm)', 'Cargo Type'],
      ["'30003008", 'Paper bag', '61,5', 'packaging'],
      [30003867, null, 50, null],
      [null, null, null, null],
      ['R1007047', 'Fillet', 'abc', 'Frozen'],
      ['30003008', 'Again', 1, 'Dry'],
      ['X1', 'Y', 1, 'Hot'],
    ])
    expect(r.rows).toEqual([{ code: '30003008', description: 'Paper bag', lengthCm: 61.5, cargoType: 'Packaging' }, { code: '30003867', lengthCm: 50 }])
    expect(r.problems.map((p) => [p.row, p.code])).toEqual([[6, 'R1007047'], [7, '30003008'], [8, 'X1']])
  })
  it('refuses a sheet without an item column', () => expect(() => parseItemSheet([['A', 'B']])).toThrow('Item Number'))
})

describe('orders URL', () => {
  it('drops values it does not know', () =>
    expect(validateOrdersSearch({ tab: 'nope', cargo: ['Frozen', 'Lava'], from: '2026-13-01', page: -2, q: 20169739, open: 'O027754' })).toEqual({ cargo: ['Frozen'], q: '20169739', open: 'O027754' }))
})

describe('column fitting', () => {
  const cols = [{ id: 'a', width: 100 }, { id: 'b', width: 100, priority: 2 }, { id: 'c', width: 100, priority: 1 }].map((c) => ({ ...c, header: c.id, cell: () => null }))
  it('adds by priority while there is room', () => expect([...fitColumns(cols, {}, 210)]).toEqual(['a', 'c']))
  it('respects the choice of the user', () => expect([...fitColumns(cols, { b: true, c: false }, 210)]).toEqual(['a', 'b']))
})
