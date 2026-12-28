import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Tag, Warn } from '@/components/data/chips'
import { t, tn } from '@/i18n'
import { fmtInt, fmtPct } from '@/lib/format'
import { api } from '@/services/api'
import type { BrandModel, CustomerModel, OutletModel, TemplateModel } from '@/services/models'
import { MasterPage, type MasterConfig } from './master-page'
import { OUTLET_BLANK, useOutletFields } from './outlet-config'
import { masterQuery } from './queries'
import type { MasterSearch } from './search'

const useList = <M,>(q: ReturnType<typeof masterQuery<M>>) => useQuery(q).data
const Code = ({ children }: { children: string }) => <span className="font-mono font-medium">{children}</span>
const count = (n: number | undefined) => (n === undefined ? '' : fmtInt(n))

export function CustomersPage({ search }: { search: MasterSearch }) {
  const brands = useList(masterQuery(api.resources.brands))
  const outlets = useList(masterQuery(api.resources.outlets))
  const config = useMemo((): MasterConfig<CustomerModel> => ({
    id: 'customers', title: 'Customers', noun: 'customer', section: 'masters', resource: api.resources.customers,
    searchLabel: 'Search code or name', searchText: (c) => `${c.name} ${c.customerName}`,
    columns: [
      { id: 'name', header: t('Code'), width: 140, pin: 'start', value: (c) => c.name, cell: (c) => <Code>{c.name}</Code> },
      { id: 'customerName', header: t('Name'), width: 180, narrowWidth: 120, grow: true, value: (c) => c.customerName, cell: (c) => <span className="truncate">{c.customerName}</span> },
      { id: 'brands', header: t('Brands'), width: 96, priority: 1, align: 'end', cell: (c) => count(brands?.filter((b) => b.customer === c.name).length) },
      { id: 'outlets', header: t('Outlets'), width: 96, priority: 2, align: 'end', cell: (c) => count(outlets?.filter((o) => o.customer === c.name).length) },
    ],
    blank: {},
    fields: [
      { key: 'name', label: 'Customer code', kind: 'text', required: true, fixed: true, mono: true },
      { key: 'customerName', label: 'Name', kind: 'text', required: true },
    ],
  }), [brands, outlets])
  return <MasterPage config={config} search={search} />
}

export function BrandsPage({ search }: { search: MasterSearch }) {
  const customers = useList(masterQuery(api.resources.customers))
  const outlets = useList(masterQuery(api.resources.outlets))
  const config = useMemo((): MasterConfig<BrandModel> => {
    const customer = (id: string) => customers?.find((c) => c.name === id)?.customerName ?? id
    return {
      id: 'brands', title: 'Brands', noun: 'brand', section: 'masters', resource: api.resources.brands,
      searchLabel: 'Search code or name', searchText: (b) => `${b.name} ${b.brandName}`,
      columns: [
        { id: 'name', header: t('Code'), width: 110, pin: 'start', value: (b) => b.name, cell: (b) => <Code>{b.name}</Code> },
        { id: 'brandName', header: t('Name'), width: 150, narrowWidth: 120, grow: true, value: (b) => b.brandName, cell: (b) => <span className="truncate">{b.brandName}</span> },
        { id: 'customer', header: t('Customer'), width: 220, priority: 1, value: (b) => customer(b.customer), cell: (b) => <span className="truncate">{customer(b.customer)}</span> },
        { id: 'outlets', header: t('Outlets'), width: 96, priority: 2, align: 'end', cell: (b) => count(outlets?.filter((o) => o.brand === b.name).length) },
      ],
      blank: {},
      fields: [
        { key: 'name', label: 'Brand code', kind: 'text', required: true, fixed: true, mono: true },
        { key: 'brandName', label: 'Name', kind: 'text', required: true },
        { key: 'customer', label: 'Customer', kind: 'select', required: true, fixed: true, options: customers?.map((c) => ({ value: c.name, label: c.customerName })) },
      ],
    }
  }, [customers, outlets])
  return <MasterPage config={config} search={search} />
}

export function OutletsPage({ search }: { search: MasterSearch }) {
  const brands = useList(masterQuery(api.resources.brands))
  const outlets = useList(masterQuery(api.resources.outlets))
  const fields = useOutletFields()
  const config = useMemo((): MasterConfig<OutletModel> => {
    const brand = (id: string) => brands?.find((b) => b.name === id)?.brandName ?? id
    const regions = [...new Set(outlets?.map((o) => o.region))].sort()
    return {
      id: 'outlets', title: 'Outlets', noun: 'outlet', section: 'masters', resource: api.resources.outlets,
      searchLabel: 'Search code, name or region', searchText: (o) => `${o.name} ${o.outletName} ${o.region}`,
      columns: [
        { id: 'name', header: t('Code'), width: 88, pin: 'start', value: (o) => o.name, cell: (o) => <Code>{o.name}</Code> },
        { id: 'outletName', header: t('Name'), width: 200, narrowWidth: 140, grow: true, value: (o) => o.outletName, cell: (o) => <span className="truncate">{o.outletName}</span> },
        { id: 'brand', header: t('Brand'), width: 116, priority: 2, value: (o) => brand(o.brand), cell: (o) => brand(o.brand) },
        { id: 'region', header: t('Region'), width: 108, priority: 1, value: (o) => o.region, cell: (o) => o.region },
        { id: 'coordinates', header: t('Coordinates'), width: 168, priority: 3, value: (o) => o.latitude, cell: (o) => (o.latitude == null || o.longitude == null ? <Warn>{t('Missing')}</Warn> : `${o.latitude.toFixed(4)}, ${o.longitude.toFixed(4)}`) },
        { id: 'window', header: t('Delivery time'), width: 124, priority: 4, value: (o) => o.windowStart, cell: (o) => (o.windowStart && o.windowEnd ? `${o.windowStart.slice(0, 5)}–${o.windowEnd.slice(0, 5)}` : t('Any time')) },
        { id: 'permit', header: t('Permit needed'), width: 184, priority: 5, value: (o) => o.requiredPermit, cell: (o) => (o.requiredPermit ? <Tag>{o.requiredPermit}</Tag> : <span className="text-muted">{t('None')}</span>) },
      ],
      filters: [
        { id: 'brand', label: 'Brand', options: (brands ?? []).map((b) => ({ value: b.name, label: b.brandName, test: (o: OutletModel) => o.brand === b.name })) },
        { id: 'region', label: 'Region', options: regions.map((r) => ({ value: r, label: r, test: (o: OutletModel) => o.region === r })) },
        { id: 'data', label: 'Data', options: [{ value: 'no_coordinates', label: t('No coordinates'), test: (o: OutletModel) => o.latitude == null || o.longitude == null }] },
      ],
      blank: OUTLET_BLANK,
      fields,
    }
  }, [brands, outlets, fields])
  return <MasterPage config={config} search={search} />
}

export function TemplatesPage({ search }: { search: MasterSearch }) {
  const customers = useList(masterQuery(api.resources.customers))
  const warehouses = useQuery({ queryKey: ['masters', 'warehouses'], queryFn: api.masters.warehouses }).data
  const config = useMemo((): MasterConfig<TemplateModel> => {
    const customer = (id: string) => customers?.find((c) => c.name === id)?.customerName ?? id
    return {
      id: 'templates', title: 'Planning templates', noun: 'planning template', section: 'masters', resource: api.resources.templates,
      searchLabel: 'Search name or customer', searchText: (p) => `${p.name} ${customer(p.customer)}`,
      columns: [
        { id: 'name', header: t('Name'), width: 190, narrowWidth: 160, grow: true, pin: 'start', value: (p) => p.name, cell: (p) => <span className="truncate font-medium">{p.name}</span> },
        { id: 'customer', header: t('Customer'), width: 200, priority: 1, value: (p) => customer(p.customer), cell: (p) => <span className="truncate">{customer(p.customer)}</span> },
        { id: 'fill', header: t('Fill limit'), width: 96, priority: 2, align: 'end', value: (p) => p.fillRatio, cell: (p) => fmtPct(p.fillRatio) },
        { id: 'jobs', header: t('Max jobs per trip'), width: 144, priority: 3, align: 'end', value: (p) => p.maxJobsPerTrip, cell: (p) => p.maxJobsPerTrip },
        { id: 'speed', header: t('Speed (km/h)'), width: 118, priority: 4, align: 'end', value: (p) => p.averageSpeedKmh, cell: (p) => p.averageSpeedKmh },
        { id: 'stop', header: t('Minutes per stop'), width: 140, priority: 5, align: 'end', value: (p) => p.fixedMinutesPerStop, cell: (p) => p.fixedMinutesPerStop },
        { id: 'unit', header: t('Minutes per unit'), width: 136, priority: 6, align: 'end', value: (p) => p.variableMinutesPerUnit, cell: (p) => p.variableMinutesPerUnit },
        { id: 'shift', header: t('Driver shift'), width: 120, priority: 7, cell: (p) => `${p.driverShiftStart.slice(0, 5)}–${p.driverShiftEnd.slice(0, 5)}` },
      ],
      blank: { orderType: 'Delivery', warehouse: warehouses?.length === 1 ? warehouses[0]!.id : '', fillRatio: 0.95, averageSpeedKmh: 60, maxJobsPerTrip: 45, overnight: false, driverShiftStart: '06:30', driverShiftEnd: '18:30', addressWindowStart: '07:00', addressWindowEnd: '18:00', fixedMinutesPerStop: 18, variableMinutesPerUnit: 0.12 },
      fields: [
        { key: 'templateName', label: 'Name', kind: 'text', required: true, fixed: true },
        { key: 'customer', label: 'Customer', kind: 'select', required: true, options: customers?.map((c) => ({ value: c.name, label: c.customerName })) },
        { key: 'orderType', label: 'Order type', kind: 'select', required: true, options: ['Delivery', 'Pickup'].map((v) => ({ value: v, label: t(v) })) },
        { key: 'warehouse', label: 'Warehouse', kind: 'select', required: true, options: warehouses?.map((w) => ({ value: w.id, label: w.name })) },
        { key: 'fillRatio', label: 'Fill limit (%)', kind: 'percent', required: true, hint: 'How full the engine may load a truck, by volume and by weight.' },
        { key: 'averageSpeedKmh', label: 'Average speed (km/h)', kind: 'number', required: true },
        { key: 'maxJobsPerTrip', label: 'Max jobs per trip', kind: 'number', required: true },
        { key: 'overnight', label: 'Overnight trips allowed', kind: 'check' },
        { key: 'driverShiftStart', label: 'Driver shift from', kind: 'time', required: true },
        { key: 'driverShiftEnd', label: 'Driver shift to', kind: 'time', required: true },
        { key: 'addressWindowStart', label: 'Deliveries from', kind: 'time', required: true },
        { key: 'addressWindowEnd', label: 'Deliveries until', kind: 'time', required: true },
        { key: 'fixedMinutesPerStop', label: 'Fixed minutes per stop', kind: 'number', required: true },
        { key: 'variableMinutesPerUnit', label: 'Extra minutes per unit', kind: 'number', required: true },
      ],
      summary: ({ fixedMinutesPerStop: f, variableMinutesPerUnit: v }) => <p>{t('A stop with 100 units takes about')} <strong>{tn('{0} minute', '{0} minutes', Math.round((f ?? 0) + (v ?? 0) * 100))}</strong>.</p>,
    }
  }, [customers, warehouses])
  return <MasterPage config={config} search={search} />
}
