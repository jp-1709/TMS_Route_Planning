import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Field, Select, Textarea } from '@/components/ui/form'
import { Dialog } from '@/components/ui/overlay'
import { masterQuery } from '@/features/masters/queries'
import { t } from '@/i18n'
import { toast } from '@/lib/toast'
import { api, type TripChange } from '@/services/api'
import { errorMessage } from '@/services/errors'
import type { TripModel } from '@/services/models'
import { keys } from '@/services/queryKeys'

type Kind = TripChange['change_type']
const KINDS: Kind[] = ['Truck or Driver', 'Add Order', 'Remove Order', 'Stop Order']

/** Changes a trip that left. A manager's change applies at once, other users' changes wait for approval in ERPNext. */
export default function ChangeForm({ trip, onClose }: { trip: TripModel; onClose: () => void }) {
  const client = useQueryClient()
  const [kind, setKind] = useState<Kind>('Truck or Driver')
  const [vehicle, setVehicle] = useState('')
  const [driver, setDriver] = useState('')
  const [job, setJob] = useState('')
  const [reason, setReason] = useState('')
  const [outlets, setOutlets] = useState(() => trip.stops.filter((s) => !s.outcome).map((s) => s.outlet))
  const vehicles = useQuery(masterQuery(api.resources.vehicles))
  const drivers = useQuery(masterQuery(api.resources.drivers))
  const waiting = useQuery({ queryKey: ['change', 'orders'], queryFn: ({ signal }) => api.orders.list({ tab: 'pending', page: 1, size: 500 }, signal), enabled: kind === 'Add Order' })
  const send = useMutation({
    mutationFn: () => api.trips.change({ name: trip.name, modified: trip.modified }, {
      change_type: kind, reason: reason.trim(),
      ...(kind === 'Truck or Driver' ? { vehicle, driver } : kind === 'Stop Order' ? { outlets } : { job }),
    }),
    onSuccess({ change, approved }) {
      // The server's copy is the truth, so everything the change touches is read again.
      void client.invalidateQueries({ queryKey: keys.trip(trip.name) })
      void client.invalidateQueries({ queryKey: ['trips', 'list'] })
      void client.invalidateQueries({ queryKey: ['orders'] })
      void client.invalidateQueries({ queryKey: keys.masters })
      toast.success(approved ? t('{0} was applied', change) : t('{0} waits for approval in ERPNext', change))
      onClose()
    },
  })
  const onTrip = [...new Set(trip.stops.filter((s) => !s.outcome).flatMap((s) => s.orders.map((o) => o.id)))]
  const move = (i: number, by: number) => setOutlets((list) => {
    const next = [...list]
    ;[next[i], next[i + by]] = [next[i + by]!, next[i]!]
    return next
  })
  const ready = !!reason.trim() && (kind === 'Truck or Driver' ? !!(vehicle || driver) : kind === 'Stop Order' ? outlets.length > 1 : !!job)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (ready) send.mutate()
  }
  return (
    <Dialog open onOpenChange={onClose} title={t('Change {0}', trip.name)} description={t('The trip has left, so the change is recorded and needs approval.')}>
      <form noValidate onSubmit={submit} className="grid gap-4">
        <Field label={t('What changes')}>{(p) => <Select {...p} value={kind} onChange={(e) => { setKind(e.target.value as Kind); setJob(''); send.reset() }}>{KINDS.map((k) => <option key={k} value={k}>{t(k)}</option>)}</Select>}</Field>
        {kind === 'Truck or Driver' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('New vehicle')}>{(p) => <Select {...p} value={vehicle} onChange={(e) => setVehicle(e.target.value)}><option value="">{t('Keep {0}', trip.vehicle)}</option>{vehicles.data?.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}</Select>}</Field>
            <Field label={t('New driver')}>{(p) => <Select {...p} value={driver} onChange={(e) => setDriver(e.target.value)}><option value="">{t('Keep {0}', trip.driver.driverName)}</option>{drivers.data?.map((d) => <option key={d.name} value={d.name}>{d.driverName}</option>)}</Select>}</Field>
          </div>
        )}
        {(kind === 'Add Order' || kind === 'Remove Order') && (
          <Field label={t('Order')} required>{(p) => <Select {...p} value={job} onChange={(e) => setJob(e.target.value)}>
            <option value="">{t('Choose an order')}</option>
            {kind === 'Add Order' ? waiting.data?.rows.map((o) => <option key={o.id} value={o.id}>{o.id}</option>) : onTrip.map((o) => <option key={o} value={o}>{o}</option>)}
          </Select>}</Field>
        )}
        {kind === 'Stop Order' && (
          <ol className="grid gap-1.5">
            {outlets.map((outlet, i) => (
              <li key={outlet} className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{i + 1}. {trip.stops.find((s) => s.outlet === outlet)?.outletName ?? outlet}</span>
                <Button size="sm" aria-label={t('Move up')} disabled={!i} onClick={() => move(i, -1)}><ArrowUp aria-hidden className="size-4" /></Button>
                <Button size="sm" aria-label={t('Move down')} disabled={i === outlets.length - 1} onClick={() => move(i, 1)}><ArrowDown aria-hidden className="size-4" /></Button>
              </li>
            ))}
          </ol>
        )}
        <Field label={t('Reason')} required>{(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        {send.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{errorMessage(send.error)}</p>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>{t('Back')}</Button><Button type="submit" variant="primary" disabled={!ready || send.isPending}>{t('Send')}</Button></div>
      </form>
    </Dialog>
  )
}
