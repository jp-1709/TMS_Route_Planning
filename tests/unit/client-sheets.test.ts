import { expect, it } from 'vitest'
import { clientSheets } from '@/features/reports/client-sheets'
import type { ReportTrip } from '@/services/models'

const trip: ReportTrip = {
  name: 'T1', plan: 'P', movement_date: '2026-07-01', status: 'Completed', vehicle: '7441YB', total_cbm: 9, total_weight_kg: 3600, volume_utilization: 0.8, weight_utilization: 0.8,
  planned_start: '2026-07-01 06:30:00', planned_end: '2026-07-01 14:44:00', actual_start: '2026-07-01 10:45:00', actual_end: '2026-07-01 18:32:00', planned_distance_km: 313.55,
  customer: 'A', customer_name: 'Americana', locations: ['O1', 'O2'], items: 3, jobs: 2, qty: 10, jobs_delivered: 2, jobs_partial: 0, jobs_failed: 0, stops: 2, stops_done: 2,
  driver: 'D', driver_name: 'Ali', employee_id: '', vehicle_type: '4.5T', payload_kg: 4500, capacity_cbm: 11.25, order_numbers: ['J1', 'J2'], references: ['R1'],
  loading_started_at: '2026-07-01 08:55:00', unloading_minutes: 200, warehouse_name: 'Barka', delay_reason: 'Traffic',
}
const read = (name: string) => {
  const s = clientSheets([trip]).find((x) => x.sheet === name)!
  return Object.fromEntries(s.columns.map((c, i) => [c.header, s.rows[0]![i]]))
}

it('writes the trip list as the client has it', () => {
  const row = read('Trip List Report')
  expect(Object.keys(row)).toHaveLength(44)
  expect(row).toMatchObject({ 'Actual Start Datetime': '2026-07-01 08:55:00', 'Actual Duration': '9 Hours 37.00 Minutes', 'Trip Delay': '3 Hours 48 Mins', 'Delayed': 'Yes', 'Total Source Processing Time': '1 Hours 50 Mins', 'Total Traveling Time': '4 Hours 27 Mins', 'Weight Utilization': '80.00 %', 'Total Stop Count': 4 })
})
it('writes the KPI sheet with the reason for the day', () => {
  const row = read('REPORT')
  expect(Object.keys(row)).toHaveLength(21)
  expect(row).toMatchObject({ 'Actual Duration (mins)': 577, 'Vehicle Tonnage Utilization %': 80, 'Truck Utilization (Operational 10HRS)': 96.17, Reason: 'One truck was allocated for delivery to manage the operation of 9.00 cbm, 2 outlets. Delay: Traffic' })
})
