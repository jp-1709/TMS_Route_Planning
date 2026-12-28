/**
 * Builds scripts/surroundings.json: the outline of Oman and its neighbours, main roads and towns.
 * Source: Natural Earth 1:10m (public domain), github.com/nvkelso/natural-earth-vector.
 * Usage: node scripts/build-surroundings.mjs <folder with the ne_10m_*.geojson files>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const read = (name) => JSON.parse(readFileSync(join(dir, `ne_10m_${name}.geojson`), 'utf8')).features
const [W, S, E, N] = [51, 16, 61, 27]
const inside = ([x, y]) => x >= W && x <= E && y >= S && y <= N
const r = (n) => Math.round(n * 1e4) / 1e4

/** Sutherland-Hodgman against the four sides of the box. */
function clipRing(ring) {
  const sides = [[0, W, 1], [0, E, -1], [1, S, 1], [1, N, -1]]
  let out = ring
  for (const [axis, at, sign] of sides) {
    const input = out
    out = []
    input.forEach((b, i) => {
      const a = input.at(i - 1)
      const inA = (a[axis] - at) * sign >= 0
      const inB = (b[axis] - at) * sign >= 0
      if (inA !== inB) {
        const f = (at - a[axis]) / (b[axis] - a[axis])
        out.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])])
      }
      if (inB) out.push(b)
    })
  }
  return out.map(([x, y]) => [r(x), r(y)])
}
const feature = (type, coordinates, properties) => ({ type: 'Feature', properties, geometry: { type, coordinates } })
const land = []
for (const f of read('admin_0_countries')) {
  const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
  const kept = polygons.map((p) => p.map(clipRing).filter((ring) => ring.length > 3)).filter((p) => p.length)
  for (const p of kept) for (const ring of p) ring.push(ring[0])
  if (kept.length) land.push(feature('MultiPolygon', kept, { home: f.properties.ADM0_A3 === 'OMN' }))
}
const roads = []
for (const f of read('roads')) {
  const lines = f.geometry?.type === 'LineString' ? [f.geometry.coordinates] : (f.geometry?.coordinates ?? [])
  for (const line of lines) if (line.some(inside)) roads.push(feature('LineString', line.map(([x, y]) => [r(x), r(y)]), { major: /Major|Beltway/.test(f.properties.type ?? '') }))
}
const towns = read('populated_places')
  .filter((f) => inside(f.geometry.coordinates) && f.properties.ADM0_A3 === 'OMN')
  .map((f) => ({ name: f.properties.NAME, rank: f.properties.SCALERANK, at: f.geometry.coordinates.map(r) }))
const collection = (features) => ({ type: 'FeatureCollection', features })
writeFileSync('scripts/surroundings.json', JSON.stringify({ land: collection(land), roads: collection(roads), towns }))
console.log(land.length, 'areas', roads.length, 'roads', towns.map((x) => `${x.name} ${x.rank}`).join(', '))
