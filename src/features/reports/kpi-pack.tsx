import { Link } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'
import { CatchBoundary } from '@tanstack/react-router'
import { lazy, Suspense, type ReactNode } from 'react'
import { ErrorState, Skeleton } from '@/components/data/states'
import type { Pack } from '@/domain/report'
import { durationText } from '@/domain/trip'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { EMPTY, fmtDate, fmtInt, fmtPct } from '@/lib/format'
import type { ReportTrip } from '@/services/models'
import { byMonth, packFacts, periodText, reasonText } from './pack-text'

const charts = () => import('./charts')
const Deliveries = lazy(() => charts().then((m) => ({ default: m.DeliveriesChart })))
const Utilization = lazy(() => charts().then((m) => ({ default: m.UtilizationChart })))
const Stops = lazy(() => charts().then((m) => ({ default: m.StopsChart })))

const Card = ({ title, note, className, children }: { title: string; note?: string; className?: string; children: ReactNode }) => (
  <section aria-label={title} className={cn('min-w-0 rounded-lg border bg-surface p-4', className)}>
    <h2 className="font-semibold">{title}</h2>
    {note && <p className="text-sm text-muted">{note}</p>}
    <div className="mt-3">{children}</div>
  </section>
)
const Chart = ({ children }: { children: ReactNode }) => (
  <CatchBoundary getResetKey={() => 'chart'} errorComponent={({ error, reset }) => <ErrorState error={error} onRetry={reset} title={t('The chart could not be loaded')} />}>
    <Suspense fallback={<Skeleton className="h-60 rounded-md!" />}>{children}</Suspense>
  </CatchBoundary>
)
const th = 'px-2 py-1.5 text-start text-xs font-medium text-muted'
const num = 'px-2 py-1.5 text-end'

export default function KpiPack({ pack: p, threshold, brand }: { pack: Pack<ReportTrip>; threshold: number; brand: boolean }) {
  const each = byMonth(p.periods) ? t('By month') : t('By day')
  const most = p.delays[0]?.trips ?? 1
  return (
    <div className="grid gap-3 p-4">
      <dl aria-label={t('Key figures')} className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg border bg-surface p-4 md:grid-cols-3 xl:grid-cols-6">
        {packFacts(p, threshold).map(([label, value, note]) => <div key={label}><dt className="text-sm text-muted">{label}</dt><dd><span className="text-xl font-semibold">{value}</span><span className="block text-xs text-muted">{note}</span></dd></div>)}
      </dl>
      {brand && <p className="text-sm text-muted">{t('Trips that carry the chosen brand. Their figures cover the whole truck.')}</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title={t('Deliveries, planned and completed')} note={each}><Chart><Deliveries periods={p.periods} /></Chart></Card>
        <Card title={t('Average utilization')} note={each}><Chart><Utilization periods={p.periods} /></Chart></Card>
        <Card title={t('Planned stops')} note={each}><Chart><Stops periods={p.periods} /></Chart></Card>
        <Card title={t('Delay reasons')} note={t('Late trips, most frequent reason first')}>
          {p.delays.length ? (
            <table className="w-full text-sm">
              <thead><tr className="border-b"><th scope="col" className={th}>{t('Reason')}</th><th scope="col" className={cn(th, 'w-1/3')}>{t('Trips')}</th><th scope="col" className={cn(th, 'text-end')}>{t('Running share')}</th><th scope="col" className={cn(th, 'text-end')}>{t('Time over plan')}</th></tr></thead>
              <tbody>
                {p.delays.map((d) => (
                  <tr key={d.reason} className="border-b last:border-b-0">
                    <th scope="row" className="px-2 py-1.5 text-start font-normal">{reasonText(d.reason)}</th>
                    <td className="px-2 py-1.5"><span className="flex items-center gap-2"><span aria-hidden className="h-4 rounded-e-sm bg-(--series-1)" style={{ width: `${(d.trips / most) * 80}%` }} />{fmtInt(d.trips)}</span></td>
                    <td className={num}>{fmtPct(d.share)}</td>
                    <td className={num}>{durationText(d.minutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="flex items-center gap-2 text-muted"><CircleCheck aria-hidden className="size-4 text-success" />{t('No late trips in this period.')}</p>}
        </Card>
      </div>
      <Card title={t('Trips above 100%')}>
        {p.over.length ? (
          <div className="overflow-x-auto" role="region" aria-label={t('Trips above 100%, table')} tabIndex={0}>
            <table className="w-full min-w-160 text-sm">
              <thead><tr className="border-b"><th scope="col" className={th}>{t('Trip')}</th><th scope="col" className={th}>{t('Date')}</th><th scope="col" className={th}>{t('Vehicle')}</th><th scope="col" className={cn(th, 'text-end')}>{t('Volume')}</th><th scope="col" className={cn(th, 'text-end')}>{t('Weight')}</th><th scope="col" className={th}>{t('Reason for the overload')}</th></tr></thead>
              <tbody>{p.over.map((x) => (
                <tr key={x.name} className="border-b last:border-b-0">
                  <th scope="row" className="px-2 py-1.5 text-start font-normal"><Link to="/trips/$tripId" params={{ tripId: x.name }} className="font-mono text-primary-text hover:underline">{x.name}</Link></th>
                  <td className="px-2 py-1.5 whitespace-nowrap">{fmtDate(x.movement_date)}</td><td className="px-2 py-1.5 font-mono">{x.vehicle}</td>
                  <td className={cn(num, x.volume_utilization > 1 && 'font-semibold text-danger')}>{fmtPct(x.volume_utilization)}</td><td className={cn(num, x.weight_utilization > 1 && 'font-semibold text-danger')}>{fmtPct(x.weight_utilization)}</td>
                  <td className="px-2 py-1.5">{x.override_reason ? `${x.override_reason} (${x.override_by ?? ''})` : t('No reason recorded')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="flex items-center gap-2 text-muted"><CircleCheck aria-hidden className="size-4 text-success" />{t('No trip was above 100%.')}</p>}
      </Card>
      <Card title={t('All figures')} note={each}>
        <div className="overflow-x-auto" role="region" aria-label={t('All figures, table')} tabIndex={0}>
          <table className="w-full min-w-160 text-sm">
            <thead><tr className="border-b">{[t('Period'), t('Trips'), t('Planned deliveries'), t('Completed deliveries'), t('Stops'), t('Avg volume'), t('Avg weight'), t('On time')].map((h, i) => <th key={h} scope="col" className={cn(th, i > 0 && 'text-end')}>{h}</th>)}</tr></thead>
            <tbody>{p.periods.map((d) => (
              <tr key={d.key} className="border-b last:border-b-0">
                <th scope="row" className="px-2 py-1.5 text-start font-normal whitespace-nowrap">{periodText(d.key)}</th>
                {[fmtInt(d.trips), fmtInt(d.jobs), fmtInt(d.delivered), fmtInt(d.stops), fmtPct(d.volume), fmtPct(d.weight), d.onTime === null ? EMPTY : fmtPct(d.onTime)].map((v, i) => <td key={i} className={num}>{v}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
