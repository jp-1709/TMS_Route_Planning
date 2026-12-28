/** Small seeded generator (mulberry32), so every reload produces the same demo data. */
export function createRng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1))
  return {
    next,
    int,
    float: (min: number, max: number) => min + next() * (max - min),
    chance: (p: number) => next() < p,
    pick: <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!,
    sample<T>(list: readonly T[], n: number): T[] {
      const copy = [...list]
      const out: T[] = []
      while (out.length < n && copy.length) out.push(copy.splice(int(0, copy.length - 1), 1)[0]!)
      return out
    },
  }
}
export type Rng = ReturnType<typeof createRng>
