import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildOrders, checkAll, editLine, findHeader, IMPORT_FIELDS, parseDate, readLines, summarize, FIELD_INFO, type CellValue, type CheckContext, type ImportLine, type ImportValues,
} from '@/domain/order-import'
import { api, setTransport } from '@/services/api'
import { createMockTransport } from '@/services/mockTransport'

const header = IMPORT_FIELDS.map((f) => FIELD_INFO[f].label)
const line = (row: number, v: Partial<ImportValues> = {}): ImportLine => ({
  row,
  values: { reference: '20990001', outlet: '4100', date: '2026-12-23', category: 'Delivery', service: '', source: '3581', destination: '4100', addressType: 'Address Book', remarks: '', item: 'A', qty: '5', weight: '', length: '', width: '', ...v },
})
const ctx: CheckContext = { today: '2026-12-22', outlets: new Set(['4100', '5200']), items: new Map([['A', true], ['B', true], ['C', false]]), existing: new Set(['20160000']) }
const codes = (lines: ImportLine[]) => Object.fromEntries([...checkAll(lines, ctx)].map(([row, i]) => [row, i.map((x) => x.code)]))

describe('reading the sheet', () => {
  it('finds the heading below a title, cleans apostrophes and reads mixed dates', () => {
    const cells: CellValue[] = ["'20169739", 4100, "'23/12/2026", 'Delivery', null, 3581, 4100, 'Address Book', null, "'30003008", 12, null, null, null]
    const rows: CellValue[][] = [['Distribution orders'], [], header, cells, [], cells]
    const { index, mapping } = findHeader(rows)
    expect(index).toBe(2)
    expect(Object.keys(mapping)).toHaveLength(IMPORT_FIELDS.length)
    const lines = readLines(rows, index, mapping)
    expect(lines.map((l) => l.row)).toEqual([4, 6])
    expect(lines[0]!.values).toMatchObject({ reference: '20169739', outlet: '4100', date: '2026-12-23', item: '30003008', qty: '12' })
  })

  it.each([['2026-12-23', '2026-12-23'], ['23-12-2026', '2026-12-23'], ['23 Dec 2026', '2026-12-23'], ['3/1/2027', '2027-01-03'], ['46379', '2026-12-23'], ['2026-12-23 00:00:00', '2026-12-23'], ['12/23/2026', null], ['31/02/2026', null], ['soon', null]])('reads the date %s as %s', (text, out) => expect(parseDate(text)).toBe(out))
})

describe('grouping and checks', () => {
  it('makes one order of each reference with all its lines, wherever they are', () => {
    const lines = [line(2), line(3, { reference: '20990002', outlet: '5200', destination: '' }), line(4, { item: 'B', qty: '3', remarks: 'Back door' })]
    const { orders, rejected } = buildOrders(lines, checkAll(lines, ctx))
    expect(rejected).toEqual([])
    expect(orders.map((o) => [o.reference, o.lines.length])).toEqual([['20990001', 2], ['20990002', 1]])
    expect(orders[0]!.remarks).toBe('Back door')
  })

  it('names each problem', () => {
    expect(codes([
      line(2, { reference: 'r2', item: 'X' }), line(3, { reference: 'r3', outlet: '9', destination: '9' }), line(4, { reference: 'r4', qty: '0' }), line(5, { reference: 'r5', qty: '1.5' }), line(6, { reference: 'r6', date: '12/23/2026' }),
      line(7, { reference: '20160000' }), line(8, { reference: 'r8', category: 'Transfer' }), line(9, { reference: 'r9', destination: '5200' }), line(10, { reference: 'r10', item: 'C' }), line(11, { reference: '' }), line(12, { reference: 'r12', weight: '-1' }), line(13, { reference: 'r13', date: '2026-12-01' }),
    ])).toEqual({
      2: ['unknown_item'], 3: ['unknown_outlet'], 4: ['bad_qty'], 5: ['bad_qty'], 6: ['bad_date'], 7: ['reference_exists'], 8: ['bad_category'], 9: ['destination_differs'], 10: ['item_incomplete'], 11: ['no_reference'], 12: ['bad_size'], 13: ['past_date'],
    })
  })

  it('flags lines of one reference that disagree', () => expect(codes([line(2), line(3, { outlet: '5200', destination: '5200' }), line(4, { date: '2026-12-24' })])).toEqual({ 3: ['mixed_order'], 4: ['mixed_order'] }))

  it('moves the destination with a corrected outlet and reads a corrected date', () => {
    const fixed = editLine(editLine(line(2, { outlet: '9', destination: '9' }), 'outlet', '4100'), 'date', '24/12/2026')
    expect(fixed.values).toMatchObject({ outlet: '4100', destination: '4100', date: '2026-12-24' })
    expect(codes([fixed])).toEqual({})
  })

  it('never builds part of an order, and lets notes through', () => {
    const lines = [line(2), line(3, { item: 'X' }), line(4, { reference: '20990002', item: 'C' })]
    const issues = checkAll(lines, ctx)
    const { orders, rejected } = buildOrders(lines, issues)
    expect(orders.map((o) => o.reference)).toEqual(['20990002'])
    expect(rejected.map((l) => l.row)).toEqual([2, 3])
    expect(summarize(lines, issues).map((g) => [g.key, g.orders])).toEqual([['unknown_item:X', 1], ['item_incomplete:C', 1]])
  })
})

describe('import service', () => {
  beforeEach(() => setTransport(createMockTransport({ latency: 0 })))
  const order = (reference: string, item = '30003008') => ({ reference, outlet: '4100', date: '2026-12-23', category: 'Delivery' as const, service: '', source: '', addressType: '', remarks: '', lines: [{ item, qty: 2, weight: 20 }, { item, qty: 1 }] })
  const byReference = async (r: string) => (await api.orders.list({ tab: 'all', search: r, page: 1, size: 50 })).rows

  it('commits whole orders, keeps sent weights and refuses the rest', async () => {
    const r = await api.imports.commit('XLS-1', 'day.xlsx', [order('29990001'), order('29990002', 'NOPE')])
    expect(r.created).toHaveLength(1)
    expect(r.failed.map((f) => f.name)).toEqual(['29990002'])
    const [row] = await byReference('29990001')
    expect(row!.weightKg).toBeCloseTo(2 * 20 + 11.8)
    expect(await byReference('29990002')).toEqual([])
    expect((await api.imports.feed(1))[0]).toMatchObject({ sourceRef: 'day.xlsx', orderCount: 1, lineCount: 2, status: 'Accepted' })
  })

  it('does not import a reference twice', async () => {
    await api.imports.commit('XLS-1', 'day.xlsx', [order('29990001')])
    expect((await api.imports.commit('XLS-1', 'day.xlsx', [order('29990001')])).created).toEqual([])
    expect(await api.imports.existing(['29990001', '29990009'])).toEqual(new Set(['29990001']))
    expect(await byReference('29990001')).toHaveLength(1)
  })

  it('treats a repeated warehouse document as a duplicate', async () => {
    const total = async () => (await api.orders.list({ tab: 'all', page: 1, size: 50 })).total
    const before = await total()
    expect((await api.imports.sendDemoBatch(false)).status).toBe('Accepted')
    expect(await total()).toBe(before + 3)
    expect((await api.imports.sendDemoBatch(true)).status).toBe('Duplicate')
    expect(await total()).toBe(before + 3)
  })

  it('holds a batch until its item and outlet exist', async () => {
    const held = (await api.imports.feed(50)).find((b) => b.status === 'Needs fix')!
    expect((await api.imports.retry(held.name)).status).toBe('Needs fix')
    await api.items.create('R1012501', { description: 'New item', packagingType: 'Carton', lengthCm: 40, widthCm: 30, heightCm: 20, weightKg: 9, cargoType: 'Frozen' })
    await api.resources.outlets.create({ name: '4188', outletName: 'KFC New', brand: 'KFC', region: 'Muscat', customer: '' })
    expect(await api.imports.retry(held.name)).toMatchObject({ status: 'Accepted', issues: [] })
    await expect(api.imports.retry(held.name)).rejects.toThrow(/needs no retry/)
  })
})
