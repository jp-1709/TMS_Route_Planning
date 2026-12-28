import type { PlanStatus } from '@/domain/status'

/** What the plan list keeps in the URL. The route reads this file, so it must stay free of components. */
export interface PlansSearch {
  q?: string
  status?: PlanStatus[]
  sort?: string
  page?: number
}
export const toPlanQuery = (s: PlansSearch) => ({ search: s.q, status: s.status, sort: s.sort, page: s.page ?? 1, size: 50 })
