import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useSession } from '@/components/shell/app-shell'
import { CargoChips, Warn } from '@/components/data/chips'
import { vehicleCbm } from '@/domain/cbm'
import { driverBlockers, expiryState, vehicleBlockers } from '@/domain/fleet'
import { MasterPage, type MasterConfig, type MasterFilter } from '@/features/masters/master-page'
import { masterQuery } from '@/features/masters/queries'
import type { MasterSearch } from '@/features/masters/search'
import { t } from '@/i18n'
import { fmtCbm, fmtDate } from '@/lib/format'
import { api } from '@/services/api'
import type { DriverModel, VehicleModel } from '@/services/models'
import { CARGO_TYPES, DRIVER_STATUSES, VEHICLE_STATUSES } from '@/services/types'
import { Availability, ExpiryText, Permits, Shift } from './cells'

const NONE: never[] = []
const useCustomers = () => useQuery(masterQuery(api.resources.customers)).data ?? NONE
const customerOptions = (list: { name: string; customerName: string }[]) => list.map((c) => ({ value: c.name, label: c.customerName }))

/** Permits are free text, so the ones in use are offered to keep the spelling the same everywhere. */
function usePermits() {
  const vehicles = useQuery(masterQuery(api.resources.vehicles)).data
  const drivers = useQuery(masterQuery(api.resources.drivers)).data
  const outlets = useQuery(masterQuery(api.resources.outlets)).data
  return useMemo(
    () => [...new Set([...[...(vehicles ?? []), ...(drivers ?? [])].flatMap((x) => x.permits), ...(outlets ?? []).flatMap((o) => o.requiredPermit ?? [])])].sort().map((p) => ({ value: p, label: p })),
    [vehicles, drivers, outlets],
  )
}

const choice = <M,>(id: string, label: string, values: readonly string[], get: (m: M) => string | readonly string[]): MasterFilter<M> => ({
  id, label, options: values.map((v) => ({ value: v, label: t(v), test: (m) => { const x = get(m); return typeof x === 'string' ? x === v : x.includes(v) } })),
})
const planning = <M,>(blocked: (m: M) => boolean, date: (m: M) => string | undefined, today: string): MasterFilter<M> => ({
  id: 'planning', label: 'Planning', options: [
    { value: 'yes', label: t('Can be planned'), test: (m) => !blocked(m) },
    { value: 'no', label: t('Cannot be planned'), test: blocked },
    { value: 'soon', label: t('Certificate ends within 30 days'), test: (m) => expiryState(date(m), today) === 'soon' },
  ],
})

export function VehiclesPage({ search }: { search: MasterSearch }) {
  const today = useSession().data?.today
  const customers = useCustomers()
  const drivers = useQuery(masterQuery(api.resources.drivers)).data ?? NONE
  const permits = usePermits()
  const config = useMemo((): MasterConfig<VehicleModel> => {
    const day = today ?? ''
    const driverName = (id?: string) => drivers.find((d) => d.name === id)?.driverName
    const customer = customerOptions(customers)
    return {
      id: 'vehicles', title: 'Vehicles', noun: 'vehicle', section: 'fleet', resource: api.resources.vehicles,
      searchLabel: 'Search number, type or driver',
      searchText: (v) => [v.name, v.vehicleType, driverName(v.defaultDriver), ...v.permits].join(' '),
      columns: [
        { id: 'name', header: t('Vehicle'), width: 104, pin: 'start', value: (v) => v.name, cell: (v) => <span className="font-mono font-medium">{v.name}</span> },
        { id: 'type', header: t('Type'), width: 150, priority: 1, grow: true, value: (v) => v.vehicleType, cell: (v) => <span className="truncate">{v.vehicleType}</span> },
        { id: 'available', header: t('Planning'), width: 176, narrowWidth: 170, value: (v) => vehicleBlockers(v2(v), day).length, cell: (v, { tabIndex }) => <Availability blockers={vehicleBlockers(v2(v), day)} tabIndex={tabIndex} /> },
        { id: 'status', header: t('Status'), width: 108, priority: 4, value: (v) => v.status, cell: (v) => t(v.status) },
        { id: 'payload', header: t('Payload (t)'), width: 96, priority: 2, align: 'end', value: (v) => v.payloadT, cell: (v) => v.payloadT },
        { id: 'cbm', header: t('CBM'), width: 88, priority: 2, align: 'end', value: (v) => v.cbm, cell: (v) => fmtCbm(v.cbm) },
        { id: 'size', header: t('L × W × H (m)'), width: 140, priority: 8, cell: (v) => `${v.lengthM} × ${v.widthM} × ${v.heightM}` },
        { id: 'permits', header: t('Permits'), width: 196, priority: 5, cell: (v, { tabIndex }) => <Permits max={1} values={v.permits} tabIndex={tabIndex} /> },
        { id: 'temperature', header: t('Temperature'), width: 214, priority: 6, cell: (v, { tabIndex }) => <CargoChips types={v.temperatureCapability} tabIndex={tabIndex} /> },
        { id: 'driver', header: t('Default driver'), width: 150, priority: 7, value: (v) => driverName(v.defaultDriver), cell: (v) => <span className="truncate">{driverName(v.defaultDriver) ?? t('None')}</span> },
        { id: 'auditExpiry', header: t('Audit valid until'), width: 200, priority: 3, value: (v) => v.auditExpiry, cell: (v) => <ExpiryText date={v.auditExpiry} today={day} /> },
        { id: 'shift', header: t('Shift'), width: 116, priority: 9, cell: (v) => <Shift from={v.shiftStart} to={v.shiftEnd} /> },
      ],
      filters: [
        planning((v) => vehicleBlockers(v2(v), day).length > 0, (v) => v.auditExpiry, day),
        choice('status', 'Status', VEHICLE_STATUSES, (v) => v.status),
        choice('permit', 'Permit', permits.map((p) => p.value), (v) => v.permits),
        choice('temperature', 'Temperature', CARGO_TYPES, (v) => v.temperatureCapability),
      ],
      blank: { status: 'Idle', permits: [], shiftStart: '06:30', shiftEnd: '18:30', overnightAllowed: false, approvedCustomers: [], temperatureCapability: [] },
      fields: [
        { key: 'name', label: 'Vehicle number', kind: 'text', required: true, fixed: true, mono: true },
        { key: 'vehicleType', label: 'Type', kind: 'text', required: true },
        { key: 'payloadT', label: 'Payload (t)', kind: 'number', required: true },
        { key: 'lengthM', label: 'Length (m)', kind: 'number', required: true },
        { key: 'widthM', label: 'Width (m)', kind: 'number', required: true },
        { key: 'heightM', label: 'Height (m)', kind: 'number', required: true },
        { key: 'status', label: 'Status', kind: 'select', required: true, options: VEHICLE_STATUSES.map((s) => ({ value: s, label: t(s) })) },
        { key: 'defaultDriver', label: 'Default driver', kind: 'select', options: drivers.map((d) => ({ value: d.name, label: d.driverName })) },
        { key: 'approvedCustomers', label: 'Approved for customers', kind: 'toggles', required: true, wide: true, options: customer, hint: 'Planners can use the vehicle only for these customers.' },
        { key: 'auditCertificate', label: 'Audit certificate', kind: 'text', mono: true },
        { key: 'auditExpiry', label: 'Audit valid until', kind: 'date', hint: 'Without a valid date the vehicle cannot be planned.' },
        { key: 'temperatureCapability', label: 'Temperature capability', kind: 'toggles', required: true, wide: true, options: CARGO_TYPES.map((c) => ({ value: c, label: t(c) })) },
        { key: 'permits', label: 'Permits', kind: 'tags', wide: true, options: permits },
        { key: 'shiftStart', label: 'Shift from', kind: 'time', required: true },
        { key: 'shiftEnd', label: 'Shift to', kind: 'time', required: true },
        { key: 'telematicsId', label: 'Telematics ID', kind: 'text', mono: true },
        { key: 'overnightAllowed', label: 'Overnight trips allowed', kind: 'check' },
      ],
      summary: ({ lengthM: l, widthM: w, heightM: h }) => <p>{t('Load volume')}: <strong>{l && w && h ? `${fmtCbm(vehicleCbm(l, w, h))} CBM` : t('enter all three sizes')}</strong></p>,
    }
  }, [customers, drivers, permits, today])
  return <MasterPage config={config} search={search} />
}

const v2 = (v: VehicleModel) => ({ status: v.status, audit_expiry: v.auditExpiry, audit_optional: v.auditOptional, approved_customers: v.approvedCustomers })
const d2 = (d: DriverModel) => ({ status: d.status, licence_expiry: d.licenceExpiry, approved_customers: d.approvedCustomers })

export function DriversPage({ search }: { search: MasterSearch }) {
  const today = useSession().data?.today
  const customers = useCustomers()
  const permits = usePermits()
  const config = useMemo((): MasterConfig<DriverModel> => {
    const day = today ?? ''
    return {
      id: 'drivers', title: 'Drivers', noun: 'driver', section: 'fleet', resource: api.resources.drivers,
      searchLabel: 'Search name, employee ID or licence',
      searchText: (d) => [d.name, d.driverName, d.employeeId, d.licenceNo, d.phone, ...d.permits].join(' '),
      columns: [
        { id: 'driverName', header: t('Driver'), width: 168, narrowWidth: 130, grow: true, pin: 'start', value: (d) => d.driverName, cell: (d) => <span className="truncate font-medium">{d.driverName}</span> },
        { id: 'employeeId', header: t('Employee ID'), width: 124, priority: 1, value: (d) => d.employeeId, cell: (d) => (d.employeeId ? <span className="font-mono">{d.employeeId}</span> : <Warn>{t('Missing')}</Warn>) },
        { id: 'available', header: t('Planning'), width: 200, narrowWidth: 160, value: (d) => driverBlockers(d2(d), day).length, cell: (d, { tabIndex }) => <Availability blockers={driverBlockers(d2(d), day)} tabIndex={tabIndex} /> },
        { id: 'status', header: t('Status'), width: 104, priority: 4, value: (d) => d.status, cell: (d) => t(d.status) },
        { id: 'licence', header: t('Licence'), width: 132, priority: 5, cell: (d) => <span className="font-mono">{d.licenceNo ?? '–'}</span> },
        { id: 'licenceExpiry', header: t('Licence valid until'), width: 214, priority: 2, value: (d) => d.licenceExpiry, cell: (d) => <ExpiryText date={d.licenceExpiry} today={day} /> },
        { id: 'permits', header: t('Permits'), width: 330, priority: 3, cell: (d, { tabIndex }) => <Permits values={d.permits} tabIndex={tabIndex} /> },
        { id: 'phone', header: t('Phone'), width: 128, priority: 7, cell: (d) => d.phone || '–' },
        { id: 'shift', header: t('Shift'), width: 116, priority: 6, cell: (d) => <Shift from={d.shiftStart} to={d.shiftEnd} /> },
      ],
      filters: [
        planning((d) => driverBlockers(d2(d), day).length > 0, (d) => d.licenceExpiry, day),
        choice('status', 'Status', DRIVER_STATUSES, (d) => d.status),
        choice('permit', 'Permit', permits.map((p) => p.value), (d) => d.permits),
      ],
      blank: { employeeId: '', permits: [], approvedCustomers: [], shiftStart: '06:30', shiftEnd: '18:30', status: 'Available' },
      fields: [
        { key: 'driverName', label: 'Name', kind: 'text', required: true },
        { key: 'employeeId', label: 'Employee ID', kind: 'text', required: true, mono: true, hint: 'Printed in the customer reports.' },
        { key: 'phone', label: 'Phone', kind: 'text' },
        { key: 'status', label: 'Status', kind: 'select', required: true, options: DRIVER_STATUSES.map((s) => ({ value: s, label: t(s) })) },
        { key: 'licenceNo', label: 'Licence number', kind: 'text', mono: true },
        { key: 'licenceExpiry', label: 'Licence valid until', kind: 'date', hint: 'Without a valid date the driver cannot be planned.' },
        { key: 'approvedCustomers', label: 'Approved for customers', kind: 'toggles', required: true, wide: true, options: customerOptions(customers) },
        { key: 'permits', label: 'Permits', kind: 'tags', wide: true, options: permits },
        { key: 'shiftStart', label: 'Shift from', kind: 'time', required: true },
        { key: 'shiftEnd', label: 'Shift to', kind: 'time', required: true },
      ],
      summary: (d) => (d.licenceExpiry && expiryState(d.licenceExpiry, day) === 'expired' ? <Warn>{t('This licence expired on {0}. The driver cannot be planned.', fmtDate(d.licenceExpiry))}</Warn> : <p className="text-muted">{t('Reports need the employee ID, and planning needs a valid licence and a customer approval.')}</p>),
    }
  }, [customers, permits, today])
  return <MasterPage config={config} search={search} />
}
