import { ChevronsLeft, ChevronsRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { Button } from '../ui/button'

/** A panel over the map. Closed, only its title is left as a button. */
export function FloatingPanel({ title, side, closed, onToggle, className, children }: { title: string; side?: 'left' | 'right'; closed?: boolean; onToggle?: () => void; className?: string; children: ReactNode }) {
  const Icon = (side === 'left') === !closed ? ChevronsLeft : ChevronsRight
  if (closed) return <Button className="map-panel pointer-events-auto shrink-0 self-start" aria-expanded={false} onClick={onToggle}>{title} <Icon className="rtl:rotate-180" /></Button>
  return (
    <section aria-label={title} className={cn('pointer-events-auto flex min-h-0 min-w-0 flex-col overflow-hidden map-panel', className)}>
      <header className="flex h-10 shrink-0 items-center justify-between border-b ps-3 pe-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        {onToggle && <Button variant="ghost" size="icon" className="size-8" aria-expanded aria-label={t('Collapse {0}', title)} onClick={onToggle}><Icon className="rtl:rotate-180" /></Button>}
      </header>
      {children}
    </section>
  )
}
