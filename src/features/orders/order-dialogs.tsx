import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from '@/lib/toast'
import { Tag } from '@/components/data/chips'
import { useSession } from '@/components/shell/app-shell'
import { Button } from '@/components/ui/button'
import { Field, Input, Textarea } from '@/components/ui/form'
import { Dialog } from '@/components/ui/overlay'
import { t, tn } from '@/i18n'
import { fmtDate, fmtInt } from '@/lib/format'
import { addDays } from '@/lib/time'
import { api } from '@/services/api'
import { ApiError, ConflictError, errorMessage } from '@/services/errors'
import type { OrderRow } from '@/services/models'
import { ErrorState, Skeleton } from '@/components/data/states'
import { cancelTitle, draftPlansQuery, orderNoun, orderQuery, refreshOrders, type OrderChange } from './queries'

interface Props {
  orders: OrderRow[]
  onClose: () => void
  onChange: (c: OrderChange) => void
}

const REASONS = ['Outlet cancelled the order', 'Duplicate order', 'Stock not available', 'Entered by mistake']

export function CancelDialog({ orders, onClose, onChange }: Props) {
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const missing = touched && !reason.trim()
  const submit = () => {
    setTouched(true)
    if (reason.trim()) onChange({ kind: 'cancel', orders, reason: reason.trim() })
  }
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={cancelTitle(orders)}
      description={t('Cancelled orders stay in the list for reference. This cannot be undone.')}
      footer={<><Button onClick={onClose}>{t('Keep')}</Button><Button variant="danger" onClick={submit}>{cancelTitle(orders)}</Button></>}
    >
      <Field label={t('Reason')} required error={missing ? t('Enter a reason.') : undefined}>
        {(p) => <Textarea {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {REASONS.map((r) => <Button key={r} size="sm" onClick={() => setReason(t(r))}>{t(r)}</Button>)}
      </div>
    </Dialog>
  )
}

export function MoveDialog({ orders, onClose, onChange }: Props) {
  const today = useSession().data?.today ?? ''
  const plans = useQuery(draftPlansQuery)
  const [date, setDate] = useState(() => (today ? addDays(today, 1) : ''))
  const onPlan = orders.filter((o) => o.planId).length
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={orders.length === 1 ? t('Move order {0}', orders[0]!.id) : t('Move {0} orders', orders.length)}
      description={onPlan ? tn('{0} of them is on a draft plan and will be taken off it.', '{0} of them are on a draft plan and will be taken off it.', onPlan) : undefined}
    >
      <form
        className="flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          onChange({ kind: 'date', orders, date })
        }}
      >
        <Field label={t('New shipment date')} hint={date && fmtDate(date)} className="flex-1">
          {(p) => <Input {...p} type="date" required autoFocus min={today} value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Button type="submit" variant="primary" className="mt-5" disabled={!date}>{t('Change date')}</Button>
      </form>
      <h3 className="mt-6 mb-1 font-semibold">{t('Or add to a draft plan')}</h3>
      <p className="mb-2 text-xs text-muted">{t('The shipment date follows the plan. The order waits as an unassigned job until it is put on a trip.')}</p>
      {plans.isPending && <Skeleton className="h-14" />}
      {plans.error && <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />}
      {plans.data?.length === 0 && <p className="text-muted">{t('There is no draft plan.')}</p>}
      <ul className="grid gap-2">
        {plans.data?.map((p) => {
          const here = orders.every((o) => o.planId === p.id)
          return (
            <li key={p.id} className="flex items-center gap-3 rounded-md border bg-raised p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono font-medium">{p.name}</p>
                <p className="text-xs text-muted">{fmtDate(p.movementDate)}, {tn('{0} job', '{0} jobs', p.jobs)}</p>
              </div>
              {here ? <Tag>{t('Already here')}</Tag> : <Button size="sm" onClick={() => onChange({ kind: 'plan', orders, plan: p })}>{t('Add {0}', orderNoun(orders.length))}</Button>}
            </li>
          )
        })}
      </ul>
    </Dialog>
  )
}

export function SplitDialog({ order, onClose, onConflict, onDone }: { order: OrderRow; onClose: () => void; onConflict: (e: ConflictError) => void; onDone: (id: string) => void }) {
  const client = useQueryClient()
  const { data, error, refetch } = useQuery(orderQuery(order.id))
  const [reference, setReference] = useState(`${order.reference}-2`)
  const [moved, setMoved] = useState<Record<number, number>>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const units = Object.values(moved).reduce((a, b) => a + b, 0)
  const total = data?.qty ?? 0
  const valid = units > 0 && units < total && reference.trim() !== ''

  async function submit() {
    if (!data) return
    setBusy(true)
    setProblem(null)
    try {
      const id = await api.orders.split(data, reference.trim(), data.items.map((_, i) => moved[i] ?? 0))
      toast.success(t('{0} units moved to new order {1}', fmtInt(units), id))
      void refreshOrders(client)
      onDone(id)
    } catch (e) {
      if (e instanceof ConflictError) onConflict(e)
      else setProblem(e instanceof ApiError ? e : new ApiError('server', errorMessage(e)))
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={onClose}
      className="max-w-xl"
      title={t('Split order {0}', order.id)}
      description={t('Choose how many units go to the new order. It keeps the same outlet and date.')}
      footer={
        <>
          <p className="me-auto self-center text-sm text-muted" aria-live="polite">{t('{0} stay, {1} move', fmtInt(total - units), fmtInt(units))}</p>
          <Button onClick={onClose}>{t('Close')}</Button>
          <Button variant="primary" disabled={!valid || busy} onClick={() => void submit()}>{busy ? t('Splitting') : t('Split order')}</Button>
        </>
      }
    >
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
        <>
          <Field label={t('Reference No. of the new order')} required error={problem?.fields.reference_number}>
            {(p) => <Input {...p} className="font-mono" value={reference} onChange={(e) => setReference(e.target.value)} />}
          </Field>
          {problem && !problem.fields.reference_number && <p role="alert" className="mt-2 text-danger">{problem.message}</p>}
          <ul className="mt-4 divide-y">
            {!data && <Skeleton className="h-28" />}
            {data?.items.map((l, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-sm">{l.itemCode}</span>
                  <p className="truncate text-xs text-muted">{l.description}</p>
                </div>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={l.qty}
                  className="w-20 text-end"
                  aria-label={t('Units of {0} to move', l.itemCode)}
                  value={moved[i] ?? 0}
                  onChange={(e) => setMoved({ ...moved, [i]: Math.max(0, Math.min(l.qty, Math.floor(Number(e.target.value) || 0))) })}
                />
                <span className="w-16 text-sm text-muted">{t('of {0}', fmtInt(l.qty))}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  )
}

export function ConflictDialog({ error, before, onClose, onReload }: { error: ConflictError; before: OrderRow | undefined; onClose: () => void; onReload: () => void }) {
  const now = error.current ?? {}
  const changes = before
    ? ([
        ['Status', before.status, now.status],
        ['Shipment date', fmtDate(before.shipmentDate), typeof now.shipment_date === 'string' ? fmtDate(now.shipment_date) : undefined],
        ['Qty', before.qty, now.total_qty],
      ] as const).filter(([, a, b]) => b !== undefined && a !== b)
    : []
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t('This order changed while you were working')}
      description={t('Your change was not saved, so nothing was overwritten.')}
      footer={<><Button onClick={onClose}>{t('Close')}</Button><Button variant="primary" onClick={onReload}>{t('Load the latest version')}</Button></>}
    >
      <ul className="grid gap-2">
        {changes.map(([label, a, b]) => (
          <li key={label}><span className="text-muted">{t(label)}:</span> <s className="text-muted">{String(a)}</s> <strong>{String(b)}</strong></li>
        ))}
        {typeof now.remarks === 'string' && now.remarks && <li><span className="text-muted">{t('Remarks now:')}</span> <strong>{now.remarks}</strong></li>}
      </ul>
    </Dialog>
  )
}
