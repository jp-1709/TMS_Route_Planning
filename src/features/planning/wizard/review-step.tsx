import { CircleCheck, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t, tn } from '@/i18n'
import { fmtCbm, fmtDate, fmtInt, fmtKg } from '@/lib/format'
import type { StepId } from './state'
import type { Wizard } from './use-wizard'

const STRANDED: Record<string, string> = {
  permit: 'No chosen truck holds the permit {0}', temperature: 'No chosen truck is certified for {0} cargo', no_coordinates: '{0} has no map coordinates', vehicle: 'No chosen truck can be used: {0}',
}

export function ReviewStep({ w, onGo }: { w: Wizard; onGo: (s: StepId) => void }) {
  const { totals: x } = w
  const limitCbm = x.truckCbm * w.rules!.fillRatio
  const limitKg = x.truckKg * w.rules!.fillRatio
  const left = w.jobs.length - x.jobs
  const warnings: { text: string; step: StepId; fix: string }[] = [
    ...(x.cbm > limitCbm ? [{ text: t('The jobs need {0} m³ more than the trucks may load at the fill limit.', fmtCbm(x.cbm - limitCbm)), step: 'vehicles' as const, fix: t('Add vehicles') }] : []),
    ...(x.kg > limitKg ? [{ text: t('The jobs weigh {0} kg more than the trucks may load at the fill limit.', fmtKg(x.kg - limitKg)), step: 'vehicles' as const, fix: t('Add vehicles') }] : []),
    ...w.stranded.map((s) => ({ text: `${t(STRANDED[s.code] ?? '{0}', s.what)}. ${tn('{0} job will stay unassigned.', '{0} jobs will stay unassigned.', s.jobs)}`, step: (s.code === 'no_coordinates' ? 'jobs' : 'vehicles') as StepId, fix: s.code === 'no_coordinates' ? t('Review jobs') : t('Change vehicles') })),
    ...(left ? [{ text: tn('{0} free job of this day is not selected.', '{0} free jobs of this day are not selected.', left), step: 'jobs' as const, fix: t('Review jobs') }] : []),
  ]
  const facts = [
    [t('Movement date'), fmtDate(w.date)], [t('Customer'), w.customerName], [t('Vehicles'), fmtInt(w.chosen.length)], [t('Jobs'), fmtInt(x.jobs)], [t('Lines'), fmtInt(x.lines)], [t('Quantity'), fmtInt(x.qty)], [t('Outlets'), fmtInt(x.outlets)], [t('Volume'), `${fmtCbm(x.cbm)} m³`], [t('Weight'), `${fmtKg(x.kg)} kg`],
  ]
  return (
    <div className="max-w-3xl overflow-y-auto p-5">
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">{facts.map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>)}</dl>
      <h3 className="mt-6 mb-2 font-semibold">{t('Checks')}</h3>
      {warnings.length ? (
        <ul className="divide-y rounded-lg border">
          {warnings.map((x) => (
            <li key={x.text} className="flex flex-wrap items-center gap-3 px-3 py-2.5"><TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" /><span className="min-w-52 flex-1">{x.text}</span><Button size="sm" onClick={() => onGo(x.step)}>{x.fix}</Button></li>
          ))}
        </ul>
      ) : <p className="flex items-center gap-2 text-success"><CircleCheck aria-hidden className="size-4" />{t('Every job fits the rules of at least one chosen truck.')}</p>}
      <p className="mt-4 text-sm text-muted">{t('Jobs that cannot be placed are listed on the plan board with the reason. Distances and times are estimates.')}</p>
      <h3 className="mt-6 mb-2 font-semibold">{t('Vehicles')}</h3>
      <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{w.trucks.map((x) => <li key={x.id} className="flex justify-between gap-3 border-b py-1.5"><span><span className="font-mono font-medium">{x.id}</span> <span className="text-muted">{x.type}</span></span><span>{x.driverName}</span></li>)}</ul>
    </div>
  )
}
