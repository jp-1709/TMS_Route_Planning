import type { ItemIssueFilter, ItemQuery } from '@/services/api'
import { CARGO_TYPES, type CargoType } from '@/services/types'

export interface ItemsSearch {
  q?: string
  cargo?: CargoType[]
  packaging?: string[]
  missing?: ItemIssueFilter
  sort?: string
  page?: number
  size?: number
  open?: string
  create?: boolean
}
const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) || undefined : undefined)
const strings = (v: unknown) => (Array.isArray(v) && v.length ? v.map(String) : undefined)

export function validateItemsSearch(s: Record<string, unknown>): ItemsSearch {
  const cargo = strings(s.cargo)?.filter((c): c is CargoType => (CARGO_TYPES as readonly string[]).includes(c))
  const out: ItemsSearch = {
    q: str(s.q),
    cargo: cargo?.length ? cargo : undefined,
    packaging: strings(s.packaging),
    missing: s.missing === 'size' || s.missing === 'weight' ? s.missing : undefined,
    sort: str(s.sort),
    page: Number.isInteger(s.page) && (s.page as number) > 1 ? (s.page as number) : undefined,
    size: Number.isInteger(s.size) && (s.size as number) >= 10 && (s.size as number) <= 500 ? (s.size as number) : undefined,
    open: str(s.open),
    create: s.create === true || undefined,
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as ItemsSearch
}
export const toItemQuery = (s: ItemsSearch): ItemQuery => ({
  search: s.q, cargo: s.cargo, packaging: s.packaging, missing: s.missing, sort: s.sort, page: s.page ?? 1, size: s.size ?? 50,
})
export const clearedItemFilters: Partial<ItemsSearch> = { q: undefined, cargo: undefined, packaging: undefined, missing: undefined }
export const hasItemFilters = (s: ItemsSearch) => !!(s.q || s.cargo || s.packaging || s.missing)
