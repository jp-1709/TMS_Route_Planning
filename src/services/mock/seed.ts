import { loadList } from '@/domain/trip'
import { loadTotals, round } from '@/domain/cbm'
import { isOverCapacity, utilization } from '@/domain/utilization'
import { addDays, addMinutes, minutesBetween } from '@/lib/time'
import type { OrderStatus, PlanStatus, TripStatus } from '@/domain/status'
import { PLAN_RULES, type PlanRuleFields } from '../types'
import type { CargoType, DistributionOrder, DistributionOrderItem, ImportBatch, Item, Plan, StagedOrder, Trip, UnassignedJob, Vehicle } from '../types'
import * as masters from './masters'
import { buildItems, CUSTOMER, type RouteGroup, type SeedOutlet } from './masters'
import { createRng } from './rng'
import { stopsFor, tripFigures } from './tripEstimate'
import { toContext, toPlanOrder, toTruck } from '../plan-mapping'

/** Demo business date. Fixed so that the demo plan for 23 Dec 2026 is always "tomorrow". */
export const DEMO_TODAY = '2026-12-22'
export const DEMO_PLAN = 'ILSKFC23122026'

const DELAY_REASONS = ['Traffic', 'Outlet not ready', 'Loading delay', 'Vehicle breakdown', 'Weather', 'Road closure']

export function buildSeed() {
  const rng = createRng(3581)
  // Copies: the demo edits its masters, and a reset has to find the originals.
  const { brands, customers, drivers, outlets, template, vehicles, warehouses, settings } = structuredClone({
    brands: masters.brands, customers: masters.customers, drivers: masters.drivers, outlets: masters.outlets, template: masters.template, vehicles: masters.vehicles, warehouses: masters.warehouses, settings: masters.settings,
  })
  const items = buildItems(rng)
  const usable = items.filter((i) => i.cbm && i.weight_kg && i.length_cm! < 200 && i.weight_kg < 80)
  const orders: DistributionOrder[] = []
  const trips: Trip[] = []
  const plans: Plan[] = []
  const warehouse = warehouses[0]!
  const vehicle = (name: string) => vehicles.find((v) => v.name === name)!
  const rules = Object.fromEntries(PLAN_RULES.map((k) => [k, template[k]])) as unknown as PlanRuleFields
  const figures = (list: DistributionOrder[], v: Vehicle, date: string) => {
    const ctx = toContext(list.map(toPlanOrder), outlets, warehouse, rules)
    return tripFigures(ctx, toTruck(v, drivers.find((d) => d.name === v.default_driver)), stopsFor(ctx, list.map((o) => o.name)), date)
  }
  const onRoute = (...routes: RouteGroup[]) => outlets.filter((o) => routes.includes(o.route) && o.latitude != null)

  let orderNo = 26470
  let reference = 20168210
  let tripNo = 1236
  let planNo = 412

  const line = (item: Item, qty: number): DistributionOrderItem => ({
    item_code: item.item_code,
    description: item.description,
    qty,
    length_cm: item.length_cm,
    width_cm: item.width_cm,
    height_cm: item.height_cm,
    weight_kg: item.weight_kg,
    cbm: item.cbm,
    cargo_type: item.cargo_type,
  })

  function addOrder(outlet: SeedOutlet, date: string, lines: DistributionOrderItem[], status: OrderStatus, receivedAt: string): DistributionOrder {
    const order: DistributionOrder = {
      name: `O${String(orderNo++).padStart(6, '0')}`,
      owner: 'wms.integration@demo',
      creation: `${receivedAt}.000000`,
      modified: `${receivedAt}.000000`,
      docstatus: 0,
      reference_number: String((reference += rng.int(1, 3))),
      source_ref: `WMS-${reference}`,
      customer: CUSTOMER,
      brand: outlet.brand,
      outlet: outlet.name,
      shipment_date: date,
      order_category: 'Delivery',
      service_type: 'Scheduled',
      source_address: warehouse.address_code,
      destination_address: outlet.name,
      address_type: 'Address Book',
      remarks: rng.chance(0.08) ? rng.pick(['Deliver before 11:00', 'Call the outlet manager on arrival', 'Rear entrance only']) : '',
      status,
      cargo_types: [...new Set(lines.map((l) => l.cargo_type))],
      ...loadTotals(lines),
      items: lines,
      outlet_name: outlet.outlet_name,
      brand_name: brands.find((b) => b.name === outlet.brand)!.brand_name,
      region: outlet.region,
      plan: null,
      trip: null,
    }
    orders.push(order)
    return order
  }

  /** Order lines that add up to about `cbm`, using only cargo types the truck can carry. */
  function linesFor(cbm: number, cargo: readonly CargoType[]): DistributionOrderItem[] {
    const types = rng.sample(cargo, rng.pick([1, 1, 2, 2, 3]))
    const pool = usable.filter((i) => types.includes(i.cargo_type))
    const picked = rng.sample(pool, rng.int(2, 6))
    return picked.map((item) => line(item, Math.max(1, Math.round((cbm / picked.length) * rng.float(0.8, 1.2) / item.cbm!))))
  }

  interface TripSpec {
    vehicle: Vehicle
    stops: SeedOutlet[]
    jobs: number
    fill: number
  }
  interface PlanSpec {
    name: string
    date: string
    status: PlanStatus
    trips: TripSpec[]
    extraVehicles?: string[]
  }
  const TRIP_STATUS: Record<PlanStatus, TripStatus> = { Draft: 'Draft', Finalized: 'Planned', Dispatched: 'Dispatched', Completed: 'Completed', Cancelled: 'Cancelled' }
  const ORDER_STATUS: Record<PlanStatus, OrderStatus> = { Draft: 'Pending', Finalized: 'Scheduled', Dispatched: 'In Transit', Completed: 'Completed', Cancelled: 'Pending' }

  function addPlan(spec: PlanSpec): Plan {
    const received = addDays(spec.date, -1)
    const names = [...spec.trips.map((t) => t.vehicle.name), ...(spec.extraVehicles ?? [])]
    const plan: Plan = {
      name: `P${String(planNo++).padStart(5, '0')}`,
      owner: 'planner@demo',
      creation: `${received} 13:40:00.000000`,
      modified: `${received} 14:00:00.000000`,
      docstatus: 0,
      plan_name: spec.name,
      customer: CUSTOMER,
      warehouse: warehouse.name,
      movement_date: spec.date,
      status: spec.status,
      template: template.name,
      ...rules,
      vehicles: names,
      drivers: names.map((n) => vehicle(n).default_driver!),
      orders: [],
      unassigned: [],
      trips: [],
      estimated_start: `${spec.date} 06:30:00`,
    }
    for (const t of spec.trips) {
      const target = (t.vehicle.cbm * t.fill) / t.jobs
      const tripOrders = Array.from({ length: t.jobs }, (_, i) =>
        addOrder(
          t.stops[i % t.stops.length]!,
          spec.date,
          linesFor(target * rng.float(0.7, 1.3), t.vehicle.temperature_capability),
          ORDER_STATUS[spec.status],
          `${received} ${String(rng.int(9, 12)).padStart(2, '0')}:${String(rng.int(0, 59)).padStart(2, '0')}:00`,
        ),
      )
      // Dense stock reaches the payload before the volume. Only the one deliberate overload may pass it.
      const payload = t.vehicle.payload_t * 1000
      const weight = tripOrders.reduce((n, o) => n + o.total_weight_kg, 0)
      if (t.fill <= 1 && weight > payload * 0.94) {
        for (const o of tripOrders) {
          for (const l of o.items) l.qty = Math.max(1, Math.floor((l.qty * payload * 0.92) / weight))
          Object.assign(o, loadTotals(o.items))
        }
      }
      const trip: Trip = {
        name: `T${String(tripNo++).padStart(6, '0')}`,
        owner: 'planner@demo',
        creation: plan.creation,
        modified: plan.modified,
        docstatus: 0,
        plan: plan.name,
        vehicle: t.vehicle.name,
        driver: t.vehicle.default_driver!,
        status: TRIP_STATUS[spec.status],
        movement_date: spec.date,
        ...figures(tripOrders, t.vehicle, spec.date),
      }
      for (const o of tripOrders) Object.assign(o, { plan: plan.name, trip: trip.name })
      plan.orders.push(...tripOrders.map((o) => o.name))
      plan.trips.push(trip.name)
      trips.push(trip)
    }
    plans.push(plan)
    return plan
  }

  // ---- History: 1 to 21 December, three trips a day, all closed -------------

  const odometer = new Map(vehicles.map((v, i) => [v.name, 41_200 + i * 17_350]))
  const historyFleet = ['1765YM', '5632MR', '6880AK', '4620YM', '5398BA', '1956RH', '2131DS']
  const farRoutes: [RouteGroup, string][] = [['sur', '6880AK'], ['ibri', '5632MR'], ['batinah', '1956RH'], ['nizwa', '1765YM']]

  for (let day = 21; day >= 1; day--) {
    const date = addDays(DEMO_TODAY, -day)
    const [far, farVehicle] = farRoutes[day % farRoutes.length]!
    const cityFleet = rng.sample(historyFleet.filter((v) => v !== farVehicle), 2)
    const overloaded = day === 13
    const plan = addPlan({
      name: `ILSQSR${date.slice(8)}${date.slice(5, 7)}${date.slice(0, 4)}`,
      date,
      status: 'Completed',
      trips: [
        { vehicle: vehicle(cityFleet[0]!), stops: rng.sample(onRoute('muscat-west', 'muscat-central'), 8), jobs: rng.int(18, 23), fill: rng.float(0.58, 0.88) },
        { vehicle: vehicle(cityFleet[1]!), stops: rng.sample(onRoute('muscat-east'), 7), jobs: rng.int(16, 21), fill: overloaded ? 1.09 : rng.float(0.5, 0.86) },
        { vehicle: vehicle(farVehicle), stops: onRoute(far), jobs: rng.int(10, 14), fill: rng.float(0.45, 0.8) },
      ],
    })
    for (const name of plan.trips) {
      const trip = trips.find((t) => t.name === name)!
      const planned = minutesBetween(trip.planned_start, trip.planned_end)
      const late = rng.chance(0.24)
      const slip = late ? rng.int(18, 88) : rng.int(-22, 14)
      const start = odometer.get(trip.vehicle)!
      trip.actual_start = addMinutes(trip.planned_start, rng.int(-5, 6))
      trip.actual_end = addMinutes(trip.actual_start, planned + slip)
      trip.start_odometer = start
      trip.end_odometer = start + Math.round(trip.planned_distance_km * rng.float(0.98, 1.09))
      trip.actual_distance_km = trip.end_odometer - start
      odometer.set(trip.vehicle, trip.end_odometer + rng.int(2, 9))
      if (slip > 15) trip.delay_reason = rng.pick(DELAY_REASONS)
      if (isOverCapacity(trip.volume_utilization, trip.weight_utilization)) {
        trip.override_reason = 'Weekend promotion stock. Outlet confirmed floor loading of light packaging.'
        trip.override_by = 'manager@demo'
      }
      trip.modified = `${trip.actual_end}.000000`
      for (const stop of trip.stops) {
        stop.actual_arrival = addMinutes(stop.planned_arrival, Math.round((slip * stop.idx) / trip.stops.length))
        stop.actual_departure = addMinutes(stop.planned_departure, Math.round((slip * stop.idx) / trip.stops.length))
        stop.outcome = 'Delivered'
        for (const id of stop.orders) {
          const order = orders.find((o) => o.name === id)!
          const roll = rng.next()
          order.status = roll < 0.012 ? 'Failed' : roll < 0.04 ? 'Partially Delivered' : 'Completed'
          for (const l of order.items) l.delivered_qty = order.status === 'Failed' ? 0 : l.qty
          if (order.status === 'Partially Delivered') order.items[0]!.delivered_qty = Math.floor(order.items[0]!.qty / 2)
          if (order.status !== 'Completed') stop.outcome = 'Partial'
          order.modified = `${stop.actual_departure}.000000`
        }
        stop.delivered_qty = stop.orders.reduce((n, id) => n + orders.find((o) => o.name === id)!.items.reduce((q, l) => q + (l.delivered_qty ?? 0), 0), 0)
      }
    }
  }

  // ---- Today: on the road ---------------------------------------------------

  const today = addPlan({
    name: 'ILSQSR22122026',
    date: DEMO_TODAY,
    status: 'Dispatched',
    trips: [
      { vehicle: vehicle('5632MR'), stops: onRoute('muscat-west', 'muscat-central').slice(0, 9), jobs: 24, fill: 0.82 },
      { vehicle: vehicle('6880AK'), stops: onRoute('nizwa', 'batinah').slice(0, 5), jobs: 14, fill: 0.71 },
      { vehicle: vehicle('1765YM'), stops: onRoute('muscat-east').slice(0, 8), jobs: 18, fill: 0.88 },
    ],
  })
  for (const trip of trips.filter((t) => t.plan === today.name)) {
    trip.actual_start = `${DEMO_TODAY} 06:3${rng.int(0, 9)}:00`
    trip.start_odometer = odometer.get(trip.vehicle)!
    trip.loaded = loadList(trip.stops.map((s) => ({ outlet: s.outlet, name: s.outlet_name, lines: s.orders.flatMap((id) => orders.find((o) => o.name === id)!.items.map((l) => ({ code: l.item_code, description: '', cargo: l.cargo_type, qty: l.qty }))) }))).flatMap((s) => s.keys)
    // It is about 14:05. Stops planned well before that have a result.
    const slip = trip.vehicle === '1765YM' ? 34 : 6
    for (const stop of trip.stops.filter((s) => addMinutes(s.planned_departure, slip + 10) < `${DEMO_TODAY} 14:00:00`)) {
      const served = orders.filter((o) => stop.orders.includes(o.name))
      Object.assign(stop, { actual_arrival: addMinutes(stop.planned_arrival, slip), actual_departure: addMinutes(stop.planned_departure, slip), outcome: 'Delivered', delivered_qty: served.reduce((n, o) => n + o.total_qty, 0) })
      for (const o of served) {
        o.status = 'Completed'
        for (const l of o.items) l.delivered_qty = l.qty
      }
    }
  }

  // ---- Tomorrow: the demo draft, 119 of 124 jobs on four trips ---------------

  tripNo = 1303
  const west = onRoute('muscat-west')
  const central = onRoute('muscat-central')
  const east = onRoute('muscat-east')
  const demoDate = addDays(DEMO_TODAY, 1)
  orderNo = 27640
  const demo = addPlan({
    name: DEMO_PLAN,
    date: demoDate,
    status: 'Draft',
    extraVehicles: ['7441YB'],
    trips: [
      { vehicle: vehicle('4620YM'), stops: west, jobs: 40, fill: 0.84 },
      { vehicle: vehicle('2131DS'), stops: onRoute('sur'), jobs: 12, fill: 0.95 },
      { vehicle: vehicle('5398BA'), stops: central, jobs: 34, fill: 0.77 },
      { vehicle: vehicle('1956RH'), stops: east, jobs: 33, fill: 0.95 },
    ],
  })
  const received = `${DEMO_TODAY} 11:20:00`
  const outletNamed = (name: string) => outlets.find((o) => o.outlet_name === name)!
  const leave = (o: DistributionOrder, code: UnassignedJob['code'], detail: string) => {
    o.plan = demo.name
    demo.orders.push(o.name)
    demo.unassigned.push({ order: o.name, code, detail })
  }
  const overflow = (outlet: string, tripIndex: number, cbm: number) => {
    const trip = trips.find((t) => t.name === demo.trips[tripIndex])!
    const o = addOrder(outletNamed(outlet), demoDate, linesFor(cbm, ['Frozen']), 'Pending', received)
    const truck = vehicle(trip.vehicle)
    const volume = utilization(trip.total_cbm + o.total_cbm, truck.cbm)
    const weight = utilization(trip.total_weight_kg + o.total_weight_kg, truck.payload_t * 1000)
    const [ratio, measure] = volume >= weight ? [volume, 'volume'] : [weight, 'weight']
    leave(o, 'capacity', `Would take ${truck.name} to ${round(ratio * 100, 1)}% ${measure}`)
  }
  overflow('KFC Sur', 1, 3.4)
  overflow('KFC Ruwi New', 3, 3.9)
  leave(addOrder(outletNamed('KFC Nizwa'), demoDate, linesFor(1.1, ['Frozen']), 'Pending', received), 'permit', 'No selected vehicle holds the NIZWA REGION permit')
  leave(addOrder(outletNamed('Pizza Hut Al Qurm'), demoDate, linesFor(0.9, ['Chiller']), 'Pending', received), 'temperature', 'No selected vehicle is certified for Chiller cargo')
  leave(addOrder(outletNamed("Hardee's Barka Sanaiya"), demoDate, linesFor(1.3, ['Frozen', 'Dry']), 'Pending', received), 'no_coordinates', 'Outlet has no map coordinates')

  // ---- Late arrivals and the days after -------------------------------------

  const located = outlets.filter((o) => o.latitude != null)
  for (let i = 0; i < 6; i++) {
    const lines = linesFor(rng.float(0.4, 1.2), ['Frozen', 'Ambient', 'Packaging'])
    // One late order contains an item whose size is missing in the Item Master.
    if (i === 2) lines.push(line(items.find((x) => x.length_cm == null)!, 6))
    addOrder(rng.pick(located), demoDate, lines, 'Pending', `${DEMO_TODAY} 13:${String(10 + i * 7).padStart(2, '0')}:00`)
  }
  addPlan({
    name: 'ILSPH24122026',
    date: addDays(DEMO_TODAY, 2),
    status: 'Finalized',
    trips: [
      { vehicle: vehicle('1765YM'), stops: outlets.filter((o) => o.brand === 'PH' && o.region === 'Muscat'), jobs: 16, fill: 0.79 },
      { vehicle: vehicle('5632MR'), stops: onRoute('ibri'), jobs: 8, fill: 0.52 },
    ],
  })
  for (const [offset, n] of [[2, 18], [4, 11]] as const)
    for (let i = 0; i < n; i++) addOrder(rng.pick(located), addDays(DEMO_TODAY, offset), linesFor(rng.float(0.4, 1.3), ['Frozen', 'Chiller', 'Dry', 'Packaging']), 'Pending', `${DEMO_TODAY} 13:50:00`)

  const batch = (ref: string, time: string, order_count: number, line_count: number, status: ImportBatch['status'], message?: string): ImportBatch => ({
    name: ref, source_ref: ref, source: 'WMS', received_at: `${DEMO_TODAY} ${time}:00`, order_count, line_count, status, message,
  })
  // Held as a whole: a new item and a new outlet are not in the masters yet.
  const [first, second, third] = located
  const heldItems = usable.slice(20, 24).map((i) => i.item_code)
  const staged = (n: number, outlet: string, codes: string[]): StagedOrder => ({
    reference_number: String(reference + 40 + n), outlet, shipment_date: addDays(DEMO_TODAY, 2), order_category: 'Delivery', service_type: 'Scheduled', source_address: warehouse.address_code, address_type: 'Address Book',
    items: codes.map((item_code, i) => ({ item_code, qty: 4 + i * 3 })),
  })
  const heldOrders = [staged(1, first!.name, heldItems), staged(2, second!.name, ['R1012501', ...heldItems.slice(0, 2)]), staged(3, third!.name, ['R1012501']), staged(4, '4188', heldItems.slice(1))]
  const held: ImportBatch = {
    ...batch('PICK-88424', '13:58', 4, heldOrders.reduce((n, o) => n + o.items.length, 0), 'Needs fix'),
    staged: heldOrders,
    issues: [{ code: 'unknown_item', value: 'R1012501', orders: 2 }, { code: 'unknown_outlet', value: '4188', orders: 1 }],
  }
  const importBatches: ImportBatch[] = [
    batch('PICK-88412', '11:20', 124, 498, 'Accepted'),
    batch('PICK-88419', '13:10', 6, 25, 'Accepted'),
    batch('PICK-88421', '13:50', 29, 112, 'Accepted'),
    { ...batch('PICK-88412', '13:52', 124, 498, 'Duplicate', 'Already received at 11:20. No orders were created.'), name: 'PICK-88412-2' },
    held,
  ]

  return { customers, brands, outlets, warehouses, vehicles, drivers, templates: [template], items, orders, trips, plans, importBatches, settings }
}
export type Seed = ReturnType<typeof buildSeed>
