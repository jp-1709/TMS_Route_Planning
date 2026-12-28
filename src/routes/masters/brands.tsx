import { createFileRoute } from '@tanstack/react-router'
import { BrandsPage } from '@/features/masters/master-pages'
import { masterQuery } from '@/features/masters/queries'
import { validateMasterSearch } from '@/features/masters/search'
import { api } from '@/services/api'

export const Route = createFileRoute('/masters/brands')({
  validateSearch: validateMasterSearch,
  loader: ({ context }) => void context.queryClient.prefetchQuery(masterQuery(api.resources.brands)),
  component: Screen,
})

function Screen() {
  return <BrandsPage search={Route.useSearch()} />
}
