import { Ban, CalendarClock, Copy, Eye, Printer, Split } from 'lucide-react'
import { MenuItem, MenuSeparator } from '@/components/ui/overlay'
import { canTransition, isOrderEditable } from '@/domain/status'
import { t } from '@/i18n'
import type { OrderRow } from '@/services/models'

export type OrderDialog = 'move' | 'split' | 'print' | 'cancel' | 'duplicate'
export interface OrderActions {
  view: (o: OrderRow) => void
  start: (kind: OrderDialog, orders: OrderRow[]) => void
}

export function OrderMenuItems({ order, actions, withView }: { order: OrderRow; actions: OrderActions; withView?: boolean }) {
  const editable = isOrderEditable(order.status)
  const start = (kind: OrderDialog) => () => actions.start(kind, [order])
  return (
    <>
      {withView && <MenuItem onSelect={() => actions.view(order)}><Eye /> {t('View')}</MenuItem>}
      <MenuItem onSelect={start('duplicate')}><Copy /> {t('Duplicate')}</MenuItem>
      <MenuItem disabled={!editable} onSelect={start('move')}><CalendarClock /> {t('Move to date or plan')}</MenuItem>
      <MenuItem disabled={!editable || order.qty < 2} onSelect={start('split')}><Split /> {t('Split')}</MenuItem>
      <MenuItem onSelect={start('print')}><Printer /> {t('Delivery document')}</MenuItem>
      <MenuSeparator />
      <MenuItem danger disabled={!canTransition('order', order.status, 'Cancelled')} onSelect={start('cancel')}><Ban /> {t('Cancel order')}</MenuItem>
    </>
  )
}
