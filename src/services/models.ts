import type { OrderStatus } from '@/domain/status'
import type { ItemIssue } from '@/domain/cbm'
import type { Job, Layout, PlanContext, PlanRules, Truck } from '@/domain/planning'
import type { PlanStatus } from '@/domain/status'
import type { LoadStop } from '@/domain/trip'
import type { Camel } from './camel'
import type { DayDoc, DayTripDoc, KpiResult, TripReportDoc, PlanSummaryDoc, TripDetailDoc, TripStop, Trip, TripSummaryDoc } from './types'
import type { Brand, Customer, Driver, ImportBatch, Outlet, PlanningTemplate, TmsSettings, Vehicle } from './types'
import type { ActivityEntry, CargoType, OrderCategory, UnassignedCode } from './types'

/** Shapes the components use. Mapped from DocTypes in mappers.ts so renamed fields stop there. */
export interface OrderRow {
  id: string
  modified: string | undefined
  reference: string
  customer: string
  outletCode: string
  outletName: string
  brand: string
  region: string
  source: string
  destination: string
  shipmentDate: string
  category: OrderCategory
  cargoTypes: CargoType[]
  lines: number
  qty: number
  cbm: number
  weightKg: number
  status: OrderStatus
  planId: string | null
  tripId: string | null
  /** Empty when the order did not come from the warehouse. */
  warehouseOrder: string
  warehouseStatus: string
}

export interface OrderLine {
  itemCode: string
  description: string
  qty: number
  deliveredQty: number | null
  unitCbm: number | null
  unitWeightKg: number | null
  cbm: number | null
  weightKg: number | null
  cargoType: CargoType
}

export interface TripSummary {
  id: string
  status: string
  vehicle: string
  driver: string
  /** Load and capacity in m³ and kg. */
  cbm: number
  capacityCbm: number
  weightKg: number
  capacityKg: number
  stopNumber: number
  stopCount: number
}

export interface OrderDetail extends OrderRow {
  serviceType: string
  addressType: string
  remarks: string
  splitFrom: string | null
  cancelReason: string | null
  createdAt: string | undefined
  items: OrderLine[]
  plan: { id: string; name: string; status: string } | null
  trip: TripSummary | null
  unassigned: { code: UnassignedCode; detail: string } | null
  activity: ActivityEntry[]
}

export interface ItemRow {
  id: string
  modified: string | undefined
  code: string
  description: string
  packagingType: string
  lengthCm: number | null
  widthCm: number | null
  heightCm: number | null
  weightKg: number | null
  cbm: number | null
  cargoType: CargoType
  issues: ItemIssue[]
}

export interface OutletRef {
  code: string
  name: string
  brand: string
  brandName: string
  customer: string
  region: string
}

export interface DraftPlan {
  id: string
  name: string
  movementDate: string
  jobs: number
}

export interface BulkResult {
  done: string[]
  failed: { id: string; message: string }[]
}

export type CustomerModel = Camel<Customer>
export type BrandModel = Camel<Brand>
export type OutletModel = Camel<Outlet>
export type VehicleModel = Camel<Vehicle>
export type DriverModel = Camel<Driver>
export type TemplateModel = Camel<PlanningTemplate>
export type SettingsModel = Camel<TmsSettings>
export type BatchModel = Omit<Camel<ImportBatch>, 'staged'>

export type PlanRow = Camel<PlanSummaryDoc>
export interface PlanJob extends Job {
  received: string
  /** Locked plan that left this order unassigned. */
  leftOver?: string
}
export interface NewPlan {
  name: string
  customer: string
  warehouse: string
  date: string
  template: string
  rules: PlanRules
  fleet: { vehicle: string; driver: string }[]
  jobs: string[]
}
export interface BoardModel {
  id: string
  name: string
  date: string
  status: PlanStatus
  modified: string
  cancelReason?: string
  ctx: PlanContext
  trucks: Truck[]
  /** Every job of the plan. Each is on a trip or unassigned. */
  selected: string[]
  layout: Layout
  warehouse: string
  activity: ActivityEntry[]
  canOverride: boolean
}

// ---- Trips ----
export type TripRow = Camel<TripSummaryDoc>
export interface TripOrder {
  id: string
  reference: string
  status: OrderStatus
  items: { code: string; description: string; cargo: CargoType; qty: number; delivered: number | null }[]
}
export type TripStopModel = Omit<Camel<TripStop>, 'orders'> & { orders: TripOrder[]; qty: number }
export type TripModel = Omit<Camel<Trip>, 'stops' | 'plan' | 'driver' | 'loaded' | 'modified'> & {
  modified: string
  stops: TripStopModel[]
  plan: Camel<TripDetailDoc['plan']>
  truck: Camel<TripDetailDoc['vehicle']>
  driver: Camel<TripDetailDoc['driver']>
  lastOdometer: number | null
  loaded: string[]
  notes?: string[]
  /** The load list, last stop first. */
  load: LoadStop[]
  activity: ActivityEntry[]
}
export interface StopRecord {
  outlet: string
  actualArrival: string
  actualDeparture: string
  note: string
  /** Who signed for the goods. ERPNext needs it to verify the proof of delivery. */
  receivedBy?: string
  /** Lines that were not delivered in full, by position in their order. */
  short: { order: string; line: number; qty: number }[]
}

// ---- Control Tower and reports ----
export type DayTrip = Omit<Camel<DayTripDoc>, 'stops'> & { stops: Camel<DayTripDoc['stops'][number]>[] }
export type DayModel = Omit<DayDoc, 'kpi' | 'trips'> & { kpi: Camel<KpiResult>; trips: DayTrip[] }
/** Kept in the server's field names: the reports hand these lines on to the shared rules in domain/report.ts. */
export type ReportTrip = TripReportDoc
