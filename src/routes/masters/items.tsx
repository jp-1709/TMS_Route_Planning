import { createFileRoute } from '@tanstack/react-router'
import { ItemsPage } from '@/features/items/items-page'
import { itemsQuery } from '@/features/items/queries'
import { toItemQuery, validateItemsSearch } from '@/features/items/search'

export const Route = createFileRoute('/masters/items')({
  validateSearch: validateItemsSearch,
  loaderDeps: ({ search: { open: _open, create: _create, ...list } }) => list,
  loader: ({ context, deps }) => void context.queryClient.prefetchQuery(itemsQuery(toItemQuery(deps))),
  component: Items,
})

function Items() {
  return <ItemsPage search={Route.useSearch()} />
}
