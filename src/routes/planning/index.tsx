import { createFileRoute } from '@tanstack/react-router'
import { PLAN_STATUSES, type PlanStatus } from '@/domain/status'
import { PlansPage } from '@/features/planning/plans-page'
import { plansQuery } from '@/features/planning/queries'
import { toPlanQuery, type PlansSearch } from '@/features/planning/search'

export const Route = createFileRoute('/planning/')({
  validateSearch: (s: Record<string, unknown>): PlansSearch => {
    const status = Array.isArray(s.status) ? PLAN_STATUSES.filter((x) => (s.status as unknown[]).includes(x)) : ([] as PlanStatus[])
    return {
      ...(typeof s.q === 'string' && s.q && { q: s.q }), ...(status.length && { status }), ...(typeof s.sort === 'string' && { sort: s.sort }), ...(Number(s.page) > 1 && { page: Number(s.page) }),
    }
  },
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => void context.queryClient.prefetchQuery(plansQuery(toPlanQuery(deps))),
  component: Plans,
})

function Plans() {
  return <PlansPage search={Route.useSearch()} />
}
