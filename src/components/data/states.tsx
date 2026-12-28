import { CloudAlert, RotateCw, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { t } from '@/i18n'
import { errorMessage } from '@/services/errors'
import { Button } from '../ui/button'

export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 px-6 py-14 text-center">
      <Icon aria-hidden className="size-8 text-muted" strokeWidth={1.5} />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted">{text}</p>
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry, title }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <div role="alert" className="mx-auto flex max-w-sm flex-col items-center gap-2 px-6 py-14 text-center">
      <CloudAlert aria-hidden className="size-8 text-danger" strokeWidth={1.5} />
      <h2 className="text-lg font-semibold">{title ?? t('This could not be loaded')}</h2>
      <p className="text-muted">{errorMessage(error)}</p>
      {onRetry && (
        <Button className="mt-2" onClick={onRetry}>
          <RotateCw /> {t('Try again')}
        </Button>
      )}
    </div>
  )
}

/** Thin moving bar for background refreshes, so data already on screen stays readable. */
export const RefreshBar = ({ active }: { active: boolean }) => (
  <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-30 h-0.5 overflow-hidden">
    {active && <div className="h-full w-1/4 animate-[indeterminate_1.1s_ease-in-out_infinite] bg-primary" />}
  </div>
)
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={`skeleton ${className ?? ''}`} />
