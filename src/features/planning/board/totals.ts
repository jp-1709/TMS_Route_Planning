import { lostJobs, type Layout, type RouteIssue } from '@/domain/planning'
import type { BoardModel } from '@/services/models'
import { routeOf, truckOf } from './session'

export interface Problem {
  vehicle: string
  trip: string
  issue: RouteIssue
}
export function totalsOf(board: BoardModel, layout: Layout) {
  const { ctx, selected } = board
  const count = (ids: readonly string[]) => {
    let lines = 0
    let qty = 0
    for (const id of ids) {
      const j = ctx.jobs.get(id)
      lines += j?.lines ?? 0
      qty += j?.qty ?? 0
    }
    return { jobs: ids.length, lines, qty, outlets: new Set(ids.map((id) => ctx.jobs.get(id)?.outlet)).size }
  }
  const trips = layout.trips.map((trip) => ({ trip, route: routeOf(ctx, truckOf(board, trip.vehicle), trip) }))
  const { missing, unexpected } = lostJobs(selected, layout)
  const problems = trips.flatMap(({ trip, route }) => route.issues.map((issue): Problem => ({ vehicle: trip.vehicle, trip: trip.name ?? trip.vehicle, issue })))
  const km = trips.reduce((n, x) => n + x.route.km, 0)
  return {
    all: count(selected), assigned: count(layout.trips.flatMap((x) => x.stops.flatMap((s) => s.jobs))), unassigned: layout.unassigned.length, lost: missing.length + unexpected.length,
    trips: trips.length, stops: trips.reduce((n, x) => n + x.route.stops.length, 0), km, driving: (km / ctx.rules.averageSpeedKmh) * 60, start: trips.length ? Math.min(...trips.map((x) => x.route.start)) : null,
    blocks: problems.filter((p) => p.issue.level === 'block'),
    /** Trips above 100% that nobody has signed for. */
    over: trips.filter((x) => x.route.issues.some((i) => i.level === 'over') && !x.trip.override),
    signed: trips.filter((x) => x.trip.override),
    warnings: problems.filter((p) => p.issue.level === 'warn'),
  }
}
export type Totals = ReturnType<typeof totalsOf>
