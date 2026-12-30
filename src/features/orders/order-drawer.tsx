import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { CargoChip, CargoChips, StatusBadge, Tag, Warn } from '@/components/data/chips'
import { ErrorState, Skeleton } from '@/components/data/states'
import { UtilizationBar } from '@/components/data/utilization-bar'
import { Button } from '@/components/ui/button'
import { Menu, Sheet } from '@/components/ui/overlay'
import { isOrderEditable } from '@/domain/status'
import { t, tn } from '@/i18n'
import { fmtCbm, fmtDate, fmtDateTime, fmtInt, fmtKg } from '@/lib/format'
import type { OrderDetail } from '@/services/models'
import type { UnassignedCode } from '@/services/types'
import { OrderMenuItems, type OrderActions } from './order-menu'
import { orderQuery } from './queries'

const REASON: Record<UnassignedCode, string> = {
  capacity: 'No room on the truck',
  permit: 'No route permit',
  time_window: 'Outside the delivery window',
  temperature: 'Temperature not supported',
  no_coordinates: 'No map coordinates',
  not_routed: 'Not routed yet',
}

export default function OrderDrawer({ id, onClose, actions }: { id: string; onClose: () => void; actions: OrderActions }) {
  const { data: o, error, refetch } = useQuery(orderQuery(id))
  return (
    <Sheet
      open
      modal={false}
      onOpenChange={onClose}
      className="max-w-2xl"
      title={<span className="font-mono">{id}</span>}
      description={o ? <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><StatusBadge status={o.status} /> <span>{o.outletName}</span></span> : t('Loading order')}
      footer={
        o && (
          <>
            <Menu trigger={<Button>{t('More')} <ChevronDown className="text-muted" /></Button>}>
              <OrderMenuItems order={o} actions={actions} />
            </Menu>
            {isOrderEditable(o.status) && <Button variant="primary" onClick={() => actions.start('move', [o])}>{t('Move to date or plan')}</Button>}
          </>
        )
      }
    >
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : o ? <Body o={o} /> : <Loading />}
    </Sheet>
  )
}

const Loading = () => (
  <div className="grid gap-4 p-5">
    <div className="grid grid-cols-3 gap-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9" />)}</div>
    <Skeleton className="h-40" />
    <Skeleton className="h-24" />
  </div>
)

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t px-5 py-4 first:border-t-0">
    <h3 className="mb-3 text-base font-semibold">{title}</h3>
    {children}
  </section>
)
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs text-muted">{label}</dt>
    <dd className="mt-0.5 break-words">{children || '–'}</dd>
  </div>
)

function Body({ o }: { o: OrderDetail }) {
  const incomplete = o.items.filter((l) => l.cbm === null || l.weightKg === null)
  const delivered = o.items.some((l) => l.deliveredQty !== null)
  return (
    <>
      {incomplete.length > 0 && (
        <p className="flex items-start gap-2 border-b bg-raised px-5 py-3 text-sm">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          {tn('{0} line has no size or weight in the Item Master, so the totals are too low.', '{0} lines have no size or weight in the Item Master, so the totals are too low.', incomplete.length)}
        </p>
      )}
      <Section title={t('Details')}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <Fact label={t('Reference No.')}><span className="font-mono">{o.reference}</span></Fact>
          <Fact label={t('Shipment date')}>{fmtDate(o.shipmentDate)}</Fact>
          <Fact label={t('Category')}>{[t(o.category), o.serviceType && t(o.serviceType)].filter(Boolean).join(', ')}</Fact>
          <Fact label={t('Outlet')}>{o.outletName} <span className="font-mono text-muted">{o.outletCode}</span></Fact>
          <Fact label={t('Region')}>{o.region}</Fact>
          <Fact label={t('Source to destination')}><span className="font-mono">{o.source}</span> {t('to')} <span className="font-mono">{o.destination}</span></Fact>
          <Fact label={t('Volume')}>{fmtCbm(o.cbm)} m³</Fact>
          <Fact label={t('Weight')}>{fmtKg(o.weightKg)} kg</Fact>
          <Fact label={t('Cargo')}><CargoChips types={o.cargoTypes} max={5} /></Fact>
          {o.remarks && <Fact label={t('Remarks')}>{o.remarks}</Fact>}
          {o.warehouseStatus && <Fact label={t('Warehouse')}>{t(o.warehouseStatus)} <span className="font-mono text-muted">{o.warehouseOrder}</span></Fact>}
          {o.splitFrom && <Fact label={t('Split from')}><span className="font-mono">{o.splitFrom}</span></Fact>}
          {o.cancelReason && <Fact label={t('Cancel reason')}>{o.cancelReason}</Fact>}
        </dl>
      </Section>
      <Section title={t('Plan and trip')}>
        <PlanTrip o={o} />
      </Section>
      <Section title={tn('{0} item line', '{0} item lines', o.items.length)}>
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="w-full min-w-136 text-sm">
            <thead>
              <tr className="border-b text-start text-xs text-muted [&>th]:py-1.5 [&>th]:pe-3 [&>th]:font-medium">
                <th className="text-start">{t('Item')}</th>
                <th className="text-start">{t('Cargo')}</th>
                <th className="text-end">{t('Qty')}</th>
                {delivered && <th className="text-end">{t('Delivered')}</th>}
                <th className="text-end">{t('CBM')}</th>
                <th className="pe-0! text-end">{t('Weight, kg')}</th>
              </tr>
            </thead>
            <tbody>
              {o.items.map((l, i) => (
                <tr key={i} className="border-b last:border-b-0 [&>td]:py-2 [&>td]:pe-3">
                  <td><span className="font-mono">{l.itemCode}</span><span className="block text-xs text-muted">{l.description}</span></td>
                  <td><CargoChip type={l.cargoType} /></td>
                  <td className="text-end">{fmtInt(l.qty)}</td>
                  {delivered && <td className={l.deliveredQty !== l.qty ? 'text-end font-medium text-warning' : 'text-end'}>{fmtInt(l.deliveredQty ?? 0)}</td>}
                  <td className="text-end">{l.cbm === null ? <Warn>{t('No size')}</Warn> : fmtCbm(l.cbm)}</td>
                  <td className="pe-0! text-end">{l.weightKg === null ? <Warn>{t('No weight')}</Warn> : fmtKg(l.weightKg)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line-strong font-semibold [&>td]:pt-2 [&>td]:pe-3">
                <td colSpan={2}>{t('Total')}</td>
                <td className="text-end">{fmtInt(o.qty)}</td>
                {delivered && <td className="text-end">{fmtInt(o.items.reduce((n, l) => n + (l.deliveredQty ?? 0), 0))}</td>}
                <td className="text-end">{fmtCbm(o.cbm)}</td>
                <td className="pe-0! text-end">{fmtKg(o.weightKg)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Section>
      <Section title={t('Activity')}>
        <ol className="grid gap-3">
          {o.activity.map((a, i) => (
            <li key={i} className="relative border-s-2 border-line-strong ps-3">
              <p>{t(a.text, ...(a.params ?? []))}</p>
              <p className="text-xs text-muted">{fmtDateTime(a.at)}, {a.by}</p>
            </li>
          ))}
        </ol>
      </Section>
    </>
  )
}

function PlanTrip({ o }: { o: OrderDetail }) {
  if (!o.plan) return <p className="text-muted">{t('Not on a plan yet.')}</p>
  return (
    <div className="grid gap-3">
      <p className="flex flex-wrap items-center gap-2"><Link to="/planning/$planId" params={{ planId: o.plan.id }} className="font-mono font-medium underline underline-offset-2">{o.plan.name}</Link> <Tag>{t(o.plan.status)}</Tag></p>
      {o.trip ? (
        <>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Fact label={t('Trip')}><Link to="/trips/$tripId" params={{ tripId: o.trip.id }} className="font-mono underline underline-offset-2">{o.trip.id}</Link> <Tag>{t(o.trip.status)}</Tag></Fact>
          <Fact label={t('Vehicle and driver')}><span className="font-mono">{o.trip.vehicle}</span>, {o.trip.driver}</Fact>
          <Fact label={t('Stop')}>{t('{0} of {1}', o.trip.stopNumber, o.trip.stopCount)}</Fact>
        </dl>
        <div className="grid gap-4 sm:grid-cols-2">
          <UtilizationBar label={t('Truck volume')} load={o.trip.cbm} capacity={o.trip.capacityCbm} format={(n) => `${fmtCbm(n)} m³`} />
          <UtilizationBar label={t('Truck weight')} load={o.trip.weightKg} capacity={o.trip.capacityKg} format={(n) => `${fmtKg(n)} kg`} />
        </div>
        </>
      ) : (
        o.unassigned && (
          <p className="flex items-start gap-2">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <span><span className="font-medium">{t('No trip: {0}', t(REASON[o.unassigned.code]))}</span><span className="block text-muted">{o.unassigned.detail}</span></span>
          </p>
        )
      )}
    </div>
  )
}
