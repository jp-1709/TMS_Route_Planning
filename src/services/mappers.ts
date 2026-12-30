import { itemIssues, round } from '@/domain/cbm'
import type { ItemRow, OrderDetail, OrderLine, OrderRow, OutletRef, TripSummary } from './models'
import type { ActivityEntry, DistributionOrder, DistributionOrderItem, Item, OrderListRow, Outlet, Plan, Trip, Vehicle } from './types'

type OrderHead = Omit<DistributionOrder, 'items'>

function head(o: OrderHead, lines: number): OrderRow {
  return {
    id: o.name,
    modified: o.modified,
    reference: o.reference_number,
    customer: o.customer,
    outletCode: o.outlet,
    outletName: o.outlet_name ?? o.outlet,
    brand: o.brand_name ?? o.brand ?? '',
    region: o.region ?? '',
    source: o.source_address ?? '',
    destination: o.destination_address,
    shipmentDate: o.shipment_date,
    category: o.order_category,
    cargoTypes: o.cargo_types,
    lines,
    qty: o.total_qty,
    cbm: o.total_cbm,
    weightKg: o.total_weight_kg,
    status: o.status,
    planId: o.plan ?? null,
    tripId: o.trip ?? null,
    warehouseOrder: o.warehouse_order ?? '',
    warehouseStatus: o.warehouse_status ?? '',
  }
}

export const toOrderRow = (o: OrderListRow): OrderRow => head(o, o.line_count)

export const toOrderLine = (l: DistributionOrderItem): OrderLine => ({
  itemCode: l.item_code,
  description: l.description ?? '',
  qty: l.qty,
  deliveredQty: l.delivered_qty ?? null,
  unitCbm: l.cbm ?? null,
  unitWeightKg: l.weight_kg ?? null,
  cbm: l.cbm == null ? null : round(l.cbm * l.qty, 4),
  weightKg: l.weight_kg == null ? null : round(l.weight_kg * l.qty, 2),
  cargoType: l.cargo_type,
})

export interface OrderDetailDoc {
  order: DistributionOrder
  plan: Pick<Plan, 'name' | 'plan_name' | 'status' | 'unassigned'> | null
  trip: Trip | null
  driver_name: string | null
  vehicle: Pick<Vehicle, 'cbm' | 'payload_t'> | null
  activity: ActivityEntry[]
}

function tripSummary(trip: Trip, { driver_name: driver, vehicle }: OrderDetailDoc, order: string): TripSummary {
  return {
    id: trip.name,
    status: trip.status,
    vehicle: trip.vehicle,
    driver: driver ?? trip.driver,
    cbm: trip.total_cbm,
    capacityCbm: vehicle?.cbm ?? 0,
    weightKg: trip.total_weight_kg,
    capacityKg: (vehicle?.payload_t ?? 0) * 1000,
    stopNumber: trip.stops.findIndex((s) => s.orders.includes(order)) + 1,
    stopCount: trip.stops.length,
  }
}

export function toOrderDetail(d: OrderDetailDoc): OrderDetail {
  const o = d.order
  const job = d.plan?.unassigned.find((u) => u.order === o.name)
  return {
    ...head(o, o.items.length),
    serviceType: o.service_type ?? '',
    addressType: o.address_type ?? '',
    remarks: o.remarks ?? '',
    splitFrom: o.split_from ?? null,
    cancelReason: o.cancel_reason ?? null,
    createdAt: o.creation,
    items: o.items.map(toOrderLine),
    plan: d.plan && { id: d.plan.name, name: d.plan.plan_name, status: d.plan.status },
    trip: d.trip && tripSummary(d.trip, d, o.name),
    unassigned: job ? { code: job.code, detail: job.detail } : null,
    activity: d.activity,
  }
}

export const toItemRow = (i: Item): ItemRow => ({
  id: i.name,
  modified: i.modified,
  code: i.item_code,
  description: i.description,
  packagingType: i.packaging_type,
  lengthCm: i.length_cm ?? null,
  widthCm: i.width_cm ?? null,
  heightCm: i.height_cm ?? null,
  weightKg: i.weight_kg ?? null,
  cbm: i.cbm ?? null,
  cargoType: i.cargo_type,
  issues: itemIssues(i),
})

export type ItemFields = Pick<ItemRow, 'description' | 'packagingType' | 'lengthCm' | 'widthCm' | 'heightCm' | 'weightKg' | 'cargoType'>

const ITEM_FIELD: Record<keyof ItemFields, keyof Item> = {
  description: 'description',
  packagingType: 'packaging_type',
  lengthCm: 'length_cm',
  widthCm: 'width_cm',
  heightCm: 'height_cm',
  weightKg: 'weight_kg',
  cargoType: 'cargo_type',
}

export const fromItemFields = (patch: Partial<ItemFields>): Partial<Item> =>
  Object.fromEntries(Object.entries(patch).map(([k, v]) => [ITEM_FIELD[k as keyof ItemFields], v]))

export const toOutletRef = (o: Outlet, brandName: string): OutletRef => ({
  code: o.name,
  name: o.outlet_name,
  brand: o.brand,
  brandName,
  customer: o.customer,
  region: o.region,
})
