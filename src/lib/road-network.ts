import networkUrl from '@/components/map/data/network.json?url'
import { haversineKm, type LatLng } from '@/domain/geo'

/** Coordinates are whole numbers of 1/100,000 degree: a position, then the steps to the next points. */
export const SCALE = 1e5
export type Position = [lng: number, lat: number]
export function unpack(line: readonly number[]): Position[] {
  const out: Position[] = []
  let [x, y] = [0, 0]
  for (let i = 0; i < line.length; i += 2) out.push([(x += line[i]!) / SCALE, (y += line[i + 1]!) / SCALE])
  return out
}

export interface NetworkFile {
  /** x and y of each junction. */
  nodes: number[]
  /** From junction, to junction, open both ways, seconds, line. */
  roads: [number, number, number, number, number[]][]
}
export interface RoadNetwork {
  /** The way by road between two places, both included. Straight where no road is known. */
  path(from: LatLng, to: LatLng): Position[]
}
/** Farther from a known road than this, a place is joined with a straight line. */
const REACH_KM = 4

export function createNetwork(file: NetworkFile): RoadNetwork {
  const count = file.nodes.length / 2
  const at = (n: number): Position => [file.nodes[2 * n]! / SCALE, file.nodes[2 * n + 1]! / SCALE]
  const out: { to: number; seconds: number; line: number[]; back: boolean }[][] = Array.from({ length: count }, () => [])
  for (const [a, b, both, seconds, line] of file.roads) {
    out[a]!.push({ to: b, seconds, line, back: false })
    if (both) out[b]!.push({ to: a, seconds, line, back: true })
  }
  const nearest = (p: LatLng) => {
    let best = -1
    let km = REACH_KM
    for (let n = 0; n < count; n++) {
      const [lng, lat] = at(n)
      const d = haversineKm(p, { lat, lng })
      if (d < km) [best, km] = [n, d]
    }
    return best
  }
  const search = (from: number, to: number): Position[] | null => {
    const time = new Float64Array(count).fill(Infinity)
    const via: ({ from: number; line: number[]; back: boolean } | undefined)[] = []
    const open = new Set([from])
    time[from] = 0
    while (open.size) {
      let u = -1
      for (const n of open) if (u < 0 || time[n]! < time[u]!) u = n
      if (u === to) break
      open.delete(u)
      for (const e of out[u]!) {
        const total = time[u]! + e.seconds
        if (total >= time[e.to]!) continue
        time[e.to] = total
        via[e.to] = { from: u, line: e.line, back: e.back }
        open.add(e.to)
      }
    }
    if (time[to] === Infinity) return null
    const parts: Position[][] = []
    for (let n = to; n !== from; ) {
      const step = via[n]!
      const line = unpack(step.line)
      parts.push(step.back ? line.reverse() : line)
      n = step.from
    }
    return parts.reverse().flat()
  }
  const known = new Map<string, Position[]>()
  return {
    path(a, b) {
      const key = `${a.lat},${a.lng},${b.lat},${b.lng}`
      let found = known.get(key)
      if (!found) {
        const [from, to] = [nearest(a), nearest(b)]
        const road = from < 0 || to < 0 ? null : from === to ? [at(from)] : search(from, to)
        known.set(key, (found = [[a.lng, a.lat], ...(road ?? []), [b.lng, b.lat]]))
      }
      return found
    },
  }
}

/** Point at a share of the way, and the compass direction of travel there. */
export function along(path: readonly Position[], share: number): { lng: number; lat: number; heading: number } {
  const km = path.slice(1).map((p, i) => haversineKm({ lng: path[i]![0], lat: path[i]![1] }, { lng: p[0], lat: p[1] }))
  let left = km.reduce((n, d) => n + d, 0) * Math.min(1, Math.max(0, share))
  let i = 0
  while (i < km.length - 1 && left > km[i]!) left -= km[i++]!
  const [a, b] = [path[i]!, path[i + 1] ?? path[i]!]
  const part = km[i] ? Math.min(1, left / km[i]!) : 0
  const heading = (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI
  return { lng: a[0] + (b[0] - a[0]) * part, lat: a[1] + (b[1] - a[1]) * part, heading: (heading + 360) % 360 }
}

export async function loadMapFile<T>(url: string): Promise<T> {
  const get = async () => {
    // A file of the app itself, not a call to the backend.
    // eslint-disable-next-line no-restricted-globals
    const r = await fetch(url)
    if (!r.ok) throw new Error(`Map file: ${r.status}`)
    return (await r.json()) as T
  }
  // One dropped request should not leave the map without its streets.
  return get().catch(() => new Promise((done) => setTimeout(done, 1000)).then(get))
}
let network: Promise<RoadNetwork> | undefined
/** Bundled with the app. It covers the ways between the places in the demo data. */
export const loadNetwork = () => (network ??= loadMapFile<NetworkFile>(networkUrl).then(createNetwork, (e: unknown) => {
  network = undefined
  throw e
}))
