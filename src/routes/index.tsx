import { createFileRoute } from '@tanstack/react-router'
import { TowerPage } from '@/features/tower/tower-page'
import { isIsoDate } from '@/lib/time'

export const Route = createFileRoute('/')({
  validateSearch: (s: Record<string, unknown>): { date?: string } => (typeof s.date === 'string' && isIsoDate(s.date) ? { date: s.date } : {}),
  component: Tower,
})

function Tower() {
  return <TowerPage date={Route.useSearch().date} />
}
