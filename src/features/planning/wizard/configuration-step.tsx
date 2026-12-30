import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox, Field, Input, Select } from '@/components/ui/form'
import type { PlanRules } from '@/domain/planning'
import { t } from '@/i18n'
import { fmtDate, fmtPct } from '@/lib/format'
import { change } from './state'
import type { Wizard } from './use-wizard'

type NumberRule = { [K in keyof PlanRules]-?: PlanRules[K] extends number ? K : never }[keyof PlanRules]
type TimeRule = { [K in keyof PlanRules]-?: PlanRules[K] extends string ? K : never }[keyof PlanRules]
const NUMBERS: [NumberRule, string, min: number, max: number][] = [
  ['fillRatio', 'Fill limit (%)', 10, 100], ['averageSpeedKmh', 'Average speed (km/h)', 5, 120], ['maxJobsPerTrip', 'Max jobs per trip', 1, 500], ['fixedMinutesPerStop', 'Fixed minutes per stop', 0, 240], ['variableMinutesPerUnit', 'Extra minutes per unit', 0, 30],
]
const TIMES: [TimeRule, string][] = [['driverShiftStart', 'Driver shift from'], ['driverShiftEnd', 'Driver shift to'], ['addressWindowStart', 'Deliveries from'], ['addressWindowEnd', 'Deliveries until']]

export function ConfigurationStep({ w }: { w: Wizard }) {
  const { template, rules, state } = w
  const [open, setOpen] = useState(Object.keys(state.overrides).length > 0)
  const set = <K extends keyof PlanRules>(key: K, value: PlanRules[K]) => change({ overrides: { ...state.overrides, [key]: value } })
  if (!template || !rules) return <p className="p-5">{t('Add a planning template under Masters first.')}</p>
  const changed = Object.keys(state.overrides).length
  const facts = [
    [t('Order type'), t(template.orderType)], [t('Warehouse'), template.warehouse], [t('Fill limit'), fmtPct(rules.fillRatio)], [t('Speed'), `${rules.averageSpeedKmh} km/h`], [t('Max jobs per trip'), String(rules.maxJobsPerTrip)],
    [t('Driver shift'), `${rules.driverShiftStart}–${rules.driverShiftEnd}`], [t('Deliveries'), `${rules.addressWindowStart}–${rules.addressWindowEnd}`], [t('Time per stop'), t('{0} min + {1} min per unit', rules.fixedMinutesPerStop, rules.variableMinutesPerUnit)], [t('Overnight'), rules.overnight ? t('Allowed') : t('No')],
  ]
  return (
    <div className="max-w-3xl overflow-y-auto p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Planning template')} required>
          {/* Another template can mean another customer, so its vehicles and jobs are chosen again. */}
          {(p) => <Select {...p} autoFocus value={template.name} onChange={(e) => change({ template: e.target.value, overrides: {}, fleet: {}, jobs: null })}>{w.templates.map((x) => <option key={x.name}>{x.name}</option>)}</Select>}
        </Field>
        <Field label={t('Movement date')} required hint={w.date && fmtDate(w.date)}>
          {(p) => <Input {...p} type="date" min={w.today} value={w.date} onChange={(e) => e.target.value && change({ date: e.target.value, jobs: null })} />}
        </Field>
        <Field label={t('Plan name')} required hint={state.name !== null && state.name !== w.suggestion ? t('Suggested: {0}', w.suggestion) : t('Suggested from customer and date')} className="sm:col-span-2">
          {(p) => <Input {...p} className="font-mono" value={w.name} onChange={(e) => change({ name: e.target.value })} onBlur={() => !w.name.trim() && change({ name: null })} />}
        </Field>
      </div>
      <section aria-labelledby="rules" className="mt-6 rounded-lg border bg-bg">
        <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
          <h3 id="rules" className="me-auto font-semibold">{t('Settings from the template')}</h3>
          {changed > 0 && <Button size="sm" variant="ghost" onClick={() => change({ overrides: {} })}>{t('Reset to template')}</Button>}
          <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('Close') : t('Override')}</Button>
        </header>
        {!open ? (
          <dl className="grid gap-x-6 gap-y-2 p-4 text-sm sm:grid-cols-2 md:grid-cols-3">{facts.map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>
        ) : (
          <div key={`${template.name}${changed === 0}`} className="grid gap-4 p-4 sm:grid-cols-2 md:grid-cols-3">
            {NUMBERS.map(([key, label, min, max]) => {
              const scale = key === 'fillRatio' ? 100 : 1
              return (
                <Field key={key} label={t(label)} hint={key in state.overrides ? t('Template: {0}', Math.round(template[key] * scale * 100) / 100) : t('{0} to {1}', min, max)}>
                  {(p) => <Input {...p} type="number" step="any" min={min} max={max} defaultValue={Math.round(rules[key] * scale * 100) / 100} onBlur={(e) => {
                    const n = Number(e.target.value)
                    // An impossible value is put back at once, so it can never reach the engine.
                    if (e.target.value === '' || !(n >= min && n <= max)) e.target.value = String(Math.round(rules[key] * scale * 100) / 100)
                    else if (n / scale !== rules[key]) set(key, n / scale)
                  }} />}
                </Field>
              )
            })}
            {TIMES.map(([key, label]) => <Field key={key} label={t(label)}>{(p) => <Input {...p} type="time" value={rules[key]} onChange={(e) => e.target.value && set(key, e.target.value)} />}</Field>)}
            <label className="flex items-center gap-2 self-end pb-2"><Checkbox checked={rules.overnight} onChange={(e) => set('overnight', e.target.checked)} />{t('Overnight trips allowed')}</label>
          </div>
        )}
      </section>
    </div>
  )
}
