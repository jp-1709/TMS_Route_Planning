import { useDroppable } from '@dnd-kit/core'
import { useVirtualizer } from '@tanstack/react-virtual'
import { CircleCheck } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { SearchInput } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import type { Truck, UnassignedReason } from '@/domain/planning'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { JobRow, type DropTarget } from './rows'
import { useBoard } from './session'
import { LoadBars } from './trip-card'

const REASON: Record<UnassignedReason, [label: string, stripe: string]> = {
  capacity: ['Capacity', 'var(--util-over)'], permit: ['Permit', '#b78bff'], time_window: ['Time window', 'var(--util-near)'], temperature: ['Temperature', '#4cc3ff'], no_coordinates: ['No coordinates', '#f28fd8'], not_routed: ['Not routed', 'var(--util-under)'],
}

export function UnassignedPanel() {
  const list = useBoard((s) => s.layout.unassigned)
  const ctx = useBoard((s) => s.board.ctx)
  const draft = useBoard((s) => s.board.status === 'Draft')
  const [text, setText] = useState('')
  const [only, setOnly] = useState<UnassignedReason | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const { setNodeRef, isOver } = useDroppable({ id: 'unassigned', data: { vehicle: null } satisfies DropTarget, disabled: !draft })
  const counts = useMemo(() => Map.groupBy(list, (u) => u.code), [list])
  const reason = only && counts.has(only) ? only : null
  const rows = useMemo(() => {
    const needle = text.trim().toLowerCase()
    return list.flatMap((u) => {
      const job = ctx.jobs.get(u.job)
      if (!job || (reason && u.code !== reason)) return []
      const outlet = ctx.places.get(job.outlet)?.name ?? job.outlet
      return !needle || `${job.id} ${job.reference} ${outlet}`.toLowerCase().includes(needle) ? [{ ...u, job, outlet }] : []
    })
  }, [list, ctx, text, reason])
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: () => 88, overscan: 8, getItemKey: (i) => rows[i]!.job.id })
  return (
    <div ref={setNodeRef} className={cn('flex min-h-0 flex-1 flex-col', isOver && 'ring-2 ring-accent ring-inset')}>
      {list.length > 0 && (
        <div className="grid gap-2 border-b p-2.5">
          <SearchInput label={t('Search unassigned jobs')} value={text} onValueChange={setText} />
          <div role="group" aria-label={t('Reason')} className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {[...counts].map(([code, l]) => <Button key={code} size="sm" aria-pressed={reason === code} className={cn('shrink-0', reason === code && 'border-primary-text bg-selected hover:bg-selected')} onClick={() => setOnly(reason === code ? null : code)}>{t(REASON[code][0])} {l.length}</Button>)}
          </div>
        </div>
      )}
      <div ref={scroll} data-scroller role="region" aria-label={t('Unassigned jobs')} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto -outline-offset-2">
        {!list.length && <p className="flex items-center gap-2 p-4 text-sm"><CircleCheck aria-hidden className="size-4 shrink-0 text-success" />{t('Every selected job is on a trip.')}</p>}
        {list.length > 0 && !rows.length && <p className="p-4 text-sm text-muted">{t('Nothing matches.')}</p>}
        <ul className="relative" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((v) => {
            const u = rows[v.index]!
            return (
              <li key={v.key} data-index={v.index} ref={virtual.measureElement} style={{ transform: `translateY(${v.start}px)`, borderInlineStartColor: REASON[u.code][1] }} className="absolute inset-x-0 top-0 border-s-4 border-b">
                <JobRow job={u.job} onTrip={false} note={<><span className="block truncate font-medium">{u.outlet}</span><span className="block text-xs">{t(REASON[u.code][0])}<span className="text-muted">: {t(u.detail)}</span></span></>} />
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

export function UnusedVehicles() {
  const trucks = useBoard((s) => s.board.trucks)
  const trips = useBoard((s) => s.layout.trips)
  const free = useMemo(() => trucks.filter((x) => !trips.some((r) => r.vehicle === x.id)), [trucks, trips])
  return (
    <section aria-labelledby="unused" data-scroller className="max-h-1/4 shrink-0 overflow-y-auto border-t p-2.5">
      <h2 id="unused" className="mb-2 text-sm font-semibold">{t('Unused vehicles ({0})', free.length)}</h2>
      {free.length ? <ul className="grid gap-2">{free.map((x) => <Unused key={x.id} truck={x} />)}</ul> : <p className="text-sm text-muted">{t('All chosen vehicles have a trip.')}</p>}
    </section>
  )
}
function Unused({ truck }: { truck: Truck }) {
  const dragging = useBoard((s) => !!s.drag)
  const { setNodeRef, isOver } = useDroppable({ id: `trip ${truck.id}`, data: { vehicle: truck.id } satisfies DropTarget })
  return (
    <li ref={setNodeRef} className={cn('rounded-md border p-2 text-sm', isOver && 'ring-2 ring-accent')}>
      <span className="font-mono font-medium">{truck.id}</span> <span className="text-muted">{truck.type}</span>
      <span className="block text-xs text-muted">{truck.driverName}, {truck.kg / 1000} t, {truck.cbm} m³</span>
      {truck.blocked && <span className="block text-xs text-danger">{t(truck.blocked)}</span>}
      {dragging && <div className="mt-2"><LoadBars truck={truck} cbm={0} kg={0} /></div>}
    </li>
  )
}
