import { loadTotals, round, unitCbm } from '@/domain/cbm'
import { canTransition, isOrderEditable, ORDER_TABS } from '@/domain/status'
import { expiryState } from '@/domain/fleet'
import { isIsoDate } from '@/lib/time'
import { ApiError, ConflictError } from '../errors'
import { DOCTYPE, type DocRef } from '../transport'
import type { DistributionOrder, DistributionOrderItem, FilterValue, FrappeDoc, Item, Plan } from '../types'
import { mockControls } from './controls'
import { importHandlers } from './import-handlers'
import { wmsReadyHandlers } from './wms-ready-handlers'
import { activityOf, DEMO_USER, now, query, stamp, type MockDb } from './db'
import { DEMO_TODAY } from './seed'
import { layoutOf, planContext, truckFor } from './plan-context'
import { planningHandlers } from './planning-handlers'
import { reportHandlers, tripAlerts } from './report-handlers'
import { openTrips, tripHandlers } from './trip-handlers'
import { stopsFor, tripFigures } from './tripEstimate'

export function find<T extends FrappeDoc>(rows: T[], name: string, label: string): T {
  const doc = rows.find((r) => r.name === name)
  if (!doc) throw new ApiError('not_found', `${label} ${name} was not found.`)
  return doc
}

/** Frappe's check_if_latest: refuse a save that is based on an older copy. */
export function assertLatest(doc: FrappeDoc, modified: string | undefined) {
  if (mockControls.conflictNext) {
    mockControls.conflictNext = false
    const other = doc as FrappeDoc & { weight_kg?: number | null; remarks?: string }
    if ('weight_kg' in other) other.weight_kg = round((other.weight_kg ?? 10) + 0.5, 2)
    else other.remarks = 'Deliver before 10:00'
    other.modified = stamp()
  }
  if (modified !== undefined && doc.modified !== modified)
    throw new ConflictError('Someone else changed this record after you opened it.', structuredClone(doc) as unknown as Record<string, unknown>)
}

export const log = (db: MockDb, order: string, text: string, ...params: (string | number)[]) =>
  db.activity.set(order, [...(db.activity.get(order) ?? []), { at: now(), by: DEMO_USER, text, params }])

/** Takes an order off its draft plan and trip, keeping assigned + unassigned = selected. */
export function releaseFromPlan(db: MockDb, order: DistributionOrder) {
  const plan = db.plans.find((p) => p.name === order.plan)
  const tripName = order.trip
  if (plan) {
    plan.orders = plan.orders.filter((n) => n !== order.name)
    plan.unassigned = plan.unassigned.filter((u) => u.order !== order.name)
    plan.modified = stamp()
  }
  order.plan = null
  order.trip = null
  if (tripName) recalcTrip(db, tripName)
}

/** Refreshes a trip after its orders or master data changed. A trip without orders is removed. */
export function recalcTrip(db: MockDb, name: string) {
  const trip = find(db.trips, name, 'Trip')
  const plan = find(db.plans, trip.plan, 'Plan')
  const ids = db.orders.filter((o) => o.trip === name).map((o) => o.name)
  if (!ids.length && plan.status === 'Draft') {
    db.trips = db.trips.filter((x) => x !== trip)
    plan.trips = plan.trips.filter((x) => x !== name)
    return
  }
  const ctx = planContext(db, plan)
  const current = layoutOf(db, plan).trips.find((x) => x.name === name)!
  Object.assign(trip, tripFigures(ctx, truckFor(db, plan, trip.vehicle), stopsFor(ctx, ids, current.stops), trip.movement_date), { modified: stamp() })
}

function lineFromItem(item: Item, qty: number): DistributionOrderItem {
  return {
    item_code: item.item_code, description: item.description, qty,
    length_cm: item.length_cm, width_cm: item.width_cm, height_cm: item.height_cm,
    weight_kg: item.weight_kg, cbm: item.cbm, cargo_type: item.cargo_type,
  }
}

/** Sizes sent with the order replace those of the Item Master. Files carry no height, so that always comes from the master. */
function measuredLine(line: DistributionOrderItem, sent: Partial<DistributionOrderItem>): DistributionOrderItem {
  if (sent.weight_kg == null && sent.length_cm == null && sent.width_cm == null) return line
  const next = { ...line, weight_kg: sent.weight_kg ?? line.weight_kg, length_cm: sent.length_cm ?? line.length_cm, width_cm: sent.width_cm ?? line.width_cm, measured: true }
  const cbm = unitCbm(next)
  return { ...next, cbm: cbm && round(cbm, 6) }
}

const applyLines = (o: DistributionOrder, items: DistributionOrderItem[]) =>
  Object.assign(o, loadTotals(items), { items, cargo_types: [...new Set(items.map((l) => l.cargo_type))] })

function nextOrderName(db: MockDb) {
  const last = db.orders.reduce((n, o) => Math.max(n, Number(o.name.slice(1))), 0)
  return `O${String(last + 1).padStart(6, '0')}`
}

/** `imported` orders may lie in the past, because files are sometimes loaded late. */
export function insertOrder(db: MockDb, input: Partial<DistributionOrder>, imported = false): DistributionOrder {
  const fields: Record<string, string> = {}
  const reference = input.reference_number?.trim() ?? ''
  if (!reference) fields.reference_number = 'Enter a reference number.'
  else if (db.orders.some((o) => o.reference_number === reference)) fields.reference_number = 'This reference is already used by another order.'
  if (!input.shipment_date || !isIsoDate(input.shipment_date)) fields.shipment_date = 'Enter a valid date.'
  else if (!imported && input.shipment_date < DEMO_TODAY) fields.shipment_date = 'The shipment date is in the past.'
  const outlet = db.outlets.find((o) => o.name === input.outlet)
  if (!outlet) fields.outlet = 'Choose an outlet from the list.'
  const lines = (input.items ?? []).map((l) => {
    const item = db.items.find((i) => i.item_code === l.item_code)
    return item && l.qty > 0 ? measuredLine(lineFromItem(item, l.qty), l) : null
  })
  if (!lines.length || lines.includes(null)) fields.items = 'Every line needs a known item and a quantity above 0.'
  if (Object.keys(fields).length || !outlet) throw new ApiError('validation', 'Some fields need attention.', fields)

  const at = stamp()
  const order: DistributionOrder = {
    name: nextOrderName(db), owner: DEMO_USER, creation: at, modified: at, docstatus: 0,
    reference_number: reference,
    customer: outlet.customer,
    brand: outlet.brand,
    outlet: outlet.name,
    shipment_date: input.shipment_date!,
    order_category: input.order_category ?? 'Delivery',
    service_type: input.service_type ?? 'Scheduled',
    source_ref: input.source_ref,
    source_address: input.source_address || db.warehouses[0]!.address_code,
    destination_address: outlet.name,
    address_type: input.address_type || 'Address Book',
    remarks: input.remarks ?? '',
    status: 'Pending',
    cargo_types: [], total_qty: 0, total_cbm: 0, total_weight_kg: 0, items: [],
    outlet_name: outlet.outlet_name,
    brand_name: db.brands.find((b) => b.name === outlet.brand)?.brand_name,
    region: outlet.region,
    plan: null, trip: null,
    split_from: input.split_from ?? null,
  }
  applyLines(order, lines as DistributionOrderItem[])
  db.orders.push(order)
  if (imported) order.owner = 'import@demo'
  log(db, order.name, imported ? 'Imported from {0}' : 'Order created manually', input.source_ref ?? '')
  return order
}

const ITEM_NUMBERS = ['length_cm', 'width_cm', 'height_cm', 'weight_kg'] as const

export function validateItem(item: Partial<Item>) {
  const fields: Record<string, string> = {}
  if (!item.item_code?.trim()) fields.item_code = 'Enter an item number.'
  if (!item.description?.trim()) fields.description = 'Enter a description.'
  for (const key of ITEM_NUMBERS) {
    const v = item[key]
    if (v != null && !(Number.isFinite(v) && v > 0)) fields[key] = 'Must be above 0.'
  }
  if (Object.keys(fields).length) throw new ApiError('validation', Object.values(fields).join(' '), fields)
}

export function insertItem(db: MockDb, input: Partial<Item>): Item {
  validateItem(input)
  const code = input.item_code!.trim()
  if (db.items.some((i) => i.item_code === code)) throw new ApiError('validation', `Item ${code} already exists.`, { item_code: 'This item number already exists.' })
  const at = stamp()
  const item = { packaging_type: 'Carton', cargo_type: 'Dry', ...input, name: code, item_code: code, owner: DEMO_USER, creation: at, modified: at } as Item
  item.cbm = derivedCbm(item)
  db.items.push(item)
  return item
}

const derivedCbm = (item: Item) => {
  const cbm = unitCbm(item)
  return cbm === null ? null : round(cbm, 6)
}

/** Applies a master data change and refreshes the orders that can still be planned with it. */
export function patchItem(db: MockDb, item: Item, patch: Partial<Item>): Item {
  const next = { ...item, ...patch }
  validateItem(next)
  Object.assign(item, patch, { modified: stamp() })
  item.cbm = derivedCbm(item)
  const trips = new Set<string>()
  for (const o of db.orders) {
    if (!isOrderEditable(o.status) || !o.items.some((l) => l.item_code === item.item_code)) continue
    applyLines(o, o.items.map((l) => (l.item_code === item.item_code && !l.measured ? lineFromItem(item, l.qty) : l)))
    o.modified = stamp()
    if (o.trip) trips.add(o.trip)
  }
  trips.forEach((t) => recalcTrip(db, t))
  return item
}

function bulk(db: MockDb, refs: DocRef[], apply: (o: DistributionOrder) => void) {
  const done: string[] = []
  const failed: { name: string; message: string }[] = []
  for (const ref of refs) {
    try {
      const order = find(db.orders, ref.name, 'Order')
      assertLatest(order, ref.modified)
      apply(order)
      order.modified = stamp()
      done.push(ref.name)
    } catch (e) {
      // A single record reports conflicts in full so the UI can show what changed.
      if (refs.length === 1) throw e
      failed.push({ name: ref.name, message: (e as Error).message })
    }
  }
  return { done, failed }
}

const requireEditable = (o: DistributionOrder) => {
  if (!isOrderEditable(o.status)) throw new ApiError('validation', `Order ${o.name} is ${o.status} and can no longer be changed.`)
}

/** Topics that wait for somebody, whatever their date. */
export function attention(db: MockDb, today: string, clock: string) {
  const out: object[] = []
  const bad = (state: string) => state !== 'ok'
  out.push(...openTrips(db, today, clock), ...tripAlerts(db, today))
  const held = db.importBatches.filter((b) => b.status === 'Needs fix').length
  if (held) out.push({ kind: 'import', count: held })
  const trucks = db.vehicles.filter((v) => !(v.audit_optional && !v.audit_expiry) && bad(expiryState(v.audit_expiry, today))).length
  if (trucks) out.push({ kind: 'vehicle_expiry', count: trucks })
  const licences = db.drivers.filter((d) => d.status !== 'Inactive' && bad(expiryState(d.licence_expiry, today))).length
  if (licences) out.push({ kind: 'driver_expiry', count: licences })
  const nameless = db.drivers.filter((d) => !d.employee_id).length
  if (nameless) out.push({ kind: 'driver_id', count: nameless })
  const flawed = db.items.filter((i) => !i.cbm || !i.weight_kg).length
  if (flawed) out.push({ kind: 'item_data', count: flawed })
  for (const p of db.plans) if (p.status === 'Draft' && p.unassigned.length) out.push({ kind: 'unassigned', count: p.unassigned.length, ref: p.name, label: p.plan_name })
  const unmapped = new Set(db.outlets.filter((o) => o.latitude == null).map((o) => o.name))
  const stuck = db.orders.filter((o) => o.status === 'Pending' && unmapped.has(o.outlet))
  if (stuck.length) out.push({ kind: 'no_coordinates', count: stuck.length, ref: stuck[0]!.outlet, label: stuck[0]!.outlet_name })
  return out
}

type Args = Record<string, unknown>
export const handlers: Record<string, (db: MockDb, args: Args, signal?: AbortSignal) => unknown> = {
  ...wmsReadyHandlers,
  ...importHandlers,
  ...planningHandlers,
  ...tripHandlers,
  ...reportHandlers,

  'workspace.session': () => ({ user: DEMO_USER, full_name: 'Demo Planner', roles: ['Planner', 'Admin'], today: DEMO_TODAY, now: now(), demo: true }),

  'workspace.attention': (db) => attention(db, DEMO_TODAY, now()),

  'orders.tab_counts': (db, { filters, search }) =>
    Object.fromEntries(
      Object.entries(ORDER_TABS).map(([tab, statuses]) => [
        tab,
        query(db.orders, DOCTYPE.order, {
          filters: { ...(filters as Record<string, FilterValue>), status: ['in', statuses] },
          search: search as string | undefined,
          page_length: 0,
        }).total,
      ]),
    ),

  'orders.detail': (db, { name }) => {
    const order = find(db.orders, name as string, 'Order')
    const plan = db.plans.find((p) => p.name === order.plan) ?? null
    const trip = db.trips.find((t) => t.name === order.trip) ?? null
    return {
      order,
      plan,
      trip,
      driver_name: db.drivers.find((d) => d.name === trip?.driver)?.driver_name ?? null,
      vehicle: db.vehicles.find((v) => v.name === trip?.vehicle) ?? null,
      activity: activityOf(db, order.name),
    }
  },

  'orders.cancel': (db, { orders, reason }) => {
    if (!String(reason ?? '').trim()) throw new ApiError('validation', 'A reason is required to cancel an order.', { reason: 'Enter a reason.' })
    return bulk(db, orders as DocRef[], (o) => {
      if (!canTransition('order', o.status, 'Cancelled')) throw new ApiError('validation', `Order ${o.name} is ${o.status} and cannot be cancelled.`)
      releaseFromPlan(db, o)
      o.status = 'Cancelled'
      o.cancel_reason = String(reason).trim()
      log(db, o.name, 'Cancelled: {0}', o.cancel_reason)
    })
  },

  'orders.change_date': (db, { orders, date }) => {
    const to = String(date)
    if (!isIsoDate(to) || to < DEMO_TODAY) throw new ApiError('validation', 'Choose today or a later date.', { date: 'Choose today or a later date.' })
    return bulk(db, orders as DocRef[], (o) => {
      requireEditable(o)
      if (o.shipment_date === to) return
      const plan = db.plans.find((p) => p.name === o.plan)
      releaseFromPlan(db, o)
      if (plan) log(db, o.name, 'Removed from plan {0} because the date changed', plan.plan_name)
      log(db, o.name, 'Shipment date changed from {0} to {1}', o.shipment_date, to)
      o.shipment_date = to
    })
  },

  'orders.assign_to_plan': (db, { orders, plan: planName }) => {
    const plan: Plan = find(db.plans, planName as string, 'Plan')
    if (plan.status !== 'Draft') throw new ApiError('validation', `Plan ${plan.plan_name} is ${plan.status} and is locked.`)
    return bulk(db, orders as DocRef[], (o) => {
      requireEditable(o)
      if (o.plan === plan.name) return
      releaseFromPlan(db, o)
      if (o.shipment_date !== plan.movement_date) {
        log(db, o.name, 'Shipment date changed from {0} to {1}', o.shipment_date, plan.movement_date)
        o.shipment_date = plan.movement_date
      }
      o.plan = plan.name
      plan.orders.push(o.name)
      plan.unassigned.push({ order: o.name, code: 'not_routed', detail: 'Added after the plan was generated' })
      plan.modified = stamp()
      log(db, o.name, 'Added to plan {0}', plan.plan_name)
    })
  },

  'orders.split': (db, { name, modified, reference_number, lines }) => {
    const order = find(db.orders, name as string, 'Order')
    assertLatest(order, modified as string)
    requireEditable(order)
    const moved = lines as { idx: number; qty: number }[]
    const taken = new Map(moved.filter((l) => l.qty > 0).map((l) => [l.idx, l.qty]))
    if ([...taken].some(([i, q]) => !Number.isInteger(q) || q > (order.items[i]?.qty ?? 0))) throw new ApiError('validation', 'A split quantity is larger than the ordered quantity.')
    const stay = order.items.map((l, i) => ({ ...l, qty: l.qty - (taken.get(i) ?? 0) })).filter((l) => l.qty > 0)
    if (!taken.size || !stay.length) throw new ApiError('validation', 'Both orders must keep at least one unit.')
    const created = insertOrder(db, {
      reference_number: reference_number as string,
      shipment_date: order.shipment_date,
      outlet: order.outlet,
      order_category: order.order_category,
      service_type: order.service_type,
      remarks: order.remarks,
      split_from: order.name,
      items: [...taken].map(([i, qty]) => ({ ...(order.items[i]!.measured ? order.items[i]! : { item_code: order.items[i]!.item_code, cargo_type: order.items[i]!.cargo_type }), qty })),
    })
    applyLines(order, stay)
    order.modified = stamp()
    if (order.trip) recalcTrip(db, order.trip)
    db.activity.set(created.name, [])
    log(db, created.name, 'Split from order {0}', order.name)
    log(db, order.name, '{0} units split into order {1}', created.total_qty, created.name)
    return created
  },

  'items.bulk_upsert': (db, { rows }) => {
    let created = 0
    let updated = 0
    const failed: { name: string; message: string }[] = []
    for (const row of rows as Partial<Item>[]) {
      try {
        const existing = db.items.find((i) => i.item_code === row.item_code)
        if (existing) {
          patchItem(db, existing, row)
          updated++
        } else {
          insertItem(db, row)
          created++
        }
      } catch (e) {
        failed.push({ name: row.item_code ?? '', message: (e as Error).message })
      }
    }
    return { created, updated, failed }
  },
}
