import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Field, Input, Select, Textarea } from '@/components/ui/form'
import { Dialog } from '@/components/ui/overlay'
import { closeErrors, dispatchErrors, durationText, isLate, overrun, stopErrors, timeAfter } from '@/domain/trip'
import { settingsQuery } from '@/features/masters/queries'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDate, fmtInt } from '@/lib/format'
import { toast } from '@/lib/toast'
import { api } from '@/services/api'
import { camelFields, snakeDoc } from '@/services/camel'
import { ApiError, ConflictError, errorMessage } from '@/services/errors'
import type { TripModel, TripStopModel } from '@/services/models'
import { startValue, useClock, useTripStep } from './queries'

type Fields = Record<string, string>
const serverFields = (e: unknown): Fields => (e instanceof ApiError ? camelFields(e.fields) : {})
const number = (text: string) => (text.trim() ? Number(text) : null)

/** The form's own checks first, then what the server answered. */
function useErrors(own: Fields, error: unknown) {
  const [tried, setTried] = useState(false)
  const shown: Fields = { ...serverFields(error), ...(tried && camelFields(own)) }
  return { at: (k: string) => (shown[k] ? t(shown[k]) : undefined), shown, valid: !Object.keys(own).length, setTried }
}
function Failure({ error, fields }: { error: unknown; fields: string[] }) {
  if (!error || fields.some((f) => serverFields(error)[f])) return null
  return <p role="alert" className="mt-4 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{errorMessage(error)}{error instanceof ConflictError && ` ${t('The newer version is loaded now. Check it and save again.')}`}</p>
}
function TimeField({ label, value, onChange, full, error, after, onNow }: { label: string; value: string; onChange: (v: string) => void; full?: string; error?: string; after?: string; onNow: () => void }) {
  const nextDay = full && after && full.slice(0, 10) > after.slice(0, 10)
  return (
    <Field label={label} required error={error} hint={full ? `${fmtDate(full)}${nextDay ? `, ${t('the next day')}` : ''}` : undefined}>
      {(p) => <div className="flex gap-2"><Input {...p} type="time" value={value} onChange={(e) => onChange(e.target.value)} /><Button onClick={onNow}>{t('Now')}</Button></div>}
    </Field>
  )
}
const Odometer = ({ label, value, onChange, error, hint }: { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode }) => (
  <Field label={label} required error={error} hint={hint}>{(p) => <Input {...p} inputMode="numeric" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ''))} />}</Field>
)
function Form({ title, description, action, busy, onClose, onSubmit, children, variant = 'primary' }: { title: string; description?: string; action: string; busy: boolean; onClose: () => void; onSubmit: () => void; children: ReactNode; variant?: 'primary' | 'accent' | 'danger' }) {
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSubmit()
  }
  return (
    <Dialog open onOpenChange={onClose} title={title} description={description}>
      <form noValidate onSubmit={submit}>
        {children}
        <div className="mt-5 flex justify-end gap-2"><Button onClick={onClose}>{t('Back')}</Button><Button type="submit" variant={variant} disabled={busy}>{action}</Button></div>
      </form>
    </Dialog>
  )
}

export function DispatchForm({ trip, onClose }: { trip: TripModel; onClose: () => void }) {
  const clock = useClock()
  const [start, setStart] = useState(() => startValue(clock(), trip.plannedStart))
  const [km, setKm] = useState('')
  const day = trip.movementDate
  const args = { actualStart: start && `${day} ${start}:00`, startOdometer: number(km) }
  const step = useTripStep(trip.name, api.trips.dispatch, () => {
    toast.success(t('{0} is on the road', trip.name))
    onClose()
  })
  const errors = useErrors(dispatchErrors(snakeDoc(args)), step.error)
  const lines = trip.load.reduce((n, s) => n + s.keys.length, 0)
  const open = lines - trip.loaded.length
  const last = trip.lastOdometer
  return (
    <Form title={t('Dispatch {0}', trip.name)} description={`${trip.vehicle}, ${trip.driver.driverName}`} action={t('Dispatch')} variant="accent" busy={step.isPending} onClose={onClose} onSubmit={() => { errors.setTried(true); if (errors.valid) step.mutate(args) }}>
      {open > 0 && <p className="mb-4 flex gap-2 rounded-md border border-warning px-3 py-2 text-sm"><TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />{tn('{0} load line is not checked. This is noted on the trip.', '{0} load lines are not checked. This is noted on the trip.', open)}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TimeField label={t('Actual start')} value={start} onChange={setStart} full={args.actualStart} error={errors.at('actualStart')} onNow={() => setStart(clock().slice(11, 16))} />
        <Odometer label={t('Start odometer (km)')} value={km} onChange={setKm} error={errors.at('startOdometer')}
          hint={last === null ? undefined : args.startOdometer !== null && args.startOdometer < last ? <span className="text-warning">{t('Below the last reading, {0}. Check it.', fmtInt(last))}</span> : t('Last reading: {0}', fmtInt(last))} />
      </div>
      <Failure error={step.error} fields={['actualStart', 'startOdometer']} />
    </Form>
  )
}

type Result = 'all' | 'part' | 'none'
const RESULTS: [Result, string][] = [['all', 'Delivered'], ['part', 'Partial'], ['none', 'Failed']]
const OF = { Delivered: 'all', Partial: 'part', Failed: 'none' } as const

/** A trip submitted in ERPNext has left without a start time. Its planned start stands in, or today when that is still to come. */
const startOf = (trip: TripModel, now: string) => trip.actualStart ?? (trip.plannedStart < now ? trip.plannedStart : `${now.slice(0, 10)} 00:00:00`)

export function StopForm({ trip, stop, onClose }: { trip: TripModel; stop: TripStopModel; onClose: () => void }) {
  const clock = useClock()
  const start = startOf(trip, clock())
  const [arrival, setArrival] = useState(() => stop.actualArrival?.slice(11, 16) ?? startValue(clock(), stop.plannedArrival))
  const [departure, setDeparture] = useState(() => stop.actualDeparture?.slice(11, 16) ?? '')
  const [result, setResult] = useState<Result>(stop.outcome ? OF[stop.outcome] : 'all')
  const [note, setNote] = useState(stop.note ?? '')
  const [receivedBy, setReceivedBy] = useState('')
  const [got, setGot] = useState<Record<string, string>>(() => Object.fromEntries(stop.orders.flatMap((o) => o.items.flatMap((l, i) => (l.delivered !== null && l.delivered < l.qty ? [[`${o.id} ${i}`, String(l.delivered)]] : [])))))
  const lines = stop.orders.flatMap((o) => o.items.map((l, i) => ({ ...l, order: o.id, line: i, key: `${o.id} ${i}` })))
  const amount = (l: (typeof lines)[number]) => (result === 'all' ? l.qty : result === 'none' ? 0 : Math.min(l.qty, number(got[l.key] ?? '') ?? l.qty))
  const delivered = lines.reduce((n, l) => n + amount(l), 0)
  const actualArrival = arrival && timeAfter(arrival, start)
  const actualDeparture = departure && timeAfter(departure, actualArrival || start)
  const args = { outlet: stop.outlet, actualArrival, actualDeparture, note, receivedBy: receivedBy.trim() || undefined, short: lines.filter((l) => amount(l) < l.qty).map((l) => ({ order: l.order, line: l.line, qty: amount(l) })) }
  const step = useTripStep(trip.name, api.trips.recordStop, (saved) => {
    toast.success(t('{0} recorded', stop.outletName))
    for (const n of saved.notes ?? []) toast.warning(n)
    onClose()
  })
  const own = stopErrors(snakeDoc({ actualArrival, actualDeparture, note }), start, stop.qty, delivered)
  if (result === 'part' && delivered === stop.qty) own.short = 'Lower the quantity of at least one line.'
  const errors = useErrors(own, step.error)
  return (
    <Form title={stop.outletName} description={t('Stop {0}, planned {1} to {2}', stop.idx, stop.plannedArrival.slice(11, 16), stop.plannedDeparture.slice(11, 16))} action={t('Save stop')} busy={step.isPending} onClose={onClose} onSubmit={() => { errors.setTried(true); if (errors.valid) step.mutate(args) }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TimeField label={t('Arrival')} value={arrival} onChange={setArrival} full={actualArrival || undefined} after={start} error={errors.at('actualArrival')} onNow={() => setArrival(clock().slice(11, 16))} />
        <TimeField label={t('Departure')} value={departure} onChange={setDeparture} full={actualDeparture || undefined} after={actualArrival || start} error={errors.at('actualDeparture')} onNow={() => setDeparture(clock().slice(11, 16))} />
      </div>
      <fieldset className="mt-4">
        <legend className="mb-1.5 text-sm font-medium">{t('Result')}</legend>
        <div className="grid grid-cols-3 gap-2">
          {RESULTS.map(([value, label]) => (
            <label key={value} className={cn('flex h-11 cursor-pointer items-center justify-center gap-2 rounded-md border text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-primary-text', result === value && 'border-primary-text bg-selected')}>
              <input type="radio" name="result" className="sr-only" checked={result === value} onChange={() => setResult(value)} />{result === value && '✓ '}{t(label)}
            </label>
          ))}
        </div>
      </fieldset>
      {result === 'part' && (
        <div className="mt-4">
          <p className="mb-2 text-sm">{t('Enter what the outlet accepted. Unchanged lines count as delivered.')}</p>
          <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
            {lines.map((l) => (
              <li key={l.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1"><span className="font-mono text-xs">{l.code}</span><span className="block truncate text-muted">{l.description}</span></span>
                <Input inputMode="numeric" aria-label={t('Delivered of {0}, order {1}', l.code, l.order)} className="w-18 text-end" value={got[l.key] ?? String(l.qty)} onFocus={(e) => e.target.select()} onChange={(e) => setGot({ ...got, [l.key]: e.target.value.replace(/[^\d]/g, '') })} />
                <span className="w-14 text-muted">{t('of {0}', fmtInt(l.qty))}</span>
              </li>
            ))}
          </ul>
          {errors.at('short') && <p role="alert" className="mt-1.5 text-xs text-danger">{errors.at('short')}</p>}
        </div>
      )}
      {result !== 'none' && <Field label={t('Received by')} className="mt-3">{(p) => <Input {...p} autoComplete="off" value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} />}</Field>}
      <p className="mt-3 text-sm" aria-live="polite">{t('Delivered quantity: {0} of {1}', fmtInt(delivered), fmtInt(stop.qty))}</p>
      <Field label={t('Note')} required={result !== 'all'} error={errors.at('note')} className="mt-3">{(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <Failure error={step.error} fields={['actualArrival', 'actualDeparture', 'note', 'short']} />
    </Form>
  )
}

export function CloseForm({ trip, onClose }: { trip: TripModel; onClose: () => void }) {
  const clock = useClock()
  const settings = useQuery(settingsQuery).data
  const start = startOf(trip, clock())
  const last = trip.stops.map((s) => s.actualDeparture ?? '').sort().at(-1) || start
  const [end, setEnd] = useState(() => {
    const now = clock()
    return now >= last && now.slice(0, 10) === last.slice(0, 10) ? now.slice(11, 16) : ''
  })
  const [km, setKm] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const step = useTripStep(trip.name, api.trips.close, () => {
    toast.success(t('{0} is closed', trip.name))
    onClose()
  })
  const actualEnd = end && timeAfter(end, start)
  const args = { actualEnd, endOdometer: number(km), delayReason: reason || undefined, delayNote: note || undefined }
  const planned = { planned_start: trip.plannedStart, planned_end: trip.plannedEnd }
  const rules = { threshold: settings?.lateThresholdMinutes ?? 0, reasons: settings?.delayReasons ?? [] }
  const errors = useErrors(closeErrors(snakeDoc(args), { ...planned, actual_start: start, start_odometer: trip.startOdometer, stops: trip.stops.map((s) => ({ actual_departure: s.actualDeparture, outcome: s.outcome })) }, rules), step.error)
  const minutes = actualEnd ? overrun(planned, start, actualEnd) : null
  const late = minutes !== null && isLate(minutes, rules.threshold)
  const distance = args.endOdometer === null ? null : args.endOdometer - (trip.startOdometer ?? 0)
  return (
    <Form title={t('Close {0}', trip.name)} description={t('Started at {0} with {1} km', start.slice(11, 16), fmtInt(trip.startOdometer ?? 0))} action={t('Close trip')} variant="accent" busy={step.isPending || !settings} onClose={onClose} onSubmit={() => { errors.setTried(true); if (errors.valid) step.mutate(args) }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TimeField label={t('Actual end')} value={end} onChange={setEnd} full={actualEnd || undefined} after={start} error={errors.at('actualEnd')} onNow={() => setEnd(clock().slice(11, 16))} />
        <Odometer label={t('End odometer (km)')} value={km} onChange={setKm} error={errors.at('endOdometer')} hint={distance !== null && distance >= 0 ? t('{0} km driven, {1} km planned', fmtInt(distance), fmtInt(Math.round(trip.plannedDistanceKm))) : t('Start reading: {0}', fmtInt(trip.startOdometer ?? 0))} />
      </div>
      {minutes !== null && (
        <p role="status" className={cn('mt-4 text-sm', late ? 'font-medium text-warning' : 'text-muted')}>
          {t('Planned {0}, actual {1}.', durationText(overrun({ planned_start: start, planned_end: start }, trip.plannedStart, trip.plannedEnd)), durationText(overrun({ planned_start: start, planned_end: start }, start, actualEnd)))}{' '}
          {minutes > 0 ? t('{0} longer than planned.', durationText(minutes)) : minutes < 0 ? t('{0} shorter than planned.', durationText(minutes)) : t('Exactly as planned.')}
        </p>
      )}
      {late && (
        <div className="mt-4 grid gap-4">
          <Field label={t('Delay reason')} required error={errors.at('delayReason')}>{(p) => <Select {...p} value={reason} onChange={(e) => setReason(e.target.value)}><option value="">{t('Choose a reason')}</option>{rules.reasons.map((r) => <option key={r} value={r}>{t(r)}</option>)}</Select>}</Field>
          <Field label={t('Delay note')} required={reason === 'Other'} error={errors.at('delayNote')}>{(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        </div>
      )}
      {errors.at('stops') && <p role="alert" className="mt-4 text-sm text-danger">{errors.at('stops')}</p>}
      <Failure error={step.error} fields={['actualEnd', 'endOdometer', 'delayReason', 'delayNote', 'stops']} />
    </Form>
  )
}

export function CancelForm({ trip, onClose }: { trip: TripModel; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const step = useTripStep(trip.name, api.trips.cancel, () => {
    toast.success(t('{0} was cancelled', trip.name))
    onClose()
  })
  const errors = useErrors(reason.trim() ? {} : { reason: 'Enter a reason.' }, step.error)
  return (
    <Form title={t('Cancel {0}', trip.name)} description={t('Its orders go back to Pending and can go on another plan. This cannot be undone.')} action={t('Cancel trip')} variant="danger" busy={step.isPending} onClose={onClose} onSubmit={() => { errors.setTried(true); if (errors.valid) step.mutate(reason) }}>
      <Field label={t('Reason')} required error={errors.at('reason')}>{(p) => <Textarea {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      <Failure error={step.error} fields={['reason']} />
    </Form>
  )
}
