import { createFileRoute } from '@tanstack/react-router'
import { TRIP_STATUSES } from '@/domain/status'
import { TripsPage, type TripsSearch } from '@/features/trips/trips-page'
import { isIsoDate } from '@/lib/time'

export const Route = createFileRoute('/trips/')({
  validateSearch: (s: Record<string, unknown>): TripsSearch => {
    const status = Array.isArray(s.status) ? TRIP_STATUSES.filter((x) => (s.status as unknown[]).includes(x)) : []
    return {
      ...(typeof s.q === 'string' && s.q && { q: s.q }), ...(typeof s.date === 'string' && isIsoDate(s.date) && { date: s.date }), ...((s.view === 'table' || s.view === 'board') && { view: s.view }), ...(status.length && { status }),
      ...(typeof s.sort === 'string' && { sort: s.sort }), ...(Number(s.page) > 1 && { page: Number(s.page) }),
    }
  },
  component: Trips,
})

function Trips() {
  return <TripsPage search={Route.useSearch()} />
}
