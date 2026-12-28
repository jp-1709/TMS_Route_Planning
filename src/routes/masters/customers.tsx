import { createFileRoute } from '@tanstack/react-router'
import { CustomersPage } from '@/features/masters/master-pages'
import { masterQuery } from '@/features/masters/queries'
import { validateMasterSearch } from '@/features/masters/search'
import { api } from '@/services/api'

export const Route = createFileRoute('/masters/customers')({
  validateSearch: validateMasterSearch,
  loader: ({ context }) => void context.queryClient.prefetchQuery(masterQuery(api.resources.customers)),
  component: Screen,
})

function Screen() {
  return <CustomersPage search={Route.useSearch()} />
}
