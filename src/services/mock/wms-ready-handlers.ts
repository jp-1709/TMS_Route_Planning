import { round } from '@/domain/cbm'
import { addDays } from '@/lib/time'
import type { WmsReadyDoc, WmsReadyList, WmsSent } from '../types/wms-ready'
import type { MockDb } from './db'
import { importHandlers } from './import-handlers'
import { DEMO_TODAY } from './seed'

/** Demo only: a few warehouse orders, built from the demo outlets and items. */
function sample(db: MockDb): WmsReadyList {
  const known = new Set(db.orders.map((o) => o.reference_number))
  const usable = db.items.filter((i) => i.cbm && i.weight_kg)
  const rows = db.outlets.slice(0, 6).map((o, n): WmsReadyDoc => {
    const picking = n > 3
    const items = picking ? [] : usable.slice(n * 3, n * 3 + 2)
    return {
      order: `WMS-DEMO-${n + 1}`, reference: `9900${n + 1}`, customer: o.customer, facility: 'Demo DC', location: o.name, location_name: o.outlet_name, expected_date: addDays(DEMO_TODAY, 1),
      status: 'Outbound In Progress', ordered_qty: 10, picked_qty: items.length * 5, weight_kg: round(items.reduce((s, i) => s + i.weight_kg! * 5, 0), 3), cbm: round(items.reduce((s, i) => s + i.cbm! * 5, 0), 4),
      temperature: '', stage_bins: picking ? [] : ['STAGE-OUT'], picking: picking ? 1 : 0, problem: n === 3 ? 'The order has no Ship To Location.' : null, notes: [],
      items: items.map((i) => ({ item: i.item_code, description: i.description, qty: 5, uom: 'Nos', stage_bin: 'STAGE-OUT', pick_list: `PICK-DEMO-${n + 1}` })),
    }
  }).filter((r) => !known.has(r.reference))
  return { ready: rows.filter((r) => !r.picking), picking: rows.filter((r) => r.picking) }
}

export const wmsReadyHandlers: Record<string, (db: MockDb, args: Record<string, unknown>) => unknown> = {
  'orders.wms_ready': (db) => sample(db),
  'orders.wms_add': (db, { orders }) =>
    (orders as string[]).map((order): WmsSent => {
      const row = sample(db).ready.find((r) => r.order === order)
      if (!row || row.problem) return { order, state: 'Failed', message: row?.problem ?? 'The order is no longer ready. Refresh the list.' }
      const done = importHandlers['imports.commit_orders']!(db, {
        upload: `WMS-${order}`, filename: 'WMS',
        orders: [{ reference_number: row.reference, outlet: row.location, shipment_date: row.expected_date, order_category: 'Delivery', service_type: 'Scheduled', items: row.items.map((i) => ({ item_code: i.item, qty: i.qty })) }],
      }) as { failed: { message: string }[] }
      return done.failed[0] ? { order, state: 'Failed', message: done.failed[0].message } : { order, state: 'Sent', message: '' }
    }),
}
