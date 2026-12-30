import { z } from 'zod/mini'
import { ORDER_STATUSES, type OrderStatus, type PlanStatus, type TripStatus } from '@/domain/status'
import { cargoTypeSchema, frappeDocShape, type CargoType, type FrappeDoc } from './common'

// ---- Masters ---------------------------------------------------------------

export interface Customer extends FrappeDoc {
  customer_name: string
}
export interface Brand extends FrappeDoc {
  brand_name: string
  customer: string
}
export interface Outlet extends FrappeDoc {
  outlet_name: string
  customer: string
  brand: string
  region: string
  latitude?: number | null
  longitude?: number | null
  window_start?: string
  window_end?: string
  /** Permit a vehicle must hold to serve this outlet. Empty means any approved vehicle. */
  required_permit?: string | null
}
export interface Warehouse extends FrappeDoc {
  warehouse_name: string
  address_code: string
  latitude: number
  longitude: number
}

export interface Item extends FrappeDoc {
  item_code: string
  description: string
  packaging_type: string
  length_cm?: number | null
  width_cm?: number | null
  height_cm?: number | null
  weight_kg?: number | null
  /** Derived per unit: L x W x H / 1,000,000. Calculated on save, never typed in. */
  cbm?: number | null
  cargo_type: CargoType
}

export const VEHICLE_STATUSES = ['Idle', 'Planned', 'On Trip', 'Maintenance'] as const
export type VehicleStatus = (typeof VEHICLE_STATUSES)[number]
export const DRIVER_STATUSES = ['Available', 'On Trip', 'On Leave', 'Inactive'] as const
export type DriverStatus = (typeof DRIVER_STATUSES)[number]
export interface Vehicle extends FrappeDoc {
  vehicle_type: string
  payload_t: number
  length_m: number
  width_m: number
  height_m: number
  cbm: number
  status: VehicleStatus
  permits: string[]
  shift_start: string
  shift_end: string
  overnight_allowed: boolean
  default_driver?: string
  approved_customers: string[]
  audit_certificate?: string
  audit_expiry?: string
  /** The site does not ask for an audit date, so a missing one blocks nothing. */
  audit_optional?: boolean
  temperature_capability: CargoType[]
  telematics_id?: string
}
export interface Driver extends FrappeDoc {
  driver_name: string
  employee_id: string
  phone?: string
  licence_no?: string
  licence_expiry?: string
  permits: string[]
  approved_customers: string[]
  shift_start: string
  shift_end: string
  status: DriverStatus
}

export interface PlanningTemplate extends FrappeDoc {
  template_name: string
  customer: string
  order_type: 'Delivery' | 'Pickup'
  warehouse: string
  fill_ratio: number
  average_speed_kmh: number
  max_jobs_per_trip: number
  overnight: boolean
  driver_shift_start: string
  driver_shift_end: string
  address_window_start: string
  address_window_end: string
  fixed_minutes_per_stop: number
  variable_minutes_per_unit: number
}

// ---- Orders ----------------------------------------------------------------

export type OrderCategory = 'Delivery' | 'Pickup'

export interface DistributionOrderItem {
  item_code: string
  description?: string
  qty: number
  delivered_qty?: number
  length_cm?: number | null
  width_cm?: number | null
  height_cm?: number | null
  weight_kg?: number | null
  /** Per unit, copied from the Item Master when the order is saved. */
  cbm?: number | null
  cargo_type: CargoType
  /** Size or weight came with the order. Later Item Master changes leave this line alone. */
  measured?: boolean
}

export interface DistributionOrder extends FrappeDoc {
  reference_number: string
  /** WMS document id, unique. Makes the inbox idempotent. */
  source_ref?: string
  customer: string
  brand?: string
  outlet: string
  shipment_date: string
  order_category: OrderCategory
  service_type?: string
  source_address?: string
  destination_address: string
  address_type?: string
  remarks?: string
  status: OrderStatus
  cargo_types: CargoType[]
  total_qty: number
  total_cbm: number
  total_weight_kg: number
  items: DistributionOrderItem[]
  // Fetched from linked records so lists can show and filter them without extra calls
  outlet_name?: string
  brand_name?: string
  region?: string
  plan?: string | null
  trip?: string | null
  split_from?: string | null
  /** The warehouse order this one was sent from, and how far the warehouse is with it. */
  warehouse_order?: string | null
  warehouse_status?: string | null
  cancel_reason?: string | null
}

/** List rows carry a line count in place of the child table, as Frappe lists do. */
export interface OrderListRow extends Omit<DistributionOrder, 'items'> {
  line_count: number
}

export interface ActivityEntry {
  at: string
  by: string
  /** Source string plus values, so the UI can translate it. */
  text: string
  params?: (string | number)[]
}

// ---- Plans and trips -------------------------------------------------------

export type UnassignedCode = 'capacity' | 'permit' | 'time_window' | 'temperature' | 'no_coordinates' | 'not_routed'
export interface UnassignedJob {
  order: string
  code: UnassignedCode
  detail: string
}

/** Copied from the template when a plan is created, with the planner's overrides. */
export const PLAN_RULES = [
  'fill_ratio', 'average_speed_kmh', 'max_jobs_per_trip', 'overnight', 'driver_shift_start', 'driver_shift_end', 'address_window_start', 'address_window_end', 'fixed_minutes_per_stop', 'variable_minutes_per_unit',
] as const satisfies readonly (keyof PlanningTemplate)[]
export type PlanRuleFields = Pick<PlanningTemplate, (typeof PLAN_RULES)[number]>

export interface Plan extends FrappeDoc, PlanRuleFields {
  plan_name: string
  customer: string
  warehouse: string
  movement_date: string
  status: PlanStatus
  template?: string
  vehicles: string[]
  /** The driver of each vehicle, in the order of `vehicles`. */
  drivers: string[]
  /** Every selected order. Each one is either on a trip or in `unassigned`. */
  orders: string[]
  unassigned: UnassignedJob[]
  trips: string[]
  estimated_start?: string
  cancel_reason?: string
  /** Share of a truck above which a load needs a reason. Without it that is a full truck. */
  sign_above?: number
}

/** An order as the planning screens need it: figures without item lines. */
export type PlanOrder = Pick<DistributionOrder, 'name' | 'reference_number' | 'outlet' | 'cargo_types' | 'total_qty' | 'total_cbm' | 'total_weight_kg'> & {
  line_count: number
  creation?: string
  /** Locked plan on which this order stayed unassigned. */
  left_over?: string
}
/** Everything the plan board shows, in one reply. */
export interface PlanBoardDoc {
  plan: Plan
  trips: Trip[]
  orders: PlanOrder[]
  outlets: Outlet[]
  vehicles: Vehicle[]
  drivers: Driver[]
  /** Vehicle to the reason it may not be used. */
  blocked: Record<string, string>
  warehouse: Warehouse
  activity: ActivityEntry[]
  can_override: boolean
}
export interface LayoutDoc {
  trips: { vehicle: string; name?: string; stops: { outlet: string; orders: string[]; locked?: boolean }[] }[]
  unassigned: UnassignedJob[]
}
export interface PlanSummaryDoc {
  name: string
  plan_name: string
  movement_date: string
  status: PlanStatus
  trips: number
  selected: number
  assigned: number
  volume_utilization: number
  weight_utilization: number
  distance_km: number
  created_by: string
}

export type StopOutcome = 'Delivered' | 'Partial' | 'Failed'
export interface TripStop {
  idx: number
  outlet: string
  outlet_name: string
  latitude: number
  longitude: number
  orders: string[]
  planned_arrival: string
  planned_departure: string
  actual_arrival?: string
  actual_departure?: string
  outcome?: StopOutcome
  delivered_qty?: number
  note?: string
  locked?: boolean
}

export interface Trip extends FrappeDoc {
  plan: string
  vehicle: string
  driver: string
  status: TripStatus
  movement_date: string
  /** Fractions of capacity: 0.85 means 85%. */
  volume_utilization: number
  weight_utilization: number
  total_cbm: number
  total_weight_kg: number
  planned_distance_km: number
  actual_distance_km?: number
  planned_start: string
  planned_end: string
  actual_start?: string
  actual_end?: string
  start_odometer?: number
  end_odometer?: number
  delay_reason?: string
  delay_note?: string
  override_reason?: string
  override_by?: string
  cancel_reason?: string
  loading_started_at?: string
  /** Where the trip starts. Trips of the planner take it from their plan. */
  warehouse?: string
  /** Checked lines of the load list, see `loadList` in domain/trip. */
  loaded?: string[]
  stops: TripStop[]
}
export interface TripSummaryDoc {
  name: string
  plan: string
  plan_name: string
  movement_date: string
  status: TripStatus
  vehicle: string
  vehicle_type: string
  driver_name: string
  jobs: number
  stops: number
  stops_done: number
  load_lines: number
  loaded_lines: number
  volume_utilization: number
  weight_utilization: number
  overridden: boolean
  planned_start: string
  planned_end: string
  actual_start?: string
  actual_end?: string
  late_minutes: number | null
  delay_reason?: string
}
export interface TripDetailDoc {
  trip: Trip
  plan: { name: string; plan_name: string; status: PlanStatus; warehouse: string }
  orders: DistributionOrder[]
  vehicle: Pick<Vehicle, 'name' | 'vehicle_type' | 'cbm' | 'payload_t'>
  driver: { driver_name: string; employee_id: string; phone: string }
  /** Highest closing odometer of this vehicle so far. */
  last_odometer: number | null
  activity: ActivityEntry[]
  /** What a step could not finish, in words for the user. */
  notes?: string[]
}

// ---- Integration, reporting, workspace --------------------------------------

export interface StagedOrder {
  reference_number: string
  outlet: string
  shipment_date: string
  order_category: OrderCategory
  service_type?: string
  source_address?: string
  address_type?: string
  remarks?: string
  items: { item_code: string; qty: number; weight_kg?: number; length_cm?: number; width_cm?: number }[]
}
export interface BatchIssue {
  code: 'unknown_item' | 'unknown_outlet' | 'reference_exists' | 'invalid'
  /** The item number, outlet code or reference concerned. */
  value: string
  orders: number
}

export interface ImportBatch extends FrappeDoc {
  /** WMS document id or file name. */
  source_ref: string
  source: 'WMS' | 'Excel'
  received_at: string
  order_count: number
  line_count: number
  status: 'Accepted' | 'Needs fix' | 'Duplicate'
  message?: string
  issues?: BatchIssue[]
  /** Orders held back until the batch is fixed. Kept on the server, not sent in lists. */
  staged?: StagedOrder[]
}

export interface TmsSettings extends FrappeDoc {
  delay_reasons: string[]
  late_threshold_minutes: number
  capacity_override_roles: Role[]
}

export interface KpiResult {
  from_date: string
  to_date: string
  pending_orders: number
  planned_orders: number
  trips: number
  avg_volume_utilization: number
  avg_weight_utilization: number
  stops: number
  distance_km: number
  on_time_rate: number | null
  /** Trips behind `on_time_rate`. */
  closed_trips: number
}
export interface DayTripDoc extends Pick<Trip, 'name' | 'plan' | 'vehicle' | 'status' | 'volume_utilization' | 'weight_utilization' | 'total_cbm' | 'total_weight_kg' | 'planned_start' | 'planned_end'> {
  driver_name: string
  capacity_cbm: number
  payload_kg: number
  jobs: number
  stops: Pick<TripStop, 'outlet' | 'outlet_name' | 'latitude' | 'longitude' | 'outcome' | 'planned_arrival' | 'actual_arrival'>[]
  /** Last known place of a truck on the road, from its telematics unit. Heading in degrees, 0 is north. */
  position?: { latitude: number; longitude: number; heading?: number; at: string }
}
/** One day in the Control Tower. */
export interface DayDoc {
  /** Time of the answer, Asia/Muscat. */
  now: string
  kpi: KpiResult
  /** Orders of the day that have reached each step. */
  flow: { received: number; validated: number; planned: number; finalized: number; dispatched: number; closed: number }
  warehouse: Pick<Warehouse, 'warehouse_name' | 'latitude' | 'longitude'>
  trips: DayTripDoc[]
}
/** One line of the Trip List report. Draft and cancelled trips are never part of it. */
export interface TripReportDoc
  extends Pick<Trip, 'name' | 'plan' | 'movement_date' | 'status' | 'vehicle' | 'total_cbm' | 'total_weight_kg' | 'volume_utilization' | 'weight_utilization' | 'planned_start' | 'planned_end' | 'actual_start' | 'actual_end' | 'delay_reason' | 'delay_note' | 'start_odometer' | 'end_odometer' | 'actual_distance_km' | 'planned_distance_km' | 'override_reason' | 'override_by'> {
  customer: string
  customer_name: string
  /** Outlet names in driving order. */
  locations: string[]
  /** Item lines. */
  items: number
  jobs: number
  qty: number
  jobs_delivered: number
  jobs_partial: number
  jobs_failed: number
  stops: number
  stops_done: number
  driver: string
  driver_name: string
  employee_id: string
  vehicle_type: string
  payload_kg: number
  capacity_cbm: number
  /** What only the client's own report layouts show. */
  order_numbers: string[]
  references: string[]
  loading_started_at?: string
  /** Minutes between arrival and departure, over all stops. */
  unloading_minutes: number
  warehouse_name: string
  owner?: string
  creation?: string
}

export interface SavedView extends FrappeDoc {
  screen: 'orders' | 'items' | 'reports'
  label: string
  /** Opaque to the backend: search params and column choices of the screen. */
  state: string
}

export const ROLES = ['Planner', 'Dispatcher', 'Manager', 'Admin'] as const
export type Role = (typeof ROLES)[number]
export interface Session {
  user: string
  full_name: string
  roles: Role[]
  /** Business date in Asia/Muscat, supplied by the backend. */
  today: string
  /** Server clock when the session was read, `YYYY-MM-DD HH:mm:ss`. Without it the device clock is used. */
  now?: string
  demo: boolean
  /** Set when the app works directly on ERPNext records. */
  live?: boolean
}

export interface AttentionItem {
  kind: 'item_data' | 'unassigned' | 'no_coordinates' | 'import' | 'vehicle_expiry' | 'driver_expiry' | 'driver_id' | 'trip_open' | 'trip_record' | 'over_capacity' | 'draft_plan'
  count: number
  /** Plan, outlet or date the item belongs to. */
  ref?: string
  label?: string
}

// ---- Runtime schemas for data crossing the transport ------------------------

const num = z.number()
const optNum = z.nullish(z.number())
const optStr = z.nullish(z.string())

export const orderItemSchema = z.object({
  item_code: z.string(),
  description: z.optional(z.string()),
  qty: num,
  delivered_qty: z.optional(num),
  length_cm: optNum,
  width_cm: optNum,
  height_cm: optNum,
  weight_kg: optNum,
  cbm: optNum,
  cargo_type: cargoTypeSchema,
  measured: z.optional(z.boolean()),
}) satisfies z.ZodMiniType<DistributionOrderItem>

const orderBase = {
  ...frappeDocShape,
  reference_number: z.string(),
  source_ref: z.optional(z.string()),
  customer: z.string(),
  brand: z.optional(z.string()),
  outlet: z.string(),
  shipment_date: z.string(),
  order_category: z.enum(['Delivery', 'Pickup']),
  service_type: z.optional(z.string()),
  source_address: z.optional(z.string()),
  destination_address: z.string(),
  address_type: z.optional(z.string()),
  remarks: z.optional(z.string()),
  status: z.enum(ORDER_STATUSES),
  cargo_types: z.array(cargoTypeSchema),
  total_qty: num,
  total_cbm: num,
  total_weight_kg: num,
  outlet_name: z.optional(z.string()),
  brand_name: z.optional(z.string()),
  region: z.optional(z.string()),
  plan: optStr,
  trip: optStr,
  split_from: optStr,
  warehouse_order: optStr,
  warehouse_status: optStr,
  cancel_reason: optStr,
}
export const orderSchema = z.object({ ...orderBase, items: z.array(orderItemSchema) }) satisfies z.ZodMiniType<DistributionOrder>
export const orderListRowSchema = z.object({ ...orderBase, line_count: num }) satisfies z.ZodMiniType<OrderListRow>

export const itemSchema = z.object({
  ...frappeDocShape,
  item_code: z.string(),
  description: z.string(),
  packaging_type: z.string(),
  length_cm: optNum,
  width_cm: optNum,
  height_cm: optNum,
  weight_kg: optNum,
  cbm: optNum,
  cargo_type: cargoTypeSchema,
}) satisfies z.ZodMiniType<Item>

export const pageSchema = <T>(row: z.ZodMiniType<T>) =>
  z.object({ rows: z.array(row), total: z.number(), next_cursor: z.nullish(z.string()) })

const str = z.string()
// Frappe sends empty fields as null, checkboxes as 0 or 1, and times as `6:30:00`.
const text = z.pipe(z.optional(z.nullable(str)), z.transform((v): string | undefined => v ?? undefined))
const flag = z.pipe(z.union([z.boolean(), z.number()]), z.transform((v): boolean => !!v))
const shortTime = (v: string) => v.padStart(v.split(':').length === 3 ? 8 : 5, '0').slice(0, 5)
const time = z.pipe(str, z.transform(shortTime))
const optTime = z.pipe(z.optional(z.nullable(str)), z.transform((v): string | undefined => (v ? shortTime(v) : undefined)))
const strings = z.array(str)

export const customerSchema = z.object({ ...frappeDocShape, customer_name: str }) satisfies z.ZodMiniType<Customer>
export const brandSchema = z.object({ ...frappeDocShape, brand_name: str, customer: str }) satisfies z.ZodMiniType<Brand>
export const outletSchema = z.object({
  ...frappeDocShape, outlet_name: str, customer: str, brand: str, region: str, latitude: optNum, longitude: optNum, window_start: optTime, window_end: optTime, required_permit: optStr,
}) satisfies z.ZodMiniType<Outlet>
export const vehicleSchema = z.object({
  ...frappeDocShape, vehicle_type: str, payload_t: num, length_m: num, width_m: num, height_m: num, cbm: num, status: z.enum(VEHICLE_STATUSES), permits: strings,
  shift_start: time, shift_end: time, overnight_allowed: flag, default_driver: text, approved_customers: strings, audit_certificate: text, audit_expiry: text, audit_optional: z.optional(z.boolean()),
  temperature_capability: z.array(cargoTypeSchema), telematics_id: text,
}) satisfies z.ZodMiniType<Vehicle>
export const driverSchema = z.object({
  ...frappeDocShape, driver_name: str, employee_id: str, phone: text, licence_no: text, licence_expiry: text, permits: strings, approved_customers: strings,
  shift_start: time, shift_end: time, status: z.enum(DRIVER_STATUSES),
}) satisfies z.ZodMiniType<Driver>
export const templateSchema = z.object({
  ...frappeDocShape, template_name: str, customer: str, order_type: z.enum(['Delivery', 'Pickup']), warehouse: str, fill_ratio: num, average_speed_kmh: num, max_jobs_per_trip: num,
  overnight: flag, driver_shift_start: time, driver_shift_end: time, address_window_start: time, address_window_end: time, fixed_minutes_per_stop: num, variable_minutes_per_unit: num,
}) satisfies z.ZodMiniType<PlanningTemplate>
export const settingsSchema = z.object({ ...frappeDocShape, delay_reasons: strings, late_threshold_minutes: num, capacity_override_roles: z.array(z.enum(ROLES)) }) satisfies z.ZodMiniType<TmsSettings>
