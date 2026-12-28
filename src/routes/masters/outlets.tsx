import { createFileRoute } from '@tanstack/react-router'
import { OutletsPage } from '@/features/masters/master-pages'
import { masterQuery } from '@/features/masters/queries'
import { validateMasterSearch } from '@/features/masters/search'
import { api } from '@/services/api'

export const Route = createFileRoute('/masters/outlets')({
  validateSearch: validateMasterSearch,
  loader: ({ context }) => void context.queryClient.prefetchQuery(masterQuery(api.resources.outlets)),
  component: Screen,
})

function Screen() {
  return <OutletsPage search={Route.useSearch()} />
}
