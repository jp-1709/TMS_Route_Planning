/** URL state shared by the small master lists. `f` holds the filters by column. */
export interface MasterSearch {
  q?: string
  sort?: string
  f?: Record<string, string[]>
  open?: string
  create?: boolean
}
const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) || undefined : undefined)

export function validateMasterSearch(s: Record<string, unknown>): MasterSearch {
  const f = s.f && typeof s.f === 'object' ? Object.fromEntries(Object.entries(s.f).filter(([, v]) => Array.isArray(v) && v.length).map(([k, v]) => [k, (v as unknown[]).map(String)])) : {}
  const out: MasterSearch = { q: str(s.q), sort: str(s.sort), f: Object.keys(f).length ? f : undefined, open: str(s.open), create: s.create === true || undefined }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as MasterSearch
}
