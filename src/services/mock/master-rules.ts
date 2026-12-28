import { vehicleCbm } from '@/domain/cbm'
import { isOrderEditable } from '@/domain/status'
import { isIsoDate } from '@/lib/time'
import { ApiError } from '../errors'
import { DOCTYPE, type DocTypeName } from '../transport'
import type { Brand, Customer, Driver, FrappeDoc, Outlet, PlanningTemplate, TmsSettings, Vehicle } from '../types'
import { collection, DEMO_USER, stamp, type MockDb } from './db'
import { recalcTrip } from './handlers'

type Fields = Record<string, string>
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** Collects messages by field, so a form can show all of them at once. */
class Check<T extends object> {
  readonly fields: Fields = {}
  constructor(private readonly doc: T) {}
  private fail(key: keyof T & string, message: string) {
    this.fields[key] ??= message
  }
  require(...keys: (keyof T & string)[]) {
    for (const k of keys) {
      const v = this.doc[k]
      if (v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) this.fail(k, 'This field is required.')
    }
    return this
  }
  range(key: keyof T & string, min: number, max: number) {
    const v = this.doc[key]
    if (typeof v !== 'number' || !(v >= min && v <= max)) this.fail(key, `Enter a number from ${min} to ${max}.`)
    return this
  }
  times(from: keyof T & string, to: keyof T & string, overnight = false) {
    for (const k of [from, to]) if (this.doc[k] && !TIME.test(String(this.doc[k]))) this.fail(k, 'Enter a time such as 06:30.')
    if (!overnight && this.doc[from] && this.doc[to] && String(this.doc[from]) >= String(this.doc[to])) this.fail(to, 'Must be later than the start.')
    return this
  }
  date(key: keyof T & string) {
    if (this.doc[key] && !isIsoDate(String(this.doc[key]))) this.fail(key, 'Enter a valid date.')
    return this
  }
  when(failed: boolean, key: keyof T & string, message: string) {
    if (failed) this.fail(key, message)
    return this
  }
}

function checks(db: MockDb, doctype: DocTypeName, doc: FrappeDoc): Fields {
  switch (doctype) {
    case DOCTYPE.customer:
      return new Check(doc as Customer).require('customer_name').fields
    case DOCTYPE.brand:
      return new Check(doc as Brand).require('brand_name', 'customer').fields
    case DOCTYPE.outlet: {
      const o = doc as Outlet
      const half = (o.latitude == null) !== (o.longitude == null)
      const c = new Check(o).require('outlet_name', 'brand', 'region').times('window_start', 'window_end')
      if (o.latitude != null) c.range('latitude', -90, 90)
      if (o.longitude != null) c.range('longitude', -180, 180)
      return c.when(half, o.latitude == null ? 'latitude' : 'longitude', 'Enter both coordinates or neither.').fields
    }
    case DOCTYPE.vehicle: {
      const v = doc as Vehicle
      const driver = db.drivers.find((d) => d.name === v.default_driver)
      return new Check(v).require('vehicle_type', 'approved_customers', 'temperature_capability', 'shift_start', 'shift_end')
        .range('payload_t', 0.1, 60).range('length_m', 0.5, 20).range('width_m', 0.5, 4).range('height_m', 0.5, 5)
        .times('shift_start', 'shift_end', v.overnight_allowed).date('audit_expiry')
        .when(!!v.default_driver && !db.drivers.some((d) => d.name === v.default_driver), 'default_driver', 'This driver does not exist.')
        .when(!!driver && (v.approved_customers ?? []).some((c) => !driver.approved_customers.includes(c)), 'default_driver', 'This driver is not approved for every customer of the vehicle.').fields
    }
    case DOCTYPE.driver: {
      const d = doc as Driver
      return new Check(d).require('driver_name', 'employee_id', 'approved_customers', 'shift_start', 'shift_end').date('licence_expiry').times('shift_start', 'shift_end')
        .when(db.drivers.some((x) => x.name !== d.name && x.employee_id === d.employee_id?.trim() && x.employee_id !== ''), 'employee_id', 'Another driver has this employee ID.').fields
    }
    case DOCTYPE.template: {
      const p = doc as PlanningTemplate
      return new Check(p).require('customer', 'warehouse', 'driver_shift_start', 'driver_shift_end', 'address_window_start', 'address_window_end')
        .range('fill_ratio', 0.1, 1).range('average_speed_kmh', 5, 120).range('max_jobs_per_trip', 1, 500).range('fixed_minutes_per_stop', 0, 240).range('variable_minutes_per_unit', 0, 30)
        .times('driver_shift_start', 'driver_shift_end', p.overnight).times('address_window_start', 'address_window_end').fields
    }
    case DOCTYPE.settings: {
      const s = doc as TmsSettings
      return new Check(s).require('delay_reasons', 'capacity_override_roles').range('late_threshold_minutes', 0, 240)
        .when(new Set(s.delay_reasons).size !== s.delay_reasons.length, 'delay_reasons', 'A reason is listed twice.').fields
    }
    default:
      return {}
  }
}

/** Fields the server derives, and the open records that repeat them. */
function follow(db: MockDb, doctype: DocTypeName, doc: FrappeDoc) {
  if (doctype === DOCTYPE.vehicle) {
    const v = doc as Vehicle
    v.cbm = vehicleCbm(v.length_m, v.width_m, v.height_m)
    for (const t of db.trips) if (t.vehicle === v.name && t.status === 'Draft') recalcTrip(db, t.name)
  }
  if (doctype === DOCTYPE.outlet) {
    const o = doc as Outlet
    const brand = db.brands.find((b) => b.name === o.brand)
    o.customer = brand?.customer ?? o.customer
    const trips = new Set<string>()
    for (const order of db.orders) {
      if (order.outlet !== o.name || !isOrderEditable(order.status)) continue
      Object.assign(order, { outlet_name: o.outlet_name, region: o.region, brand: o.brand, brand_name: brand?.brand_name, customer: o.customer })
      if (order.trip) trips.add(order.trip)
      const job = db.plans.find((p) => p.name === order.plan)?.unassigned.find((u) => u.order === order.name)
      if (job?.code === 'no_coordinates' && o.latitude != null) Object.assign(job, { code: 'not_routed', detail: 'Coordinates were added after the plan was generated' })
    }
    trips.forEach((t) => recalcTrip(db, t))
  }
}

const EDITABLE: ReadonlySet<DocTypeName> = new Set([DOCTYPE.customer, DOCTYPE.brand, DOCTYPE.outlet, DOCTYPE.vehicle, DOCTYPE.driver, DOCTYPE.template, DOCTYPE.settings])

/** Creates a master record, or updates `current`. Nothing is stored unless every check passes. */
export function saveMaster(db: MockDb, doctype: DocTypeName, input: Partial<FrappeDoc>, current?: FrappeDoc): FrappeDoc {
  if (!EDITABLE.has(doctype) || (!current && doctype === DOCTYPE.settings)) throw new ApiError('permission', `${doctype} cannot be changed here.`)
  const rows = collection(db, doctype)
  const next = { ...current, ...input } as FrappeDoc
  const fields: Fields = {}
  if (current) next.name = current.name
  else {
    if (doctype === DOCTYPE.driver) next.name = `DRV-${String(db.drivers.length + 1).padStart(3, '0')}`
    if (doctype === DOCTYPE.template) next.name = (next as PlanningTemplate).template_name
    next.name = next.name?.trim() ?? ''
    const key = doctype === DOCTYPE.template ? 'template_name' : 'name'
    if (!next.name) fields[key] = 'This field is required.'
    else if (rows.some((r) => r.name === next.name)) fields[key] = 'This code is already in use.'
  }
  Object.assign(fields, checks(db, doctype, next))
  if (Object.keys(fields).length) throw new ApiError('validation', 'Some fields need attention.', fields)
  const at = stamp()
  next.modified = at
  if (current) Object.assign(current, next)
  else rows.push(Object.assign(next, { owner: DEMO_USER, creation: at }))
  const doc = current ?? next
  follow(db, doctype, doc)
  return doc
}
