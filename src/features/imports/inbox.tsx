import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, CircleCheck, Copy, FileSpreadsheet, Inbox, RotateCw, Warehouse, Wrench } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/components/shell/app-shell'
import { EmptyState, ErrorState, RefreshBar, Skeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { t, tn } from '@/i18n'
import { fmtDateTime } from '@/lib/format'
import { toast } from '@/lib/toast'
import { api } from '@/services/api'
import { errorMessage } from '@/services/errors'
import type { BatchModel } from '@/services/models'
import { keys } from '@/services/queryKeys'
import type { BatchIssue } from '@/services/types'
import { FixDrawer, type Fix } from './fix-drawers'

const LOOK = {
  Accepted: { icon: CircleCheck, className: 'text-success' },
  'Needs fix': { icon: Wrench, className: 'text-warning' },
  Duplicate: { icon: Copy, className: 'text-muted' },
} as const
const ISSUE: Record<BatchIssue['code'], string> = {
  unknown_item: 'Item {0} is not in the Item Master',
  unknown_outlet: 'Outlet {0} is not in the outlet list',
  reference_exists: 'Reference {0} was already imported',
  invalid: 'Order {0} has a line without a valid quantity',
}

export function WmsInbox() {
  const client = useQueryClient()
  const { demo, live } = useSession().data ?? {}
  const [fix, setFix] = useState<Fix & { batch: string }>()
  // Polling pauses by itself while the browser tab is hidden.
  const { data, error, refetch, isFetching } = useQuery({ queryKey: keys.importFeed, queryFn: () => api.imports.feed(50), refetchInterval: 30_000, staleTime: 0 })
  const refresh = () => {
    for (const queryKey of [keys.imports, keys.orders.all, keys.attention]) void client.invalidateQueries({ queryKey })
  }
  const retry = useMutation({
    mutationFn: api.imports.retry,
    onSuccess(b) {
      if (b.status === 'Accepted') toast.success(tn('Batch accepted, {0} order created', 'Batch accepted, {0} orders created', b.orderCount))
      else toast.warning(t('The batch still needs a fix'))
    },
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: refresh,
  })
  const send = useMutation({
    mutationFn: api.imports.sendDemoBatch,
    onSuccess: (b) => toast[b.status === 'Accepted' ? 'success' : 'warning'](t('Batch {0}: {1}', b.sourceRef, t(b.status))),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: refresh,
  })
  const fixed = () => {
    if (fix) retry.mutate(fix.batch)
    setFix(undefined)
  }

  return (
    <section aria-label={t('Warehouse inbox')} className="relative min-h-0 flex-1 overflow-y-auto">
      <RefreshBar active={isFetching && !!data} />
      <div className="mx-auto max-w-5xl px-4 pb-8">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p className="me-auto text-muted">{live ? t('Uploaded Excel files are listed here. Warehouse orders arrive in Orders when Send to Distribution is pressed on the wave.') : t('Batches arrive by themselves when picking is finalized. This list refreshes every 30 seconds.')}</p>
          {demo && (
            <>
              <Button size="sm" disabled={send.isPending} onClick={() => send.mutate(false)}>{t('Demo: receive a batch')}</Button>
              <Button size="sm" disabled={send.isPending} onClick={() => send.mutate(true)}>{t('Demo: send the last one again')}</Button>
            </>
          )}
        </div>
        {error && !data ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : !data ? (
          <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
        ) : !data.length ? (
          <EmptyState icon={Inbox} title={t('No batches yet')} text={live ? t('Upload an Excel file to see it here.') : t('Finalized picking from the warehouse system will appear here.')} />
        ) : (
          <ul className="divide-y rounded-lg border bg-surface">
            {data.map((b) => <Batch key={b.name} batch={b} busy={retry.isPending && retry.variables === b.name} onRetry={() => retry.mutate(b.name)} onFix={(f) => setFix({ ...f, batch: b.name })} />)}
          </ul>
        )}
      </div>
      {fix && <FixDrawer fix={fix} onClose={() => setFix(undefined)} onItem={fixed} onOutlet={fixed} />}
    </section>
  )
}

function Batch({ batch: b, busy, onRetry, onFix }: { batch: BatchModel; busy: boolean; onRetry: () => void; onFix: (f: Fix) => void }) {
  const { icon: Icon, className } = LOOK[b.status]
  const Source = b.source === 'WMS' ? Warehouse : FileSpreadsheet
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <div className="flex min-w-52 flex-1 items-center gap-3">
          <Source aria-hidden className="size-4.5 shrink-0 text-muted" />
          <div className="min-w-0">
            <p className="truncate font-mono font-medium">{b.sourceRef}</p>
            <p className="text-xs text-muted">{b.source === 'WMS' ? t('Warehouse system') : t('Excel upload')}, {fmtDateTime(b.receivedAt)}</p>
          </div>
        </div>
        <p className="w-40 text-sm">{tn('{0} order', '{0} orders', b.orderCount)}, {tn('{0} line', '{0} lines', b.lineCount)}</p>
        <p className={`flex w-28 items-center gap-1.5 text-sm font-medium ${className}`}><Icon aria-hidden className="size-4" />{t(b.status)}</p>
      </div>
      {b.message && <p className="mt-1 ps-7.5 text-sm text-muted">{t(b.message)}</p>}
      {b.status === 'Needs fix' && (
        <div className="mt-3 rounded-md border bg-raised p-3 ms-7.5">
          <p className="mb-2 text-sm">{t('No order of this batch was created. Fix the points below and it is checked again.')}</p>
          <ul className="space-y-2">
            {(b.issues ?? []).map((i) => (
              <li key={`${i.code}${i.value}`} className="flex flex-wrap items-center gap-2 text-sm">
                <Ban aria-hidden className="size-4 shrink-0 text-danger" />
                <span className="me-auto">{t(ISSUE[i.code], i.value)} <span className="text-muted">({tn('{0} order', '{0} orders', i.orders)})</span></span>
                {i.code === 'unknown_item' && <Button size="sm" onClick={() => onFix({ kind: 'item', code: i.value })}>{t('Add item {0}', i.value)}</Button>}
                {i.code === 'unknown_outlet' && <Button size="sm" onClick={() => onFix({ kind: 'outlet', code: i.value })}>{t('Add outlet {0}', i.value)}</Button>}
              </li>
            ))}
          </ul>
          <Button size="sm" className="mt-3" disabled={busy} onClick={onRetry}><RotateCw className={busy ? 'animate-spin' : ''} /> {t('Retry')}</Button>
        </div>
      )}
    </li>
  )
}
