import { AlertOctagon } from 'lucide-react'
import { memo } from 'react'
import { utilizationBand, type UtilizationBand } from '@/domain/utilization'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtPct } from '@/lib/format'

const NOTE: Record<Exclude<UtilizationBand, 'over'>, string> = { under: 'Under-used', good: '', near: 'Near limit' }
const FILL: Record<UtilizationBand, string> = { under: 'bg-(--util-under)', good: 'bg-(--util-good)', near: 'bg-(--util-near)', over: 'bg-(--util-over)' }

/**
 * The single way capacity is drawn, for volume and weight alike.
 * `format` renders the amount above capacity in its own unit, e.g. `1.250 m³`.
 */
export const UtilizationBar = memo(function UtilizationBar({ label, load, capacity, format, className }: {
  label: string
  load: number
  capacity: number
  format: (n: number) => string
  className?: string
}) {
  const ratio = capacity > 0 ? load / capacity : 0
  const band = utilizationBand(ratio)
  const over = band === 'over'
  // Above 100% the bar is rescaled to the load, so the overflow part stays visible and in proportion.
  const solid = over ? 100 / ratio : Math.max(0, ratio * 100)
  const note = over ? t('Over capacity by {0}', format(load - capacity)) : t(NOTE[band])
  return (
    <div className={cn('min-w-0', className)}>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted">{label}</span>
        <span className="font-semibold text-text">{fmtPct(ratio)}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(ratio * 1000) / 10)}
        aria-valuetext={[fmtPct(ratio), note].filter(Boolean).join(', ')}
        className="flex h-2 overflow-hidden rounded-full bg-track"
      >
        <span className={cn('h-full transition-[width] duration-200 ease-out', FILL[band])} style={{ width: `${solid}%` }} />
        {over && <span className="hatch h-full flex-1 border-s-2 border-text" />}
      </div>
      <div className={cn('mt-1 flex items-center gap-1 text-xs', over ? 'font-medium text-danger' : band === 'near' ? 'text-warning' : 'text-muted')}>
        {over && <AlertOctagon aria-hidden className="size-3.5" />}
        <span>{note || t('{0} of {1}', format(load), format(capacity))}</span>
      </div>
    </div>
  )
})
