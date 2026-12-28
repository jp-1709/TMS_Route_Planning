export interface Tally {
  jobs: number
  lines: number
  qty: number
}
export interface CountableOrder {
  name: string
  total_qty: number
  items: readonly unknown[]
}
export interface Reconciliation {
  selected: Tally
  assigned: Tally
  unassigned: Tally
  balanced: boolean
  /** Selected orders that are on no trip and have no unassigned entry. These are the "lost" jobs of the legacy tool. */
  missing: string[]
  /** Orders that appear more than once, or that were never selected. */
  unexpected: string[]
}

const tally = (orders: readonly CountableOrder[]): Tally => ({
  jobs: orders.length,
  lines: orders.reduce((n, o) => n + o.items.length, 0),
  qty: orders.reduce((n, o) => n + o.total_qty, 0),
})

/** Checks that assigned + unassigned = selected for jobs, lines and quantity. */
export function reconcile(
  selected: readonly CountableOrder[],
  assignedNames: readonly string[],
  unassignedNames: readonly string[],
): Reconciliation {
  const byName = new Map(selected.map((o) => [o.name, o]))
  const seen = new Set<string>()
  const unexpected: string[] = []
  const pick = (names: readonly string[]) => {
    const found: CountableOrder[] = []
    for (const n of names) {
      const order = byName.get(n)
      if (!order || seen.has(n)) unexpected.push(n)
      else {
        seen.add(n)
        found.push(order)
      }
    }
    return found
  }
  const assigned = tally(pick(assignedNames))
  const unassigned = tally(pick(unassignedNames))
  const missing = selected.filter((o) => !seen.has(o.name)).map((o) => o.name)
  return { selected: tally(selected), assigned, unassigned, missing, unexpected, balanced: !missing.length && !unexpected.length }
}
