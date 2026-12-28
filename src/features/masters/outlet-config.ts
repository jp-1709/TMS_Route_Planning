import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { t } from '@/i18n'
import { api } from '@/services/api'
import type { OutletModel } from '@/services/models'
import type { FieldDef } from './master-form'
import { masterQuery } from './queries'

export const OUTLET_BLANK: Partial<OutletModel> = { customer: '', windowStart: '07:00', windowEnd: '18:00' }

/** Shared by the Outlets screen and the import wizard. */
export function useOutletFields(): FieldDef<OutletModel>[] {
  const brands = useQuery(masterQuery(api.resources.brands)).data
  const outlets = useQuery(masterQuery(api.resources.outlets)).data
  return useMemo(() => {
    const used = (values: (string | null | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))].sort().map((v) => ({ value: v, label: v }))
    return [
      { key: 'name', label: 'Outlet code', kind: 'text', required: true, fixed: true, mono: true, hint: 'The consignee code used in the warehouse files.' },
      { key: 'outletName', label: 'Name', kind: 'text', required: true },
      { key: 'brand', label: 'Brand', kind: 'select', required: true, options: brands?.map((b) => ({ value: b.name, label: b.brandName })) },
      { key: 'region', label: 'Region', kind: 'combo', required: true, options: used(outlets?.map((o) => o.region) ?? []) },
      { key: 'latitude', label: 'Latitude', kind: 'number', hint: 'Without coordinates its orders cannot be routed.' },
      { key: 'longitude', label: 'Longitude', kind: 'number' },
      { key: 'windowStart', label: 'Deliveries from', kind: 'time' },
      { key: 'windowEnd', label: 'Deliveries until', kind: 'time' },
      { key: 'requiredPermit', label: 'Permit needed', kind: 'combo', options: used(outlets?.map((o) => o.requiredPermit) ?? []), hint: t('Only trucks with this permit can deliver here.') },
    ]
  }, [brands, outlets])
}
