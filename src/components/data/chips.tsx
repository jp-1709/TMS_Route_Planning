import { AlertTriangle, Box, Ban, Check, CircleDashed, CalendarCheck, Leaf, Package, PackageMinus, Snowflake, Thermometer, Truck, X, type LucideIcon } from 'lucide-react'
import { memo } from 'react'
import { t } from '@/i18n'
import type { OrderStatus } from '@/domain/status'
import { cn } from '@/lib/cn'
import type { CargoType } from '@/services/types'
import { Popover } from '../ui/overlay'

const CARGO: Record<CargoType, { icon: LucideIcon; className: string }> = {
  Frozen: { icon: Snowflake, className: 'bg-(--cargo-frozen-bg) text-(--cargo-frozen)' },
  Chiller: { icon: Thermometer, className: 'bg-(--cargo-chiller-bg) text-(--cargo-chiller)' },
  Ambient: { icon: Leaf, className: 'bg-(--cargo-ambient-bg) text-(--cargo-ambient)' },
  Dry: { icon: Package, className: 'bg-(--cargo-dry-bg) text-(--cargo-dry)' },
  Packaging: { icon: Box, className: 'bg-(--cargo-packaging-bg) text-(--cargo-packaging)' },
}

export const CargoChip = memo(function CargoChip({ type }: { type: CargoType }) {
  const { icon: Icon, className } = CARGO[type]
  return (
    <span className={cn('inline-flex h-5.5 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs font-medium', className)}>
      <Icon aria-hidden className="size-3.5" />
      {t(type)}
    </span>
  )
})

/** Shows the first chips and folds the rest behind "+N". Used for cargo, permits and any other label list. */
export function ChipList<T extends string>({ values, max, render, label, tabIndex }: {
  values: readonly T[]
  max: number
  render: (v: T) => React.ReactNode
  label: string
  tabIndex?: number
}) {
  const rest = values.length - max
  return (
    <span className="flex min-w-0 items-center gap-1">
      {values.slice(0, max).map((v) => <span key={v} className="contents">{render(v)}</span>)}
      {rest > 0 && (
        <Popover
          label={label}
          className="w-auto max-w-72"
          trigger={
            <button type="button" tabIndex={tabIndex} onClick={(e) => e.stopPropagation()} aria-label={t('+{0}, show all {1}', rest, label)} className="h-5.5 shrink-0 rounded-sm border border-line-strong px-1.5 text-xs font-medium text-muted hover:text-text">
              +{rest}
            </button>
          }
        >
          <p className="mb-2 text-xs text-muted">{label}</p>
          <div className="flex flex-wrap gap-1">{values.map((v) => <span key={v} className="contents">{render(v)}</span>)}</div>
        </Popover>
      )}
    </span>
  )
}
export const CargoChips = ({ types, max = 2, tabIndex }: { types: readonly CargoType[]; max?: number; tabIndex?: number }) => (
  <ChipList values={types} max={max} tabIndex={tabIndex} label={t('Cargo types')} render={(c) => <CargoChip type={c} />} />
)
export const Tag = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn('inline-flex h-5.5 items-center gap-1 rounded-sm border border-line-strong px-1.5 text-xs font-medium text-muted', className)}>{children}</span>
)

type Tone = 'neutral' | 'info' | 'active' | 'good' | 'warn' | 'bad'
const TONE: Record<Tone, string> = {
  neutral: 'text-muted',
  info: 'text-primary-text',
  active: 'text-text',
  good: 'text-success',
  warn: 'text-warning',
  bad: 'text-danger',
}
const ORDER_STATUS: Record<OrderStatus, [Tone, LucideIcon]> = {
  Pending: ['neutral', CircleDashed],
  Scheduled: ['info', CalendarCheck],
  'In Transit': ['active', Truck],
  Completed: ['good', Check],
  'Partially Delivered': ['warn', PackageMinus],
  Failed: ['bad', X],
  Cancelled: ['neutral', Ban],
}
export const StatusBadge = memo(function StatusBadge({ status }: { status: OrderStatus }) {
  const [tone, Icon] = ORDER_STATUS[status]
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap', TONE[tone])}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {t(status)}
    </span>
  )
})

export const Warn = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-1 text-warning">
    <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
    {children}
  </span>
)
