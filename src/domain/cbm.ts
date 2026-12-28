export interface Dimensions {
  length_cm?: number | null
  width_cm?: number | null
  height_cm?: number | null
}

const positive = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** Volume of one unit in cubic metres, or null when any dimension is missing. */
export function unitCbm(d: Dimensions): number | null {
  if (!positive(d.length_cm) || !positive(d.width_cm) || !positive(d.height_cm)) return null
  return (d.length_cm * d.width_cm * d.height_cm) / 1_000_000
}

export const vehicleCbm = (length_m: number, width_m: number, height_m: number) =>
  round(length_m * width_m * height_m, 3)

export function round(n: number, digits: number): number {
  const f = 10 ** digits
  return Math.round((n + Number.EPSILON) * f) / f
}

export type ItemIssue = 'missing_dimensions' | 'missing_weight' | 'implausible_dimensions' | 'implausible_density'

/** Plausibility limits for one handling unit. A case above these is almost always a typing error. */
export const PLAUSIBLE = { maxSideCm: 240, minSideCm: 1, minDensity: 5, maxDensity: 2500 } as const

export function itemIssues(item: Dimensions & { weight_kg?: number | null }): ItemIssue[] {
  const issues: ItemIssue[] = []
  const cbm = unitCbm(item)
  if (cbm === null) issues.push('missing_dimensions')
  if (!positive(item.weight_kg)) issues.push('missing_weight')
  const sides = [item.length_cm, item.width_cm, item.height_cm].filter(positive)
  if (sides.some((s) => s > PLAUSIBLE.maxSideCm || s < PLAUSIBLE.minSideCm)) issues.push('implausible_dimensions')
  else if (cbm !== null && positive(item.weight_kg)) {
    const density = item.weight_kg / cbm
    if (density < PLAUSIBLE.minDensity || density > PLAUSIBLE.maxDensity) issues.push('implausible_density')
  }
  return issues
}

export interface LoadLine {
  qty: number
  cbm?: number | null
  weight_kg?: number | null
}

/** Sums per-unit CBM and weight over quantity. Lines without master data count as zero, so callers must flag them. */
export function loadTotals(lines: readonly LoadLine[]) {
  let qty = 0
  let cbm = 0
  let weight = 0
  for (const l of lines) {
    qty += l.qty
    cbm += l.qty * (l.cbm ?? 0)
    weight += l.qty * (l.weight_kg ?? 0)
  }
  return { total_qty: qty, total_cbm: round(cbm, 4), total_weight_kg: round(weight, 2) }
}
