import { createFileRoute } from '@tanstack/react-router'
import { DriversPage } from '@/features/fleet/fleet-pages'
import { masterQuery } from '@/features/masters/queries'
import { validateMasterSearch } from '@/features/masters/search'
import { api } from '@/services/api'

export const Route = createFileRoute('/fleet/drivers')({
  validateSearch: validateMasterSearch,
  loader: ({ context }) => void context.queryClient.prefetchQuery(masterQuery(api.resources.drivers)),
  component: Screen,
})

function Screen() {
  return <DriversPage search={Route.useSearch()} />
}
