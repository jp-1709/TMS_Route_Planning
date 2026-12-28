import { createFileRoute } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { CargoChip, ChipList, StatusBadge, Tag } from '@/components/data/chips'
import { UtilizationBar } from '@/components/data/utilization-bar'
import { Page } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/form'
import { ORDER_STATUSES } from '@/domain/status'
import { t } from '@/i18n'
import { fmtCbm, fmtKg } from '@/lib/format'
import { CARGO_TYPES } from '@/services/types'

export const Route = createFileRoute('/settings/design-system')({ component: DesignSystem })

const COLOURS = [['bg', 'Background'], ['surface', 'Surface'], ['raised', 'Raised'], ['border', 'Border'], ['selected', 'Selected row'], ['primary', 'Primary'], ['accent', 'Accent'], ['success', 'Success'], ['warning', 'Warning'], ['danger', 'Danger']] as const
const SIZES = [['text-2xl', 28], ['text-xl', 20], ['text-lg', 16], ['text-base', 14], ['text-sm', 13], ['text-xs', 12]] as const
const PERMITS = ['PIZZA HUT ROUTE 2', 'PIZZA HUT ROUTE 3', 'SUR REGION', 'IBRI Region Delivery', 'NIZWA REGION']
const m3 = (n: number) => `${fmtCbm(n)} m³`
const kg = (n: number) => `${fmtKg(n)} kg`

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="rounded-lg border bg-surface p-5">
    <h2 className="mb-4 text-lg font-semibold">{t(title)}</h2>
    {children}
  </section>
)

function DesignSystem() {
  return (
    <Page title={t('Design system')}>
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-4 pb-6 xl:grid-cols-2">
        <Block title="Capacity bar">
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            <UtilizationBar label={t('Volume')} load={11.2} capacity={25.725} format={m3} />
            <UtilizationBar label={t('Volume')} load={20.1} capacity={25.725} format={m3} />
            <UtilizationBar label={t('Weight')} load={11_340} capacity={12_000} format={kg} />
            <UtilizationBar label={t('Weight')} load={14_250} capacity={12_000} format={kg} />
          </div>
        </Block>
        <Block title="Cargo and status">
          <div className="flex flex-wrap gap-2">{CARGO_TYPES.map((c) => <CargoChip key={c} type={c} />)}</div>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">{ORDER_STATUSES.map((s) => <StatusBadge key={s} status={s} />)}</div>
          <p className="mt-5 mb-1.5 text-xs text-muted">{t('Route permits fold into one line')}</p>
          <ChipList label={t('Route permits')} values={PERMITS} max={2} render={(p) => <Tag>{p}</Tag>} />
        </Block>
        <Block title="Controls">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">{t('Primary action')}</Button>
            <Button variant="accent">{t('Confirm')}</Button>
            <Button><Plus /> {t('Secondary')}</Button>
            <Button variant="ghost">{t('Quiet')}</Button>
            <Button variant="danger">{t('Destructive')}</Button>
            <Button disabled>{t('Disabled')}</Button>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={t('Plan name')} hint={t('Suggested from customer and date')}>{(p) => <Input {...p} defaultValue="ILSKFC23122026" className="font-mono" />}</Field>
            <Field label={t('End odometer')} required error={t('Must not be lower than the start reading.')}>{(p) => <Input {...p} defaultValue="41180" />}</Field>
          </div>
        </Block>
        <Block title="Type">
          {SIZES.map(([cls, px]) => <p key={px} className="flex items-baseline gap-4"><span className="w-8 text-xs text-muted">{px}</span><span className={cls}>{t('Trip')} <span className="font-mono">T001303</span>, 40 {t('jobs')}, 41.940 m³</span></p>)}
        </Block>
        <Block title="Colour">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {COLOURS.map(([v, name]) => <li key={v}><span className="block h-12 rounded-md border border-line-strong" style={{ background: `var(--${v})` }} /><span className="mt-1 block text-xs">{t(name)}</span></li>)}
          </ul>
        </Block>
      </div>
    </Page>
  )
}
