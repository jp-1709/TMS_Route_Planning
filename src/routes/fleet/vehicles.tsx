import { createFileRoute } from '@tanstack/react-router'
import { VehiclesPage } from '@/features/fleet/fleet-pages'
import { masterQuery } from '@/features/masters/queries'
import { validateMasterSearch } from '@/features/masters/search'
import { api } from '@/services/api'

export const Route = createFileRoute('/fleet/vehicles')({
  validateSearch: validateMasterSearch,
  loader: ({ context }) => void context.queryClient.prefetchQuery(masterQuery(api.resources.vehicles)),
  component: Screen,
})

function Screen() {
  return <VehiclesPage search={Route.useSearch()} />
}
