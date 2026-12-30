import { describe, expect, it } from 'vitest'
import { pack, truckSpace, type Carton } from '@/domain/loading'

const box = (stop: number, l = 40, w = 30, h = 25, code = 'A'): Carton => ({ stop, code, l, w, h })
const space = { length: 400, width: 200, height: 200 }

describe('load plan', () => {
  const load = [...Array.from({ length: 60 }, () => box(1)), ...Array.from({ length: 50 }, () => box(2, 60, 40, 30, 'B')), ...Array.from({ length: 40 }, () => box(3))]
  const { placed, left } = pack(space, load)

  it('places every carton inside the truck without overlap', () => {
    expect(left).toHaveLength(0)
    for (const a of placed) {
      expect(a.x + a.l <= space.length && a.y + a.w <= space.width && a.z + a.h <= space.height).toBe(true)
      for (const b of placed) if (a !== b) expect(a.x < b.x + b.l && b.x < a.x + a.l && a.y < b.y + b.w && b.y < a.y + a.w && a.z < b.z + b.h && b.z < a.z + a.h).toBe(false)
    }
  })
  it('never puts a later delivery between an earlier one and the door, or on top of it', () => {
    for (const early of placed) for (const late of placed) {
      if (late.carton.stop <= early.carton.stop) continue
      const sameColumn = late.y < early.y + early.w && early.y < late.y + late.w
      if (sameColumn) expect(late.x >= early.x + early.l && late.z < early.z + early.h).toBe(false)
      if (sameColumn && late.x < early.x + early.l && early.x < late.x + late.l) expect(late.z).toBeLessThan(early.z + 0.001)
    }
  })
  it('fills most of a full truck', () => {
    const many = Array.from({ length: 900 }, (_, i) => box(1 + (i % 6), 40, 30, 25 + (i % 3) * 5))
    const used = pack(space, many).placed.reduce((n, b) => n + b.l * b.w * b.h, 0) / (space.length * space.width * space.height)
    expect(used).toBeGreaterThan(0.75)
  })
  it('reports what does not fit', () => {
    expect(pack(space, [box(1, 500, 300, 20)]).left).toHaveLength(1)
  })
  it('assumes a box body when the truck has no sizes', () => {
    expect(truckSpace({}, 25).assumed).toBe(true)
    expect(truckSpace({ lengthM: 5, widthM: 2, heightM: 2 }, 25)).toEqual({ length: 500, width: 200, height: 200, assumed: false })
  })
})
