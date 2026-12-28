import { createFileRoute } from '@tanstack/react-router'
import { tripQuery } from '@/features/trips/queries'
import { TripPage, type TripTab } from '@/features/trips/trip-page'

const TABS: readonly TripTab[] = ['loading', 'stops', 'history']
export const Route = createFileRoute('/trips/$tripId')({
  validateSearch: (s: Record<string, unknown>): { tab?: TripTab } => (TABS.includes(s.tab as TripTab) ? { tab: s.tab as TripTab } : {}),
  loader: ({ context, params }) => void context.queryClient.prefetchQuery(tripQuery(params.tripId)),
  component: Trip,
})

function Trip() {
  const { tripId } = Route.useParams()
  const { tab } = Route.useSearch()
  const navigate = Route.useNavigate()
  return <TripPage key={tripId} id={tripId} tab={tab} onTab={(next) => void navigate({ search: next ? { tab: next } : {}, replace: true })} />
}
