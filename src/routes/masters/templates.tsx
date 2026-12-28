import { createFileRoute } from '@tanstack/react-router'
import { TemplatesPage } from '@/features/masters/master-pages'
import { masterQuery } from '@/features/masters/queries'
import { validateMasterSearch } from '@/features/masters/search'
import { api } from '@/services/api'

export const Route = createFileRoute('/masters/templates')({
  validateSearch: validateMasterSearch,
  loader: ({ context }) => void context.queryClient.prefetchQuery(masterQuery(api.resources.templates)),
  component: Screen,
})

function Screen() {
  return <TemplatesPage search={Route.useSearch()} />
}
