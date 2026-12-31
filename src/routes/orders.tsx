import { createFileRoute } from '@tanstack/react-router'
import { OrdersPage } from '@/features/orders/orders-page'
import { orderCountsQuery, ordersQuery } from '@/features/orders/queries'
import { toOrderQuery, validateOrdersSearch } from '@/features/orders/search'

export const Route = createFileRoute('/orders')({
  validateSearch: validateOrdersSearch,
  loaderDeps: ({ search: { open: _open, create: _create, wms: _wms, ...list } }) => list,
  // Starts the requests on hover or navigation without holding the screen back.
  loader: ({ context, deps }) => {
    const query = toOrderQuery(deps)
    void context.queryClient.prefetchQuery(ordersQuery(query))
    void context.queryClient.prefetchQuery(orderCountsQuery(query))
  },
  component: Orders,
})

function Orders() {
  return <OrdersPage search={Route.useSearch()} />
}
