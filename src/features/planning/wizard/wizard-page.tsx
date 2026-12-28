import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Check, TriangleAlert } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { ErrorState, Skeleton } from '@/components/data/states'
import { UtilizationBar } from '@/components/data/utilization-bar'
import { Page } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtCbm, fmtDate, fmtInt, fmtKg } from '@/lib/format'
import { useStore } from '@/lib/store'
import { toast } from '@/lib/toast'
import { api } from '@/services/api'
import { ApiError, errorMessage, isAbort } from '@/services/errors'
import { keys } from '@/services/queryKeys'
import { refreshPlans } from '../queries'
import { ConfigurationStep } from './configuration-step'
import { JobsStep } from './jobs-step'
import { ReviewStep } from './review-step'
import { change, clearWizard, draftStore, openWizard, STEPS, type StepId } from './state'
import { useWizard, type Wizard } from './use-wizard'
import { VehiclesStep } from './vehicles-step'

const whole = <T,>(s: T) => s
const SAVED = { yes: 'Draft saved', saving: 'Saving draft', failed: 'Draft not saved', no: '' } as const
const FIELD_STEP: Record<string, StepId> = { plan_name: 'configuration', movement_date: 'configuration', vehicles: 'vehicles', orders: 'jobs' }

/** What still stops the planner from leaving a step. */
function problemOf(w: Wizard, step: StepId): string | null {
  if (step === 'configuration') return !w.template ? t('Choose a planning template.') : !w.name.trim() ? t('Enter a plan name.') : !w.date || (w.today && w.date < w.today) ? t('Choose today or a later date.') : null
  if (step === 'vehicles') {
    const bad = w.chosen.find((f) => f.block)
    return !w.chosen.length ? t('Choose at least one vehicle.') : bad ? `${bad.vehicle.name}: ${t(bad.block!)}` : null
  }
  if (step === 'jobs') return w.selected.size ? null : t('Choose at least one job.')
  return null
}

export function WizardPage() {
  const draft = useStore(draftStore, whole)
  useEffect(() => void openWizard(), [])
  return draft.phase === 'ready' ? <Wizard /> : <Page title={t('New plan')}><Loading /></Page>
}
const Loading = () => <div className="space-y-3 px-4"><Skeleton className="h-9 w-full max-w-lg" /><Skeleton className="h-64 w-full max-w-3xl" /></div>

function Wizard() {
  const w = useWizard()
  const draft = useStore(draftStore, whole)
  const navigate = useNavigate()
  const client = useQueryClient()
  const stop = useRef(new AbortController())
  const heading = useRef<HTMLHeadingElement>(null)
  const { step } = w.state
  const at = STEPS.findIndex((s) => s.id === step)
  const firstOpen = STEPS.findIndex((s) => problemOf(w, s.id))
  const reachable = firstOpen < 0 ? STEPS.length : firstOpen
  const problem = problemOf(w, step)
  const go = (id: StepId) => {
    change({ step: id })
    requestAnimationFrame(() => heading.current?.focus())
  }

  const generate = useMutation({
    mutationFn: async () => {
      stop.current = new AbortController()
      const id = await api.planning.create({
        name: w.name.trim(), customer: w.customer, warehouse: w.template!.warehouse, date: w.date, template: w.template!.name, rules: w.rules!,
        fleet: w.chosen.map((f) => ({ vehicle: f.vehicle.name, driver: f.driver })), jobs: [...w.selected],
      })
      // From here on the plan exists. If generating stops, it opens without trips and can be generated there.
      try {
        const board = await api.planning.board(id)
        client.setQueryData(keys.board(id), await api.planning.generate(board, stop.current.signal))
        toast.success(t('Plan generated'))
      } catch (e) {
        if (!isAbort(e)) toast.error(t('The plan was saved but not generated: {0}', errorMessage(e)))
      }
      return id
    },
    onSuccess(id) {
      clearWizard(false)
      void refreshPlans(client)
      void navigate({ to: '/planning/$planId', params: { planId: id } })
    },
    onError(e) {
      const field = e instanceof ApiError ? Object.keys(e.fields)[0] : undefined
      if (field && FIELD_STEP[field]) go(FIELD_STEP[field])
      void client.invalidateQueries({ queryKey: keys.plans })
    },
  })

  return (
    <Page
      title={t('New plan')}
      actions={
        <>
          {SAVED[draft.saved] && <span role="status" className={cn('text-sm', draft.saved === 'failed' ? 'text-warning' : 'text-muted')}>{t(SAVED[draft.saved])}</span>}
          <Button onClick={() => clearWizard(true)}>{t('Start over')}</Button>
        </>
      }
    >
      <ol className="mb-3 flex shrink-0 flex-wrap gap-x-2 gap-y-1 px-4">
        {STEPS.map((s, i) => (
          <li key={s.id}>
            <button type="button" aria-current={i === at ? 'step' : undefined} disabled={i > reachable} onClick={() => go(s.id)} className={cn('flex h-9 items-center gap-2 rounded-md px-2 text-sm disabled:opacity-55', i === at ? 'font-semibold' : 'text-muted hover:text-text')}>
              <span className={cn('grid size-6 place-items-center rounded-full border text-xs', i === at ? 'border-primary bg-primary text-on-primary' : i < reachable && 'border-success text-success')}>{i !== at && i < reachable ? <Check aria-hidden className="size-3.5" /> : i + 1}</span>
              {t(s.label)}
            </button>
          </li>
        ))}
      </ol>
      {draft.restored && <p className="mx-4 mb-3 text-sm text-muted">{t('Your unfinished plan was restored.')}</p>}
      {generate.error && <p role="alert" className="mx-4 mb-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{errorMessage(generate.error)}</p>}
      <div className="flex min-h-0 flex-1 border-t max-lg:flex-col">
        <section aria-labelledby="step-title" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
          <h2 id="step-title" ref={heading} tabIndex={-1} className="sr-only">{t(STEPS[at]!.label)}</h2>
          {w.error ? <ErrorState error={w.error} onRetry={w.retry} /> : w.loading.setup ? <Loading /> : step === 'configuration' ? <ConfigurationStep w={w} /> : step === 'vehicles' ? <VehiclesStep w={w} /> : step === 'jobs' ? <JobsStep w={w} /> : <ReviewStep w={w} onGo={go} />}
        </section>
        <Summary w={w} />
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-surface px-4 py-3">
        <Button disabled={at === 0} onClick={() => go(STEPS[at - 1]!.id)}>{t('Back')}</Button>
        {problem && !w.loading.setup && <span className="ms-auto text-sm text-warning">{problem}</span>}
        {step === 'review' ? (
          <Button variant="accent" className="ms-auto" disabled={firstOpen >= 0 || generate.isPending || w.loading.jobs} onClick={() => generate.mutate()}>{t('Generate plan')}</Button>
        ) : (
          <Button variant="primary" className={cn(!problem && 'ms-auto')} disabled={!!problem} onClick={() => go(STEPS[at + 1]!.id)}>{t('Next: {0}', t(STEPS[at + 1]!.label))}</Button>
        )}
      </footer>
      <Dialog open={generate.isPending} onOpenChange={() => stop.current.abort()} title={t('Generating the plan')} footer={<Button onClick={() => stop.current.abort()}>{t('Stop')}</Button>}>
        <p aria-live="polite">{tn('Putting {0} job on {1} vehicles.', 'Putting {0} jobs on {1} vehicles.', w.totals.jobs, w.chosen.length)}</p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-track"><div className="h-full w-1/4 animate-[indeterminate_1.1s_ease-in-out_infinite] bg-primary" /></div>
      </Dialog>
    </Page>
  )
}

function Summary({ w }: { w: Wizard }) {
  const { totals: x } = w
  const shortCbm = x.cbm - x.truckCbm
  const shortKg = x.kg - x.truckKg
  const row = (label: string, value: string) => <div className="flex justify-between gap-3"><dt className="text-muted">{label}</dt><dd className="text-end font-medium">{value}</dd></div>
  return (
    <aside aria-label={t('Plan summary')} className="w-72 shrink-0 overflow-y-auto border-s bg-bg p-4 max-lg:w-full max-lg:border-s-0 max-lg:border-t max-lg:p-3">
      <h2 className="mb-2 truncate font-mono font-semibold">{w.name || t('New plan')}</h2>
      <dl className="grid gap-1 text-sm max-lg:hidden">
        {row(t('Movement date'), w.date ? fmtDate(w.date) : '–')}
        {row(t('Customer'), w.customerName)}
        {row(t('Vehicles'), fmtInt(w.chosen.length))}
        {row(t('Jobs'), t('{0} of {1}', fmtInt(x.jobs), fmtInt(w.jobs.length)))}
        {row(t('Outlets'), fmtInt(x.outlets))}
      </dl>
      <div className="mt-4 grid gap-3 max-lg:mt-0 max-lg:grid-cols-2">
        <UtilizationBar label={t('Volume, jobs against trucks')} load={x.cbm} capacity={x.truckCbm} format={(n) => `${fmtCbm(n)} m³`} />
        <UtilizationBar label={t('Weight, jobs against trucks')} load={x.kg} capacity={x.truckKg} format={(n) => `${fmtKg(n)} kg`} />
      </div>
      {w.chosen.length > 0 && (shortCbm > 0 || shortKg > 0) && (
        <p role="status" className="mt-3 flex gap-2 text-sm text-warning"><TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />{t('The jobs need more than the chosen trucks hold. Add a vehicle or take jobs out.')}</p>
      )}
    </aside>
  )
}
