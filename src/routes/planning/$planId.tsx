import { createFileRoute } from '@tanstack/react-router'
import type { View } from '@/features/planning/board/board'
import { BoardPage } from '@/features/planning/board/board-page'
import { boardQuery } from '@/features/planning/queries'

const VIEWS: readonly View[] = ['map', 'list', 'timeline']

export const Route = createFileRoute('/planning/$planId')({
  validateSearch: (s: Record<string, unknown>): { view?: View } => (VIEWS.includes(s.view as View) ? { view: s.view as View } : {}),
  loader: ({ context, params }) => void context.queryClient.prefetchQuery(boardQuery(params.planId)),
  component: Plan,
})

function Plan() {
  const { planId } = Route.useParams()
  const { view = 'split' } = Route.useSearch()
  const navigate = Route.useNavigate()
  return <BoardPage id={planId} view={view} onView={(v) => void navigate({ search: v === 'split' ? {} : { view: v }, replace: true })} />
}
