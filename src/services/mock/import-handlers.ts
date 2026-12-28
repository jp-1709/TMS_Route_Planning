import { ApiError } from '../errors'
import type { BatchIssue, ImportBatch, StagedOrder } from '../types'
import { DEMO_USER, now, stamp, type MockDb } from './db'
import { find, insertOrder } from './handlers'
import { DEMO_TODAY } from './seed'
import { addDays } from '@/lib/time'

function stagedIssues(db: MockDb, orders: StagedOrder[]): BatchIssue[] {
  const found = new Map<string, BatchIssue>()
  const add = (code: BatchIssue['code'], value: string) => {
    const key = `${code} ${value}`
    const issue = found.get(key)
    if (issue) issue.orders++
    else found.set(key, { code, value, orders: 1 })
  }
  for (const o of orders) {
    if (db.orders.some((x) => x.reference_number === o.reference_number)) add('reference_exists', o.reference_number)
    if (!db.outlets.some((x) => x.name === o.outlet)) add('unknown_outlet', o.outlet)
    for (const code of new Set(o.items.map((l) => l.item_code))) if (!db.items.some((i) => i.item_code === code)) add('unknown_item', code)
    if (!o.items.length || o.items.some((l) => !(l.qty > 0))) add('invalid', o.reference_number)
  }
  return [...found.values()]
}

const create = (db: MockDb, o: StagedOrder, sourceRef: string) =>
  insertOrder(db, { ...o, items: o.items.map((l) => ({ ...l, cargo_type: 'Dry' as const })), source_ref: sourceRef }, true)

/** Accepts a batch as a whole or holds it as a whole. */
function settle(db: MockDb, batch: ImportBatch): ImportBatch {
  const orders = batch.staged ?? []
  const issues = stagedIssues(db, orders)
  batch.modified = stamp()
  batch.issues = issues
  batch.status = issues.length ? 'Needs fix' : 'Accepted'
  if (!issues.length) {
    for (const o of orders) create(db, o, `${batch.source_ref}/${o.reference_number}`)
    batch.staged = undefined
  }
  return { ...batch, staged: undefined }
}

/** What the WMS calls. The document id decides: the same document never creates orders twice. */
function receive(db: MockDb, documentId: string, orders: StagedOrder[]): ImportBatch {
  const earlier = db.importBatches.find((b) => b.source_ref === documentId && b.status !== 'Duplicate')
  const at = stamp()
  const copies = db.importBatches.filter((b) => b.source_ref === documentId).length
  const batch: ImportBatch = {
    name: copies ? `${documentId}-${copies + 1}` : documentId,
    owner: 'wms.integration@demo', creation: at, modified: at,
    source_ref: documentId, source: 'WMS', received_at: now(),
    order_count: orders.length, line_count: orders.reduce((n, o) => n + o.items.length, 0),
    status: 'Accepted',
  }
  db.importBatches.push(batch)
  if (earlier) {
    batch.status = 'Duplicate'
    batch.message = `Already received at ${earlier.received_at.slice(11, 16)}. No orders were created.`
    return batch
  }
  batch.staged = orders
  return settle(db, batch)
}

type Args = Record<string, unknown>
export const importHandlers: Record<string, (db: MockDb, args: Args) => unknown> = {
  'imports.receive': (db, { document_id, orders }) => receive(db, document_id as string, orders as StagedOrder[]),

  'imports.retry': (db, { name }) => {
    const batch = find(db.importBatches, name as string, 'Batch')
    if (batch.status !== 'Needs fix') throw new ApiError('validation', `Batch ${batch.source_ref} is ${batch.status} and needs no retry.`)
    return settle(db, batch)
  },

  'imports.existing_references': (db, { references }) => {
    const known = new Set(db.orders.map((o) => o.reference_number))
    return (references as string[]).filter((r) => known.has(r))
  },

  /** Each order is created completely or not at all. Repeating a call with the same `upload` adds to the same batch record. */
  'imports.commit_orders': (db, { upload, filename, orders }) => {
    const created: string[] = []
    const failed: { name: string; message: string }[] = []
    let lines = 0
    for (const o of orders as StagedOrder[]) {
      const issue = stagedIssues(db, [o])[0]
      try {
        if (issue) throw new ApiError('validation', { unknown_item: `Item ${issue.value} is unknown.`, unknown_outlet: `Outlet ${issue.value} is unknown.`, reference_exists: 'This reference was imported in the meantime.', invalid: 'A line has no valid quantity.' }[issue.code])
        created.push(create(db, o, `${filename as string}/${o.reference_number}`).name)
        lines += o.items.length
      } catch (e) {
        failed.push({ name: o.reference_number, message: (e as Error).message })
      }
    }
    if (created.length) {
      let batch = db.importBatches.find((b) => b.name === upload)
      if (!batch) {
        const at = stamp()
        batch = { name: upload as string, owner: DEMO_USER, creation: at, source_ref: filename as string, source: 'Excel', received_at: now(), order_count: 0, line_count: 0, status: 'Accepted' }
        db.importBatches.push(batch)
      }
      batch.order_count += created.length
      batch.line_count += lines
      batch.modified = stamp()
    }
    return { created, failed }
  },

  /** Demo only: plays the WMS sending a small batch. `repeat` sends the last one again. */
  'demo.send_batch': (db, { repeat }) => {
    const sent = db.importBatches.filter((b) => b.source === 'WMS' && b.name.startsWith('PICK-9'))
    if (repeat) return receive(db, db.importBatches.filter((b) => b.source === 'WMS' && b.status === 'Accepted').at(-1)!.source_ref, [])
    const reference = Math.max(...db.orders.map((o) => Number(o.reference_number)).filter((n) => n < 30_000_000)) + 60
    const usable = db.items.filter((i) => i.cbm && i.weight_kg)
    const orders = db.outlets.slice(sent.length, sent.length + 3).map((o, i): StagedOrder => ({
      reference_number: String(reference + i), outlet: o.name, shipment_date: addDays(DEMO_TODAY, 1), order_category: 'Delivery', service_type: 'Scheduled',
      items: usable.slice(i * 5, i * 5 + 3).map((x) => ({ item_code: x.item_code, qty: 5 })),
    }))
    return receive(db, `PICK-9${String(sent.length + 1).padStart(4, '0')}`, orders)
  },
}
