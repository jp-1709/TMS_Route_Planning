/**
 * Where each carton goes in the truck. The last delivery is loaded first, against the cab, so that the next delivery is
 * always nearest the rear door. The truck fills from the cab towards the door, bottom up and across.
 * Lengths are in centimetres: x from the cab to the door, y across, z up.
 */
export interface Carton {
  stop: number
  code: string
  l: number
  w: number
  h: number
}
export interface Placed<C extends Carton = Carton> {
  carton: C
  x: number
  y: number
  z: number
  l: number
  w: number
  h: number
}
export interface Space {
  length: number
  width: number
  height: number
}

/** A truck without recorded sizes gets a usual box body of the same volume. */
export function truckSpace(v: { lengthM?: number | null; widthM?: number | null; heightM?: number | null }, cbm: number): Space & { assumed: boolean } {
  if (v.lengthM && v.widthM && v.heightM) return { length: v.lengthM * 100, width: v.widthM * 100, height: v.heightM * 100, assumed: false }
  const width = 230
  const height = 220
  return { length: Math.round((Math.max(cbm, 1) * 1e6) / (width * height)), width, height, assumed: true }
}

/** A stack of boxes standing on the floor. `l` and `w` are those of its top box, which is what the next one rests on. */
interface Stack {
  x: number
  y: number
  z: number
  l: number
  w: number
  /** Width of the box on the floor. */
  base: number
  /** Latest delivery standing between it and the door. Only boxes of that stop or a later one may still go on top. */
  behind: number
}

export function pack<C extends Carton>(space: Space, cartons: readonly C[]): { placed: Placed<C>[]; left: C[] } {
  const order = [...cartons].sort((a, b) => b.stop - a.stop || b.l * b.w - a.l * a.w || a.code.localeCompare(b.code) || b.h - a.h)
  const placed: Placed<C>[] = []
  const left: C[] = []
  const stacks: Stack[] = []
  /** How far towards the door the floor is taken, for each centimetre of width. */
  const front = new Array<number>(Math.floor(space.width)).fill(0)
  for (const c of order) {
    // Either way round on the floor, never tipped over.
    const turns = [[c.l, c.w], [c.w, c.l]] as const
    // On a stack that the box covers well, so that little is lost around it.
    const onStack = (cover: number) => {
      let pick: { s: Stack; l: number; w: number; share: number } | undefined
      for (const s of stacks) {
        if (s.behind > c.stop || s.z + c.h > space.height) continue
        const turn = turns.find(([l, w]) => l <= s.l && w <= s.w)
        if (!turn) continue
        const share = (turn[0] * turn[1]) / (s.l * s.w)
        if (share >= cover && (!pick || share > pick.share)) pick = { s, l: turn[0], w: turn[1], share }
      }
      if (!pick) return false
      const { s, l, w } = pick
      placed.push({ carton: c, x: s.x, y: s.y, z: s.z, l, w, h: c.h })
      Object.assign(s, { z: s.z + c.h, l, w })
      return true
    }
    if (onStack(0.55)) continue
    // A new stack, where it ends nearest the cab.
    let best: { x: number; y: number; l: number; w: number } | undefined
    for (const [l, w] of turns) {
      if (c.h > space.height) break
      for (let y = 0; y + Math.ceil(w) <= front.length; y++) {
        let x = 0
        for (let i = y; i < y + Math.ceil(w); i++) x = Math.max(x, front[i]!)
        if (x + l <= space.length && (!best || x + l < best.x + best.l || (x + l === best.x + best.l && y < best.y))) best = { x, y, l, w }
      }
    }
    if (!best) {
      // The floor is taken: any stack that holds it will do.
      if (!onStack(0)) left.push(c)
      continue
    }
    const { x, y, l, w } = best
    for (const s of stacks) if (s.y < y + w && y < s.y + s.base) s.behind = Math.max(s.behind, c.stop)
    front.fill(x + l, y, y + Math.ceil(w))
    placed.push({ carton: c, x, y, z: 0, l, w, h: c.h })
    stacks.push({ x, y, z: c.h, l, w, base: w, behind: 0 })
  }
  return { placed, left }
}
