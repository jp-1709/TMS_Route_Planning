import { round, unitCbm, vehicleCbm } from '@/domain/cbm'
import type { Brand, CargoType, Customer, Driver, Item, Outlet, PlanningTemplate, TmsSettings, Vehicle, Warehouse } from '../types'
import type { Rng } from './rng'

export const CUSTOMER = 'QSR-OMAN'
const SEEDED = '2026-11-02 09:00:00.000000'
const meta = { owner: 'Administrator', creation: SEEDED, modified: SEEDED, docstatus: 0 } as const

export const customers: Customer[] = [{ ...meta, name: CUSTOMER, customer_name: 'QSR Foods Oman (demo)' }]
export const brands: Brand[] = [
  { ...meta, name: 'KFC', brand_name: 'KFC', customer: CUSTOMER },
  { ...meta, name: 'PH', brand_name: 'Pizza Hut', customer: CUSTOMER },
  { ...meta, name: 'HRD', brand_name: "Hardee's", customer: CUSTOMER },
]
export const warehouses: Warehouse[] = [
  { ...meta, name: 'ILS Barka DC', warehouse_name: 'ILS Barka DC', address_code: '3581', latitude: 23.6786, longitude: 57.8861 },
]

/** Routes group outlets that one truck normally serves. */
export type RouteGroup = 'muscat-west' | 'muscat-central' | 'muscat-east' | 'batinah' | 'sur' | 'ibri' | 'nizwa'
type OutletSeed = [brand: string, area: string, lat: number | null, lng: number | null, region: string, route: RouteGroup, permit?: string]

const OUTLETS: OutletSeed[] = [
  ['KFC', 'Mabela', 23.6246, 58.1066, 'Muscat', 'muscat-west'],
  ['KFC', 'Seeb Souq', 23.6806, 58.1894, 'Muscat', 'muscat-west'],
  ['KFC', 'Al Khoud', 23.5902, 58.1702, 'Muscat', 'muscat-west'],
  ['KFC', 'Al Hail North', 23.6402, 58.2301, 'Muscat', 'muscat-west'],
  ['PH', 'Mabela South', 23.6031, 58.1203, 'Muscat', 'muscat-west'],
  ['PH', 'Al Khoud 6', 23.5788, 58.1614, 'Muscat', 'muscat-west'],
  ['PH', 'Seeb City', 23.6701, 58.1803, 'Muscat', 'muscat-west'],
  ['HRD', 'Mabela', 23.6189, 58.1127, 'Muscat', 'muscat-west'],
  ['HRD', 'Al Mawaleh', 23.5987, 58.2235, 'Muscat', 'muscat-west'],
  ['HRD', 'Al Hail', 23.6335, 58.2189, 'Muscat', 'muscat-west'],
  ['KFC', 'Azaiba', 23.5954, 58.3621, 'Muscat', 'muscat-central'],
  ['KFC', 'Bausher', 23.5566, 58.4001, 'Muscat', 'muscat-central'],
  ['KFC', 'Al Ghubra', 23.5893, 58.3957, 'Muscat', 'muscat-central'],
  ['PH', 'Azaiba', 23.5921, 58.3702, 'Muscat', 'muscat-central'],
  ['PH', 'Al Ansab', 23.5471, 58.3416, 'Muscat', 'muscat-central'],
  ['HRD', 'Al Ghubra', 23.5871, 58.4011, 'Muscat', 'muscat-central'],
  ['HRD', 'Ghala', 23.5738, 58.3589, 'Muscat', 'muscat-central'],
  ['KFC', 'Al Khuwair', 23.5996, 58.4312, 'Muscat', 'muscat-central'],
  ['KFC', 'Al Qurm 2', 23.6113, 58.4757, 'Muscat', 'muscat-east'],
  ['KFC', 'Ruwi New', 23.5969, 58.5452, 'Muscat', 'muscat-east'],
  ['KFC', 'Muttrah', 23.6184, 58.5668, 'Muscat', 'muscat-east'],
  ['KFC', 'Al Amerat', 23.5252, 58.4989, 'Muscat', 'muscat-east'],
  ['KFC', 'Wadi Kabir', 23.5789, 58.5613, 'Muscat', 'muscat-east'],
  ['PH', 'Al Qurm', 23.6078, 58.4803, 'Muscat', 'muscat-east'],
  ['PH', 'Ruwi', 23.5931, 58.5398, 'Muscat', 'muscat-east'],
  ['PH', 'Al Amerat', 23.5199, 58.5041, 'Muscat', 'muscat-east'],
  ['HRD', 'Al Qurm', 23.6139, 58.4712, 'Muscat', 'muscat-east'],
  ['HRD', 'Darsait', 23.6112, 58.5488, 'Muscat', 'muscat-east'],
  ['KFC', 'Barka', 23.6998, 57.8893, 'Batinah', 'batinah'],
  ['KFC', 'Suwaiq', 23.8497, 57.4388, 'Batinah', 'batinah'],
  ['KFC', 'Sohar', 24.3461, 56.7075, 'Batinah', 'batinah'],
  ['PH', 'Sohar', 24.3532, 56.7139, 'Batinah', 'batinah'],
  ['KFC', 'Sur', 22.5667, 59.5289, 'Sur', 'sur', 'SUR REGION'],
  ['KFC', 'Sur Sinaiyah', 22.5461, 59.4987, 'Sur', 'sur', 'SUR REGION'],
  ['PH', 'Sur', 22.5702, 59.5231, 'Sur', 'sur', 'SUR REGION'],
  ['HRD', 'Sur Corniche', 22.5751, 59.5347, 'Sur', 'sur', 'SUR REGION'],
  ['KFC', 'Sur Al Ayjah', 22.5712, 59.5561, 'Sur', 'sur', 'SUR REGION'],
  ['KFC', 'Ibri', 23.2257, 56.5157, 'Ibri', 'ibri', 'IBRI Region Delivery'],
  ['PH', 'Ibri', 23.2301, 56.5082, 'Ibri', 'ibri', 'IBRI Region Delivery'],
  ['KFC', 'Nizwa', 22.9333, 57.5333, 'Nizwa', 'nizwa', 'NIZWA REGION'],
  ['PH', 'Nizwa Firq', 22.8951, 57.5432, 'Nizwa', 'nizwa', 'NIZWA REGION'],
  // Newly opened and not geocoded yet: orders for it cannot be routed.
  ['HRD', 'Barka Sanaiya', null, null, 'Batinah', 'batinah'],
]
const BRAND_BASE: Record<string, number> = { KFC: 4100, PH: 5200, HRD: 6300 }

export interface SeedOutlet extends Outlet {
  route: RouteGroup
}
export const outlets: SeedOutlet[] = OUTLETS.map(([brand, area, latitude, longitude, region, route, permit], i) => ({
  ...meta,
  name: String(BRAND_BASE[brand]! + i),
  outlet_name: `${brands.find((b) => b.name === brand)!.brand_name} ${area}`,
  customer: CUSTOMER,
  brand,
  region,
  latitude,
  longitude,
  window_start: '07:00',
  window_end: '18:00',
  required_permit: permit ?? null,
  route,
}))

const ALL_CITY = ['PIZZA HUT ROUTE 2', 'PIZZA HUT ROUTE 3', 'MUSCAT CITY', 'BATINAH COAST']
const FAR = ['SUR REGION', 'IBRI Region Delivery', 'NIZWA REGION']
const FROZEN_MIX: CargoType[] = ['Frozen', 'Ambient', 'Dry', 'Packaging']
const MULTI_TEMP: CargoType[] = ['Frozen', 'Chiller', 'Ambient', 'Dry', 'Packaging']
type VehicleSeed = [string, string, number, number, number, number, CargoType[], string[], Vehicle['status'], string]
const VEHICLES: VehicleSeed[] = [
  ['1765YM', 'Mitsubishi 12 Tonne', 12, 3.43, 2.5, 3, MULTI_TEMP, [...ALL_CITY, ...FAR], 'Idle', '2027-05-14'],
  ['1786YM', 'Mitsubishi 4.5 Tonne', 4.5, 1.6, 2.5, 2.5, FROZEN_MIX, ALL_CITY, 'Idle', '2027-03-02'],
  ['1956RH', 'Nissan UD', 12, 3.43, 2.5, 3, FROZEN_MIX, ALL_CITY, 'Planned', '2027-08-21'],
  ['2131DS', 'ISUZU 7 Tonne', 7, 3.05, 2.5, 3, FROZEN_MIX, [...ALL_CITY, 'SUR REGION'], 'Planned', '2027-06-30'],
  ['4620YM', 'MAN', 25, 5, 2.5, 4, FROZEN_MIX, ALL_CITY, 'Planned', '2027-09-11'],
  ['5398BA', 'FUSO', 18, 8, 2.2, 2.4, FROZEN_MIX, ALL_CITY, 'Planned', '2027-04-18'],
  ['5632MR', 'Mitsubishi 12 Tonne', 12, 3.43, 2.5, 3, MULTI_TEMP, [...ALL_CITY, ...FAR], 'On Trip', '2027-01-12'],
  ['6880AK', 'Nissan UD', 12, 3.43, 2.5, 3, MULTI_TEMP, [...ALL_CITY, 'SUR REGION', 'NIZWA REGION'], 'On Trip', '2027-07-05'],
  ['7441YB', 'ISUZU 4.5 Tonne', 4.5, 1.8, 2.5, 2.5, FROZEN_MIX, ALL_CITY, 'Idle', '2027-02-27'],
  ['7815BK', 'Type to confirm', 10, 3.05, 2.5, 3, FROZEN_MIX, ALL_CITY, 'Maintenance', '2026-12-10'],
]
const DRIVER_NAMES = ['Salim Demo', 'Khalfan Sample', 'Rashid Example', 'Yousuf Demo', 'Imran Sample', 'Hamed Example', 'Arif Demo', 'Said Sample', 'Nasser Example', 'Bilal Demo']

export const vehicles: Vehicle[] = VEHICLES.map(([name, type, payload, l, w, h, caps, permits, status, expiry], i) => ({
  ...meta,
  name,
  vehicle_type: type,
  payload_t: payload,
  length_m: l,
  width_m: w,
  height_m: h,
  cbm: vehicleCbm(l, w, h),
  status,
  permits,
  shift_start: '06:30',
  shift_end: '18:30',
  overnight_allowed: false,
  default_driver: `DRV-${String(i + 1).padStart(3, '0')}`,
  approved_customers: [CUSTOMER],
  audit_certificate: `AUD-26-${410 + i}`,
  audit_expiry: expiry,
  temperature_capability: caps,
}))
export const drivers: Driver[] = VEHICLES.map(([, , , , , , , permits], i) => ({
  ...meta,
  name: `DRV-${String(i + 1).padStart(3, '0')}`,
  driver_name: DRIVER_NAMES[i]!,
  // One record is incomplete, as in the legacy data, to show the warning.
  employee_id: i === 9 ? '' : `ILS-D${1040 + i * 7}`,
  licence_no: `DEMO-${70210 + i * 31}`,
  licence_expiry: i === 6 ? '2027-01-09' : `2028-0${(i % 9) + 1}-15`,
  permits,
  approved_customers: [CUSTOMER],
  shift_start: '06:30',
  shift_end: '18:30',
  status: 'Available',
}))

export const template: PlanningTemplate = {
  ...meta,
  name: 'QSR daily delivery',
  template_name: 'QSR daily delivery',
  customer: CUSTOMER,
  order_type: 'Delivery',
  warehouse: 'ILS Barka DC',
  fill_ratio: 0.95,
  average_speed_kmh: 60,
  max_jobs_per_trip: 45,
  overnight: false,
  driver_shift_start: '06:30',
  driver_shift_end: '18:30',
  address_window_start: '07:00',
  address_window_end: '18:00',
  fixed_minutes_per_stop: 18,
  variable_minutes_per_unit: 0.12,
}

export const settings: TmsSettings = {
  ...meta,
  name: 'TMS Settings',
  delay_reasons: ['Traffic', 'Outlet not ready', 'Loading delay', 'Vehicle breakdown', 'Weather', 'Road closure', 'Other'],
  late_threshold_minutes: 15,
  capacity_override_roles: ['Manager', 'Admin'],
}

// ---- Items -----------------------------------------------------------------

interface Family {
  type: CargoType
  count: number
  names: string[]
  variants: string[]
  packaging: string[]
  dims: [number, number, number, number, number, number]
  density: [number, number]
}
const FAMILIES: Family[] = [
  { type: 'Frozen', count: 230, names: ['Chicken Strips', 'Chicken Fillet Marinated', 'Hot Wings', 'Beef Patty 4:1', 'French Fries 9mm', 'Curly Fries', 'Pizza Dough Ball', 'Garlic Bread', 'Onion Rings', 'Popcorn Chicken', 'Mozzarella Shredded', 'Fish Fillet', 'Corn Cob', 'Hash Brown', 'Turkey Bacon', 'Ice Cream Mix'], variants: ['2.5 kg x 4', '1 kg x 10', '1.8 kg x 6', '48 pcs', '96 pcs', '12 kg'], packaging: ['Carton'], dims: [32, 45, 22, 32, 16, 26], density: [330, 560] },
  { type: 'Chiller', count: 120, names: ['Lettuce Iceberg', 'Tomato Sliced', 'Cheddar Slice', 'Mayonnaise Fresh', 'Coleslaw Mix', 'Cream Cheese', 'Jalapeno Fresh', 'Fresh Milk', 'Pepperoni Sliced', 'Egg Liquid'], variants: ['1 kg x 8', '2 kg x 6', '500 g x 20', '5 L x 2'], packaging: ['Carton', 'Crate'], dims: [36, 55, 26, 36, 18, 30], density: [220, 480] },
  { type: 'Ambient', count: 150, names: ['Tomato Ketchup Sachet', 'Chilli Sauce', 'BBQ Sauce', 'Burger Bun 4 inch', 'Pizza Sauce', 'Mustard Portion', 'Honey Dip', 'Olives Sliced', 'Cola Syrup BIB', 'Mango Drink', 'Shortening Oil'], variants: ['10 g x 1000', '1 L x 12', '3 kg x 6', '20 L', '330 ml x 24'], packaging: ['Carton', 'Tray', 'Bag in Box'], dims: [28, 44, 22, 34, 16, 28], density: [380, 720] },
  { type: 'Dry', count: 140, names: ['Flour Fortified', 'Breading Mix Original', 'Salt Refined', 'Sugar Stick', 'Seasoning Zinger', 'Marinade Powder', 'Pizza Flour', 'Tea Bags', 'Milk Powder', 'Oregano Dried'], variants: ['25 kg', '10 kg', '1 kg x 12', '5 g x 2000', '500 g x 24'], packaging: ['Bag', 'Carton'], dims: [34, 58, 26, 38, 10, 24], density: [360, 700] },
  { type: 'Packaging', count: 157, names: ['Bucket 15 pcs', 'Meal Box Large', 'Pizza Box 14 inch', 'Paper Bag Kraft', 'Cup 16 oz', 'Cup Lid', 'Napkin 2 ply', 'Straw Wrapped', 'Burger Wrap', 'Fries Scoop', 'Cutlery Set', 'Tray Liner', 'Carry Bag'], variants: ['x 100', 'x 250', 'x 500', 'x 1000', 'x 2000'], packaging: ['Carton', 'Bundle'], dims: [40, 64, 24, 46, 24, 42], density: [70, 240] },
]

export function buildItems(rng: Rng): Item[] {
  const out: Item[] = []
  const add = (code: string, description: string, packaging_type: string, l: number | null, w: number | null, h: number | null, kg: number | null, cargo_type: CargoType) => {
    const cbm = unitCbm({ length_cm: l, width_cm: w, height_cm: h })
    out.push({ ...meta, name: code, item_code: code, description, packaging_type, length_cm: l, width_cm: w, height_cm: h, weight_kg: kg, cbm: cbm && round(cbm, 6), cargo_type })
  }
  add('30003008', 'Paper Bag Kraft Large x 500', 'Carton', 61, 24, 35, 11.8, 'Packaging')
  add('30003867', 'Cup 16 oz Printed x 1000', 'Carton', 50, 45, 30, 6, 'Packaging')
  add('R1007047', 'Chicken Fillet Marinated 2.5 kg x 4', 'Carton', 40, 30, 20, 11, 'Frozen')
  add('R1007933', 'French Fries 9mm 2.5 kg x 4', 'Carton', 34, 24, 25, 11, 'Frozen')
  const used = new Set(out.map((i) => i.item_code))
  for (const f of FAMILIES) {
    for (let i = 0; i < f.count; i++) {
      let code: string
      do code = f.type === 'Packaging' ? `3000${rng.int(3000, 4999)}` : `R100${rng.int(6000, 9999)}`
      while (used.has(code))
      used.add(code)
      const [l1, l2, w1, w2, h1, h2] = f.dims
      const l = rng.int(l1, l2)
      const w = rng.int(w1, w2)
      const h = rng.int(h1, h2)
      const kg = round(((l * w * h) / 1_000_000) * rng.float(...f.density), 1)
      const name = f.names[i % f.names.length]!
      const variant = f.variants[Math.floor(i / f.names.length) % f.variants.length]!
      const grade = Math.floor(i / (f.names.length * f.variants.length))
      add(code, `${name} ${variant}${grade ? ` Type ${String.fromCharCode(65 + grade)}` : ''}`, rng.pick(f.packaging), l, w, h, kg, f.type)
    }
  }
  // A few records with the data problems planners meet: no size, no weight, typing slips.
  const flawed = rng.sample(out.slice(4), 15)
  flawed.forEach((item, i) => {
    if (i < 8) Object.assign(item, { length_cm: null, width_cm: null, height_cm: null, cbm: null })
    else if (i < 12) item.weight_kg = null
    else if (i === 12) Object.assign(item, { length_cm: 420, cbm: round((420 * item.width_cm! * item.height_cm!) / 1e6, 6) })
    else item.weight_kg = round(item.weight_kg! * 100, 1)
  })
  return out
}
