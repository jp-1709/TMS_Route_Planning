import { useVirtualizer } from '@tanstack/react-virtual'
import { Link } from '@tanstack/react-router'
import { ChevronDown, PackageOpen } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { CargoChips, Tag, Warn } from '@/components/data/chips'
import { EmptyState, Skeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Checkbox, SearchInput } from '@/components/ui/form'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtCbm, fmtDate, fmtKg } from '@/lib/format'
import { addDays } from '@/lib/time'
import type { PlanJob } from '@/services/models'
import { change } from './state'
import type { Wizard } from './use-wizard'

/** Orders received after this hour of the day before are the extra afternoon ones. */
const LATE_FROM = '12:00:00'
interface Group {
  id: string
  label: string
  level: 0 | 1 | 2
  jobs: PlanJob[]
  open?: boolean
}
const sum = (jobs: PlanJob[], get: (j: PlanJob) => number) => jobs.reduce((n, j) => n + get(j), 0)

export function JobsStep({ w }: { w: Wizard }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const scroll = useRef<HTMLDivElement>(null)
  const { jobs, places, selected } = w
  const lateFrom = w.date && `${addDays(w.date, -1)} ${LATE_FROM}`
  const isNew = (j: PlanJob) => j.received >= lateFrom

  const rows = useMemo(() => {
    const needle = text.trim().toLowerCase()
    const found = jobs.filter((j) => !needle || `${j.id} ${j.reference} ${places.get(j.outlet)?.name} ${places.get(j.outlet)?.region}`.toLowerCase().includes(needle))
    const regions = Map.groupBy(found, (j) => places.get(j.outlet)?.region ?? t('Unknown region'))
    const out: Group[] = []
    for (const [region, inRegion] of [...regions].sort((a, b) => b[1].length - a[1].length)) {
      out.push({ id: `r ${region}`, label: region, level: 0, jobs: inRegion })
      const byOutlet = [...Map.groupBy(inRegion, (j) => j.outlet)].map(([id, list]) => ({ id, name: places.get(id)?.name ?? id, list }))
      for (const o of byOutlet.sort((a, b) => a.name.localeCompare(b.name))) {
        const isOpen = open.has(o.id)
        out.push({ id: o.id, label: o.name, level: 1, jobs: o.list, open: isOpen })
        if (isOpen) for (const j of o.list) out.push({ id: j.id, label: j.id, level: 2, jobs: [j] })
      }
    }
    return out
  }, [jobs, places, text, open])
  // The virtualizer keeps its own state, which the compiler rule cannot see.
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: () => 44, overscan: 10, getItemKey: (i) => rows[i]!.id })

  const pick = (list: PlanJob[], on: boolean) => {
    const next = new Set(selected)
    for (const j of list) if (on) next.add(j.id); else next.delete(j.id)
    change({ jobs: next.size === jobs.length ? null : [...next] })
  }
  const toggleOpen = (id: string) => {
    const next = new Set(open)
    if (!next.delete(id)) next.add(id)
    setOpen(next)
  }
  if (w.loading.jobs) return <div className="space-y-2 p-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
  if (!jobs.length)
    return <EmptyState icon={PackageOpen} title={t('No free orders on {0}', fmtDate(w.date))} text={t('Orders that are already on a draft plan are not listed.')} action={<><Button onClick={() => change({ step: 'configuration' })}>{t('Change the date')}</Button><Button asChild><Link to="/orders" search={{ from: w.date, to: w.date }}>{t('Open Orders')}</Link></Button></>} />
  const late = jobs.filter((j) => isNew(j) && !selected.has(j.id)).length
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SearchInput data-page-search label={t('Search order, reference, outlet or region')} value={text} onValueChange={setText} className="w-full sm:w-80" />
        <Button onClick={() => pick(jobs, true)} disabled={selected.size === jobs.length}>{t('Select all')}</Button>
        <Button onClick={() => pick(jobs, false)} disabled={!selected.size}>{t('Select none')}</Button>
        <p className="ms-auto text-sm" aria-live="polite">{t('{0} of {1} jobs selected', selected.size, jobs.length)}{late > 0 && <span className="text-warning">. {tn('{0} new one is not selected', '{0} new ones are not selected', late)}</span>}</p>
      </div>
      <div ref={scroll} role="region" aria-label={t('Jobs by region and outlet')} tabIndex={0} className="min-h-0 flex-1 overflow-auto -outline-offset-2">
        <ul className="relative" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((v) => {
            const g = rows[v.index]!
            const on = g.jobs.filter((j) => selected.has(j.id)).length
            const job = g.level === 2 ? g.jobs[0]! : null
            const place = g.level > 0 ? places.get(g.jobs[0]!.outlet) : undefined
            const fresh = g.level > 0 ? g.jobs.filter(isNew).length : 0
            return (
              <li key={v.key} style={{ transform: `translateY(${v.start}px)` }} className={cn('absolute inset-x-0 top-0 flex h-11 items-center gap-2 border-b px-3 text-sm', g.level === 0 ? 'bg-raised font-semibold' : g.level === 1 ? 'ps-6' : 'bg-bg ps-14')}>
                <label className="grid size-6 shrink-0 place-items-center">
                  <Checkbox aria-label={t('Select {0}', g.label)} checked={on === g.jobs.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < g.jobs.length }} onChange={() => pick(g.jobs, on < g.jobs.length)} />
                </label>
                {g.level === 1 ? (
                  <button type="button" aria-expanded={g.open} onClick={() => toggleOpen(g.id)} className="flex min-w-0 items-center gap-1.5 text-start"><ChevronDown aria-hidden className={cn('size-4 shrink-0 text-muted transition-transform', !g.open && '-rotate-90 rtl:rotate-90')} /><span className="truncate">{g.label}</span></button>
                ) : <span className={cn('truncate', job && 'font-mono')}>{g.label}{job && <span className="ms-3 text-muted">{job.reference}</span>}</span>}
                {fresh > 0 && <Tag className="border-accent text-text">{g.level === 1 && fresh < g.jobs.length ? t('{0} new', fresh) : t('New')}</Tag>}
                {job?.leftOver && <Tag>{t('Left over from {0}', job.leftOver)}</Tag>}
                {g.level === 1 && place?.lat == null && <Warn>{t('No coordinates')}</Warn>}
                <span className="ms-auto flex shrink-0 items-center gap-4">
                  {g.level > 0 && <span className="max-md:hidden"><CargoChips types={[...new Set(g.jobs.flatMap((j) => j.cargo))]} tabIndex={0} /></span>}
                  {g.level < 2 && <span className="w-16 text-end text-muted max-sm:hidden">{tn('{0} job', '{0} jobs', g.jobs.length)}</span>}
                  <span className="w-20 text-end">{fmtCbm(sum(g.jobs, (j) => j.cbm))} m³</span>
                  <span className="w-20 text-end max-sm:hidden">{fmtKg(sum(g.jobs, (j) => j.kg))} kg</span>
                </span>
              </li>
            )
          })}
        </ul>
        {!rows.length && <p className="p-6 text-center text-muted">{t('Nothing matches.')}</p>}
      </div>
    </>
  )
}
