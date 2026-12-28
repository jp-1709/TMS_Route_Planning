import { createFileRoute } from '@tanstack/react-router'
import { ReportsPage, type ReportsSearch } from '@/features/reports/reports-page'
import { isIsoDate } from '@/lib/time'

const date = (v: unknown) => (typeof v === 'string' && isIsoDate(v) ? v : undefined)
const list = (v: unknown) => (Array.isArray(v) && v.length ? v.map(String) : undefined)

export const Route = createFileRoute('/reports')({
  validateSearch: (s: Record<string, unknown>): ReportsSearch => {
    const out: ReportsSearch = {
      tab: s.tab === 'kpi' ? 'kpi' : undefined, from: date(s.from), to: date(s.to), customer: typeof s.customer === 'string' && s.customer ? s.customer : undefined,
      brand: list(s.brand), vehicle: list(s.vehicle), driver: list(s.driver), sort: typeof s.sort === 'string' ? s.sort : undefined, cols: list(s.cols),
    }
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as ReportsSearch
  },
  component: Reports,
})

function Reports() {
  return <ReportsPage search={Route.useSearch()} />
}
