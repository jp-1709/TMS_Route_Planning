import { useMemo } from 'react'
import RouteMap, { type MapPoint, type MapRoute, type RouteMapProps } from '@/components/map/route-map'
import { t } from '@/i18n'
import { colorOf, routeOf, truckOf, useBoard, useBoardSession } from './session'

/** The plan on the shared map. Hovering a route marks its card and the reverse. */
export default function BoardMap({ insets }: { insets: RouteMapProps['insets'] }) {
  const session = useBoardSession()
  const board = useBoard((s) => s.board)
  const layout = useBoard((s) => s.layout)
  const focus = useBoard((s) => s.hovered ?? s.picked)
  const picked = useBoard((s) => s.picked)
  const routes = useMemo<MapRoute[]>(() => layout.trips.map((trip) => ({ id: trip.vehicle, color: colorOf(board.trucks, trip.vehicle), stops: routeOf(board.ctx, truckOf(board, trip.vehicle), trip).stops })), [board, layout])
  const loose = useMemo(() => {
    const { places, jobs } = board.ctx
    return [...new Set(layout.unassigned.map((u) => jobs.get(u.job)?.outlet))].flatMap((outlet): MapPoint[] => {
      const p = outlet ? places.get(outlet) : undefined
      return p?.lat != null && p.lng != null ? [{ name: `${p.name}, ${t('unassigned')}`, lat: p.lat, lng: p.lng }] : []
    })
  }, [board, layout])
  const origin = useMemo(() => ({ ...board.ctx.origin, name: board.warehouse }), [board])
  return <RouteMap view={board.id} origin={origin} routes={routes} loose={loose} focus={focus} picked={picked} onHover={session.hover} onPick={session.pick} insets={insets} />
}
