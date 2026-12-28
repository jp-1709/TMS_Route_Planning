import type { ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { PackPeriod } from '@/domain/report'
import { t } from '@/i18n'
import { fmtInt, fmtPct } from '@/lib/format'
import { periodText } from './pack-text'

interface Series {
  key: 'jobs' | 'delivered' | 'stops' | 'volume' | 'weight'
  name: string
  color: string
}
interface Props {
  periods: PackPeriod[]
}
const HEIGHT = 240
const TICK = { fill: 'var(--muted)', fontSize: 12 }
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const MARGIN = { top: 8, right: 8, bottom: 0, left: 0 }

const Legend = ({ series, line }: { series: Series[]; line?: boolean }) => (
  <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
    {series.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span aria-hidden className={line ? 'h-0.5 w-4' : 'size-2.5 rounded-xs'} style={{ background: s.color }} />{s.name}</li>)}
  </ul>
)
function Tip({ active, label, payload, series, show }: { active?: boolean; label?: unknown; payload?: readonly { payload?: unknown }[]; series: Series[]; show: (n: number) => string }) {
  const at = payload?.[0]?.payload as PackPeriod | undefined
  if (!active || !at) return null
  return (
    <div className="rounded-md border border-line-strong bg-raised px-3 py-2 text-sm shadow-lg">
      <p className="text-muted">{periodText(String(label))}</p>
      {series.map((s) => <p key={s.key} className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-3" style={{ background: s.color }} /><b className="font-semibold">{show(at[s.key])}</b> <span className="text-muted">{s.name}</span></p>)}
    </div>
  )
}
const Frame = ({ children, label }: { children: ReactNode; label: string }) => <div className="chart" role="group" aria-label={label}><ResponsiveContainer width="100%" height={HEIGHT}>{children}</ResponsiveContainer></div>

const axes = (tick: (n: number) => string, domain?: [number, number | ((max: number) => number)], ticks?: number[]) => [
  <CartesianGrid key="grid" vertical={false} stroke="var(--border)" />,
  <XAxis key="x" dataKey="key" tickFormatter={(k: string) => periodText(k, true)} tick={TICK} tickLine={false} axisLine={{ stroke: 'var(--border-strong)' }} minTickGap={24} />,
  <YAxis key="y" tickFormatter={tick} tick={TICK} tickLine={false} axisLine={false} width={44} domain={domain} ticks={ticks} allowDecimals={false} />,
]

function Columns({ periods, series, label }: Props & { series: Series[]; label: string }) {
  return (
    <>
      {series.length > 1 && <Legend series={series} />}
      <Frame label={label}>
        <BarChart data={periods} margin={MARGIN} barGap={2} barCategoryGap="22%">
          {axes(fmtInt)}
          <Tooltip cursor={{ fill: 'var(--hover)' }} content={(p) => <Tip {...p} series={series} show={fmtInt} />} />
          {series.map((s) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={!reduced()} animationDuration={200} />)}
        </BarChart>
      </Frame>
    </>
  )
}

export const DeliveriesChart = ({ periods }: Props) => (
  <Columns periods={periods} label={t('Planned and completed deliveries')} series={[{ key: 'jobs', name: t('Planned'), color: 'var(--series-1)' }, { key: 'delivered', name: t('Completed'), color: 'var(--series-2)' }]} />
)
export const StopsChart = ({ periods }: Props) => <Columns periods={periods} label={t('Planned stops')} series={[{ key: 'stops', name: t('Stops'), color: 'var(--series-1)' }]} />

export function UtilizationChart({ periods }: Props) {
  const series: Series[] = [{ key: 'volume', name: t('Volume'), color: 'var(--series-1)' }, { key: 'weight', name: t('Weight'), color: 'var(--series-2)' }]
  const top = Math.max(1, ...periods.flatMap((p) => [p.volume, p.weight]))
  const ticks = Array.from({ length: Math.ceil(top / 0.25 - 1e-9) + 1 }, (_, i) => i * 0.25)
  // One lone period has no line, so its points are drawn.
  const dot = periods.length === 1
  return (
    <>
      <Legend series={series} line />
      <Frame label={t('Average volume and weight utilization')}>
        <LineChart data={periods} margin={MARGIN}>
          {axes(fmtPct, [0, ticks.at(-1)!], ticks)}
          <ReferenceLine y={1} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="6 4" label={{ value: t('Full, 100%'), position: 'insideTopRight', ...TICK }} />
          <Tooltip cursor={{ stroke: 'var(--border-strong)' }} content={(p) => <Tip {...p} series={series} show={fmtPct} />} />
          {series.map((s) => <Line key={s.key} type="linear" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" dot={dot ? { r: 4, fill: s.color } : false} activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={!reduced()} animationDuration={200} />)}
        </LineChart>
      </Frame>
    </>
  )
}
