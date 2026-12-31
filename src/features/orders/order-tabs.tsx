import { useQuery } from '@tanstack/react-query'
import type { OrderTab } from '@/domain/status'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtInt } from '@/lib/format'
import { wmsReadyQuery } from './queries'

export type OrdersView = OrderTab | 'wms'
export const TABS: [OrdersView, string][] = [['wms', 'Ready from WMS'], ['pending', 'Pending'], ['scheduled', 'Scheduled'], ['completed', 'Completed'], ['all', 'All']]

export function OrderTabs({ view, counts, onChange }: { view: OrdersView; counts: Record<OrderTab, number> | undefined; onChange: (v: OrdersView) => void }) {
  const wms = useQuery(wmsReadyQuery).data?.ready.length
  return (
    <div role="tablist" aria-label={t('Order status')} className="flex gap-1 overflow-x-auto border-b px-4">
      {TABS.map(([tab, label], i) => {
        const on = view === tab
        const count = tab === 'wms' ? wms : counts?.[tab]
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls="orders-panel"
            tabIndex={on ? 0 : -1}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
              if (!step) return
              const next = (i + step + TABS.length) % TABS.length
              onChange(TABS[next]![0])
              ;(e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus()
            }}
            onClick={() => onChange(tab)}
            className={cn('-mb-px flex h-10 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-medium text-muted hover:text-text', on && 'border-primary-text text-text')}
          >
            {t(label)}
            <span className="text-xs font-normal text-muted">{count === undefined ? '…' : fmtInt(count)}</span>
          </button>
        )
      })}
    </div>
  )
}
