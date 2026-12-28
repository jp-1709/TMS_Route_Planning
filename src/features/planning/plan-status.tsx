import { Ban, CircleCheck, Lock, PencilRuler, Truck, type LucideIcon } from 'lucide-react'
import type { PlanStatus } from '@/domain/status'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'

const LOOK: Record<PlanStatus, [LucideIcon, string]> = {
  Draft: [PencilRuler, 'text-warning'],
  Finalized: [Lock, 'text-primary-text'],
  Dispatched: [Truck, 'text-text'],
  Completed: [CircleCheck, 'text-success'],
  Cancelled: [Ban, 'text-muted'],
}
export function PlanBadge({ status }: { status: PlanStatus }) {
  const [Icon, tone] = LOOK[status]
  return <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-sm font-medium', tone)}><Icon aria-hidden className="size-4" />{t(status)}</span>
}
