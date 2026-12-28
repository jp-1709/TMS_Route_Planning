import { Link } from '@tanstack/react-router'
import { TriangleAlert } from 'lucide-react'
import { t, tn } from '@/i18n'
import type { AttentionItem } from '@/services/types'

/** One topic, linked to the screen where it can be fixed. */
export function AttentionLink({ item, onClick }: { item: AttentionItem; onClick?: () => void }) {
  const cls = 'flex items-start gap-2 rounded-sm px-2 py-1.5 hover:bg-selected'
  const icon = <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
  switch (item.kind) {
    case 'item_data':
      return <Link to="/masters/items" search={{ missing: 'size' }} onClick={onClick} className={cls}>{icon}{tn('{0} item has no size or weight', '{0} items have no size or weight', item.count)}</Link>
    case 'unassigned':
      return <Link to="/planning/$planId" params={{ planId: item.ref ?? '' }} onClick={onClick} className={cls}>{icon}{tn('{0} job on {1} has no trip', '{0} jobs on {1} have no trip', item.count, item.label ?? '')}</Link>
    case 'no_coordinates':
      return <Link to="/orders" search={{ outlet: item.ref ? [item.ref] : [] }} onClick={onClick} className={cls}>{icon}{tn('{0} order goes to an outlet without coordinates: {1}', '{0} orders go to an outlet without coordinates: {1}', item.count, item.label ?? '')}</Link>
    case 'vehicle_expiry':
      return <Link to="/fleet/vehicles" search={{ sort: 'auditExpiry' }} onClick={onClick} className={cls}>{icon}{tn('{0} vehicle audit has expired or ends within 30 days', '{0} vehicle audits have expired or end within 30 days', item.count)}</Link>
    case 'driver_expiry':
      return <Link to="/fleet/drivers" search={{ sort: 'licenceExpiry' }} onClick={onClick} className={cls}>{icon}{tn('{0} driver licence has expired or ends within 30 days', '{0} driver licences have expired or end within 30 days', item.count)}</Link>
    case 'driver_id':
      return <Link to="/fleet/drivers" search={{ sort: 'employeeId' }} onClick={onClick} className={cls}>{icon}{tn('{0} driver has no employee ID', '{0} drivers have no employee ID', item.count)}</Link>
    case 'trip_open':
      return <Link to="/trips" search={item.ref ? { date: item.ref } : {}} onClick={onClick} className={cls}>{icon}{tn('{0} trip is past its planned time and still open', '{0} trips are past their planned time and still open', item.count)}</Link>
    case 'trip_record':
      return <Link to="/trips" search={{ view: 'table', ...(item.ref && { date: item.ref }) }} onClick={onClick} className={cls}>{icon}{tn('{0} closed trip lacks an odometer reading or a delay reason', '{0} closed trips lack an odometer reading or a delay reason', item.count)}</Link>
    case 'over_capacity':
      return <Link to="/planning/$planId" params={{ planId: item.ref ?? '' }} onClick={onClick} className={cls}>{icon}{tn('{0} trip on {1} is over capacity', '{0} trips on {1} are over capacity', item.count, item.label ?? '')}</Link>
    case 'draft_plan':
      return <Link to="/planning/$planId" params={{ planId: item.ref ?? '' }} onClick={onClick} className={cls}>{icon}{t('{0} leaves tomorrow or earlier and is not finalized', item.label ?? '')}</Link>
    case 'import':
      return <Link to="/import" onClick={onClick} className={cls}>{icon}{tn('{0} warehouse batch needs a fix', '{0} warehouse batches need a fix', item.count)}</Link>
  }
}
