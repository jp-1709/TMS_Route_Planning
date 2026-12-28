export type UtilizationBand = 'under' | 'good' | 'near' | 'over'

/** Fraction of capacity used. 1 means exactly full. */
export function utilization(load: number, capacity: number): number {
  if (!(capacity > 0)) return load > 0 ? Number.POSITIVE_INFINITY : 0
  return load / capacity
}

/** 60% belongs to green, 90% to green, 100% to amber: only a load above capacity is "over". */
export function utilizationBand(ratio: number): UtilizationBand {
  // Guard against floating point noise turning an exactly full truck into a blocked one.
  if (ratio > 1 + 1e-9) return 'over'
  if (ratio > 0.9) return 'near'
  if (ratio >= 0.6) return 'good'
  return 'under'
}

export const isOverCapacity = (volume: number, weight: number) =>
  utilizationBand(volume) === 'over' || utilizationBand(weight) === 'over'
