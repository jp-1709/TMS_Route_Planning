import { Ban, History } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CargoChips, Warn } from '@/components/data/chips'
import { Skeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Checkbox, SearchInput, Select } from '@/components/ui/form'
import { expiryState } from '@/domain/fleet'
import { Permits, Shift } from '@/features/fleet/cells'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtCbm, fmtDate } from '@/lib/format'
import { change } from './state'
import type { FleetChoice, Wizard } from './use-wizard'

const SIZES = { small: ['Up to 5 t', 0, 5], medium: ['5 to 12 t', 5, 12], large: ['Over 12 t', 12, Infinity] } as const

export function VehiclesStep({ w }: { w: Wizard }) {
  const [text, setText] = useState('')
  const [size, setSize] = useState<keyof typeof SIZES | ''>('')
  const [region, setRegion] = useState('')
  const regions = useMemo(() => [...new Set(w.outlets.map((o) => o.region))].sort(), [w.outlets])
  // A vehicle serves a region when it holds the permit of at least one outlet there.
  const needed = useMemo(() => w.outlets.filter((o) => o.region === region).map((o) => o.requiredPermit ?? ''), [w.outlets, region])
  const rows = w.fleet.filter(({ vehicle: v }) => {
    const [, from, to] = size ? SIZES[size] : ['', 0, Infinity]
    return (!text || `${v.name} ${v.vehicleType}`.toLowerCase().includes(text.trim().toLowerCase())) && v.payloadT > from && v.payloadT <= to && (!region || needed.some((p) => !p || v.permits.includes(p)))
  })
  const usual = w.fleet.filter((f) => w.previous.includes(f.vehicle.name))
  const set = (f: FleetChoice, on: boolean) => {
    const next = { ...w.state.fleet }
    if (on) next[f.vehicle.name] = f.driver
    else delete next[f.vehicle.name]
    change({ fleet: next })
  }
  const takeUsual = () => change({ fleet: { ...w.state.fleet, ...Object.fromEntries(usual.filter((f) => !f.block).map((f) => [f.vehicle.name, f.driver])) } })
  if (w.loading.fleet) return <div className="space-y-2 p-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SearchInput data-page-search label={t('Search number or type')} value={text} onValueChange={setText} className="w-full sm:w-56" />
        <Select aria-label={t('Region served')} className="w-auto" value={region} onChange={(e) => setRegion(e.target.value)}><option value="">{t('All regions')}</option>{regions.map((r) => <option key={r}>{r}</option>)}</Select>
        <Select aria-label={t('Truck size')} className="w-auto" value={size} onChange={(e) => setSize(e.target.value as typeof size)}><option value="">{t('All sizes')}</option>{Object.entries(SIZES).map(([k, [label]]) => <option key={k} value={k}>{t(label)}</option>)}</Select>
        {w.previousDate && <Button className="ms-auto" disabled={!usual.some((f) => !f.block && !f.chosen)} onClick={takeUsual}><History /> {t('Use the fleet of {0}', fmtDate(w.previousDate))}</Button>}
      </div>
      <p className="px-3 py-2 text-sm text-muted">{t('Only vehicles and drivers approved for {0} can be chosen.', w.customerName)} {tn('{0} chosen.', '{0} chosen.', w.chosen.length)}</p>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-raised text-xs text-muted">
            <tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:text-start [&>th]:font-medium">
              <th><span className="sr-only">{t('Choose')}</span></th><th>{t('Vehicle')}</th><th>{t('Driver')}</th><th className="text-end!">{t('Payload (t)')}</th><th className="text-end!">{t('CBM')}</th>
              <th className="max-2xl:hidden">{t('L × W × H (m)')}</th><th className="max-xl:hidden">{t('Permits')}</th><th className="max-2xl:hidden">{t('Temperature')}</th><th className="max-xl:hidden">{t('Shift')}</th><th className="max-2xl:hidden">{t('Overnight')}</th><th>{t('Alerts')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => {
              const v = f.vehicle
              const off = !!f.block && !f.chosen
              const soon = expiryState(v.auditExpiry, w.date) === 'soon'
              return (
                <tr key={v.name} className={cn('border-t [&>td]:px-3 [&>td]:py-2', f.chosen && 'bg-selected', off && 'text-muted')}>
                  <td><label className="grid size-6 place-items-center"><Checkbox checked={f.chosen} disabled={off} onChange={(e) => set(f, e.target.checked)} aria-label={t('Choose {0}', v.name)} /></label></td>
                  <td><span className="font-mono font-medium">{v.name}</span><span className="block text-xs text-muted">{v.vehicleType}</span></td>
                  <td>
                    <Select aria-label={t('Driver of {0}', v.name)} className="min-w-36" value={f.driver} disabled={off && f.drivers.length < 2} onChange={(e) => change({ fleet: { ...w.state.fleet, [v.name]: e.target.value } })}>
                      {!f.driver && <option value="">{t('Choose a driver')}</option>}
                      {f.drivers.map((d) => <option key={d.name} value={d.name}>{d.driverName}</option>)}
                    </Select>
                  </td>
                  <td className="text-end">{v.payloadT}</td>
                  <td className="text-end">{fmtCbm(v.cbm)}</td>
                  <td className="whitespace-nowrap max-2xl:hidden">{v.lengthM} × {v.widthM} × {v.heightM}</td>
                  <td className="max-xl:hidden"><Permits values={v.permits} tabIndex={0} max={1} /></td>
                  <td className="max-2xl:hidden"><CargoChips types={v.temperatureCapability} max={1} tabIndex={0} /></td>
                  <td className="whitespace-nowrap max-xl:hidden"><Shift from={v.shiftStart} to={v.shiftEnd} /></td>
                  <td className="max-2xl:hidden">{v.overnightAllowed ? t('Yes') : t('No')}</td>
                  <td>{f.block ? <span className="inline-flex items-center gap-1 text-danger"><Ban aria-hidden className="size-3.5 shrink-0" />{t(f.block)}</span> : soon ? <Warn>{t('Audit ends {0}', fmtDate(v.auditExpiry!))}</Warn> : null}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-muted">{t('No vehicle matches these filters.')}</p>}
      </div>
    </>
  )
}
