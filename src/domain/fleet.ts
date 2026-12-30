import { minutesBetween } from '@/lib/time'
import type { Driver, Vehicle } from '@/services/types'

export const EXPIRY_WARNING_DAYS = 30
export type ExpiryState = 'missing' | 'expired' | 'soon' | 'ok'

export const daysUntil = (date: string, today: string) => Math.round(minutesBetween(today, date) / 1440)

/** A certificate is still valid on its last day. */
export function expiryState(date: string | null | undefined, today: string): ExpiryState {
  if (!date) return 'missing'
  const days = daysUntil(date, today)
  return days < 0 ? 'expired' : days <= EXPIRY_WARNING_DAYS ? 'soon' : 'ok'
}

export type Blocker = 'maintenance' | 'audit_missing' | 'audit_expired' | 'not_approved' | 'inactive' | 'on_leave' | 'licence_missing' | 'licence_expired'

/**
 * Why a vehicle may not be planned for a movement date. Empty means it may.
 * Fleet is contracted and audited per customer, so a missing audit blocks as an expired one does.
 */
export function vehicleBlockers(v: Pick<Vehicle, 'status' | 'audit_expiry' | 'audit_optional' | 'approved_customers'>, date: string, customer?: string): Blocker[] {
  const out: Blocker[] = []
  if (v.status === 'Maintenance') out.push('maintenance')
  const audit = expiryState(v.audit_expiry, date)
  if (audit === 'missing' && !v.audit_optional) out.push('audit_missing')
  if (audit === 'expired') out.push('audit_expired')
  if (customer ? !v.approved_customers.includes(customer) : !v.approved_customers.length) out.push('not_approved')
  return out
}

export function driverBlockers(d: Pick<Driver, 'status' | 'licence_expiry' | 'approved_customers'>, date: string, customer?: string): Blocker[] {
  const out: Blocker[] = []
  if (d.status === 'Inactive') out.push('inactive')
  if (d.status === 'On Leave') out.push('on_leave')
  const licence = expiryState(d.licence_expiry, date)
  if (licence === 'missing') out.push('licence_missing')
  if (licence === 'expired') out.push('licence_expired')
  if (customer ? !d.approved_customers.includes(customer) : !d.approved_customers.length) out.push('not_approved')
  return out
}

export const BLOCKER_TEXT: Record<Blocker, string> = {
  maintenance: 'In maintenance',
  audit_missing: 'No audit certificate date',
  audit_expired: 'Audit certificate expired',
  not_approved: 'Not approved for the customer',
  inactive: 'Inactive',
  on_leave: 'On leave',
  licence_missing: 'No licence expiry date',
  licence_expired: 'Licence expired',
}

export interface Busy {
  vehicles: Record<string, string>
  drivers: Record<string, string>
}
type PairVehicle = Parameters<typeof vehicleBlockers>[0] & { name: string }
type PairDriver = Parameters<typeof driverBlockers>[0] & { name: string }
/** The first reason why this vehicle with this driver may not run on this day for this customer. */
export function pairBlock(v: PairVehicle | undefined, d: PairDriver | undefined, date: string, customer: string, busy: Busy): string | undefined {
  if (!v) return 'Unknown vehicle'
  if (busy.vehicles[v.name]) return `Vehicle is on plan ${busy.vehicles[v.name]}`
  const own = vehicleBlockers(v, date, customer)[0]
  if (own) return BLOCKER_TEXT[own]
  if (!d) return 'No driver chosen'
  if (busy.drivers[d.name]) return `Driver is on plan ${busy.drivers[d.name]}`
  const driver = driverBlockers(d, date, customer)[0]
  return driver && `Driver: ${BLOCKER_TEXT[driver].toLowerCase()}`
}
