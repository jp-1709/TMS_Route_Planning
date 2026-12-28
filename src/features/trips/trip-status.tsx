import { Ban, CircleCheck, CircleDashed, ClipboardCheck, Clock, PackageCheck, Truck, type LucideIcon } from 'lucide-react'
import type { TripStatus } from '@/domain/status'
import { durationText } from '@/domain/trip'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'

const LOOK: Record<TripStatus, [LucideIcon, string]> = {
  Draft: [CircleDashed, 'text-muted'], Planned: [ClipboardCheck, 'text-primary-text'], Loading: [PackageCheck, 'text-warning'], Dispatched: [Truck, 'text-text'], Completed: [CircleCheck, 'text-success'], Cancelled: [Ban, 'text-muted'],
}
export function TripBadge({ status }: { status: TripStatus }) {
  const [Icon, tone] = LOOK[status]
  return <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-sm font-medium', tone)}><Icon aria-hidden className="size-4" />{t(status)}</span>
}
export const Late = ({ minutes }: { minutes: number }) => <span className="inline-flex items-center gap-1 text-sm font-medium text-warning"><Clock aria-hidden className="size-3.5" />{t('{0} late', durationText(minutes))}</span>
