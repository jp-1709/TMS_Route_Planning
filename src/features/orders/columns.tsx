import { ChevronDown } from 'lucide-react'
import { CargoChips, StatusBadge } from '@/components/data/chips'
import type { TableColumn } from '@/components/data/data-table'
import { Button } from '@/components/ui/button'
import { Menu } from '@/components/ui/overlay'
import { t } from '@/i18n'
import { fmtCbm, fmtDate, fmtInt, fmtKg } from '@/lib/format'
import type { OrderRow } from '@/services/models'
import { OrderMenuItems, type OrderActions } from './order-menu'

const mono = (v: string) => <span className="truncate font-mono text-sm">{v}</span>
const text = (v: string) => <span className="truncate" title={v}>{v}</span>

export function orderColumns(actions: OrderActions): TableColumn<OrderRow>[] {
  return [
    { id: 'id', header: t('Order No.'), width: 104, sortable: true, pin: 'start', cell: (o) => <span className="font-mono font-medium">{o.id}</span> },
    { id: 'reference', header: t('Reference No.'), width: 122, priority: 3, sortable: true, cell: (o) => mono(o.reference) },
    { id: 'outlet', header: t('Customer / Outlet'), width: 190, narrowWidth: 134, sortable: true, grow: true, cell: (o) => text(o.outletName) },
    { id: 'brand', header: t('Brand'), width: 96, priority: 9, sortable: true, cell: (o) => text(o.brand) },
    { id: 'source', header: t('Source'), width: 84, priority: 12, sortable: true, cell: (o) => mono(o.source) },
    { id: 'destination', header: t('Destination'), width: 108, priority: 11, sortable: true, cell: (o) => mono(o.destination) },
    { id: 'shipmentDate', header: t('Shipment Date'), width: 138, priority: 2, sortable: true, cell: (o) => <span className="whitespace-nowrap">{fmtDate(o.shipmentDate)}</span> },
    { id: 'category', header: t('Category'), width: 96, priority: 13, sortable: true, cell: (o) => t(o.category) },
    { id: 'cargo', header: t('Cargo Types'), width: 232, priority: 4, cell: (o, { tabIndex }) => <CargoChips types={o.cargoTypes} tabIndex={tabIndex} /> },
    { id: 'lines', header: t('Lines'), width: 70, priority: 8, align: 'end', sortable: true, cell: (o) => fmtInt(o.lines) },
    { id: 'qty', header: t('Qty'), width: 70, priority: 7, align: 'end', sortable: true, cell: (o) => fmtInt(o.qty) },
    { id: 'cbm', header: t('CBM'), width: 80, priority: 5, align: 'end', sortable: true, cell: (o) => fmtCbm(o.cbm) },
    { id: 'weight', header: t('Weight, kg'), width: 100, priority: 6, align: 'end', sortable: true, cell: (o) => fmtKg(o.weightKg) },
    { id: 'status', header: t('Status'), width: 160, priority: 1, sortable: true, cell: (o) => <StatusBadge status={o.status} /> },
    { id: 'warehouse', header: t('Warehouse'), width: 176, priority: 10, cell: (o) => text(o.warehouseStatus && t(o.warehouseStatus)) },
    {
      id: 'actions',
      header: t('Actions'),
      width: 96,
      pin: 'end',
      cell: (o, { tabIndex }) => (
        <Menu
          trigger={
            <Button size="sm" tabIndex={tabIndex} aria-label={t('More actions for {0}', o.id)}>
              {t('More')} <ChevronDown className="text-muted" />
            </Button>
          }
        >
          <OrderMenuItems order={o} actions={actions} withView />
        </Menu>
      ),
    },
  ]
}
