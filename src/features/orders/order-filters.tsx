import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useMemo } from 'react'
import { CargoChip, StatusBadge } from '@/components/data/chips'
import { FilterButton, MultiFilter } from '@/components/data/table-tools'
import { useSession } from '@/components/shell/app-shell'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/form'
import { Popover } from '@/components/ui/overlay'
import { ORDER_TABS, type OrderStatus } from '@/domain/status'
import { t } from '@/i18n'
import { fmtDate } from '@/lib/format'
import { addDays } from '@/lib/time'
import { CARGO_TYPES } from '@/services/types'
import { outletsQuery } from './queries'
import { clearedFilters, hasOrderFilters, type OrdersSearch } from './search'

type Change = (patch: Partial<OrdersSearch>) => void
const orNone = <V,>(v: V[]) => (v.length ? v : undefined)

export function OrderFilters({ search, onChange }: { search: OrdersSearch; onChange: Change }) {
  const { data: outlets = [] } = useQuery(outletsQuery)
  const options = useMemo(() => {
    const brands = new Map(outlets.map((o) => [o.brand, o.brandName]))
    return {
      brand: [...brands].map(([value, label]) => ({ value, label })),
      region: [...new Set(outlets.map((o) => o.region))].sort().map((value) => ({ value, label: value })),
      outlet: outlets.map((o) => ({ value: o.code, label: o.name, note: o.code })),
    }
  }, [outlets])
  const statuses: readonly OrderStatus[] = ORDER_TABS[search.tab ?? 'pending']
  return (
    <>
      <DateFilter search={search} onChange={onChange} />
      <MultiFilter label={t('Brand')} options={options.brand} value={search.brand ?? []} onChange={(v) => onChange({ brand: orNone(v) })} />
      <MultiFilter label={t('Outlet')} options={options.outlet} value={search.outlet ?? []} onChange={(v) => onChange({ outlet: orNone(v) })} />
      <MultiFilter label={t('Region')} options={options.region} value={search.region ?? []} onChange={(v) => onChange({ region: orNone(v) })} />
      <MultiFilter label={t('Cargo')} options={CARGO_TYPES.map((c) => ({ value: c, label: t(c), render: <CargoChip type={c} /> }))} value={search.cargo ?? []} onChange={(v) => onChange({ cargo: orNone(v) })} />
      {statuses.length > 1 && (
        <MultiFilter label={t('Status')} options={statuses.map((s) => ({ value: s, label: t(s), render: <StatusBadge status={s} /> }))} value={search.status ?? []} onChange={(v) => onChange({ status: orNone(v) })} />
      )}
      {search.plan && (
        <Button className="border-primary-text bg-selected hover:bg-selected" onClick={() => onChange({ plan: undefined, unassigned: undefined })} aria-label={t('Remove the plan filter')}>
          {search.unassigned ? t('No trip on {0}', search.plan) : t('Plan {0}', search.plan)} <X />
        </Button>
      )}
      {hasOrderFilters(search) && <Button variant="ghost" onClick={() => onChange(clearedFilters)}>{t('Clear all')}</Button>}
    </>
  )
}

function DateFilter({ search: { from, to }, onChange }: { search: OrdersSearch; onChange: Change }) {
  const today = useSession().data?.today
  const presets = today
    ? ([
        ['Today', today, today],
        ['Tomorrow', addDays(today, 1), addDays(today, 1)],
        ['Next 7 days', addDays(today, 1), addDays(today, 7)],
        ['Last 7 days', addDays(today, -7), addDays(today, -1)],
      ] as const)
    : []
  const active = from || to
  const label = !active ? t('Date') : from === to ? fmtDate(from!) : from && to ? t('{0} to {1}', fmtDate(from), fmtDate(to)) : from ? t('From {0}', fmtDate(from)) : t('Until {0}', fmtDate(to!))
  return (
    <Popover label={t('Shipment date')} trigger={<FilterButton label={label} count={0} />}>
      <div className="grid grid-cols-2 gap-1.5">
        {presets.map(([name, a, b]) => (
          <Button key={name} size="sm" className={from === a && to === b ? 'border-primary-text bg-selected' : ''} onClick={() => onChange({ from: a, to: b })}>{t(name)}</Button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Field label={t('From')}>{(p) => <Input {...p} type="date" className="px-1.5" value={from ?? ''} max={to} onChange={(e) => onChange({ from: e.target.value || undefined })} />}</Field>
        <Field label={t('To')}>{(p) => <Input {...p} type="date" className="px-1.5" value={to ?? ''} min={from} onChange={(e) => onChange({ to: e.target.value || undefined })} />}</Field>
      </div>
      {active && <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => onChange({ from: undefined, to: undefined })}>{t('Any date')}</Button>}
    </Popover>
  )
}
