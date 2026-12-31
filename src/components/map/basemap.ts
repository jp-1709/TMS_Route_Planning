import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { loadMapFile, unpack } from '@/lib/road-network'
import omanUrl from './data/oman.json?url'
import streetsUrl from './data/streets.json?url'

/** The bundled street map of northern Oman. It works without a map service. Built by scripts/build-map.py. */
type Line = number[]
type Ring = number[]
interface OmanFile {
  land: Ring[][]
  built: Ring[][]
  works: Ring[][]
  green: Ring[][]
  water: Ring[][]
  wadis: Line[]
  borders: Line[]
  /** Class, name, road number, line. */
  roads: [number, number, number, Line][]
  names: string[]
  places: [number, number, number, string][]
}
interface StreetsFile {
  streets: [number, number, Line][]
  names: string[]
}

type Theme = 'dark' | 'light'
const COLORS = {
  sea: ['#0a1526', '#cfe0f3'], land: ['#19253c', '#f7f9fc'], built: ['#1c2a45', '#eceff5'], works: ['#212c42', '#e4e7ee'], green: ['#17302f', '#dcecd8'], water: ['#0d1d35', '#bcd5ef'],
  border: ['#5b71a0', '#8b9bb8'], street: ['#263653', '#e1e6ef'], minor: ['#2b3c5e', '#d9e0ec'], road: ['#3a5079', '#c9d3e4'], trunk: ['#526a9e', '#fbe3a6'], edge: ['#111b2e', '#ccd5e3'],
  text: ['#c3cfe4', '#33415c'], faint: ['#8494b4', '#5d6c88'], halo: ['#0f1a2c', '#ffffff'],
} as const
type Shade = keyof typeof COLORS
const FONT = ['Inter Variable']
const wide = (...stops: number[]): ExpressionSpecification => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops] as unknown as ExpressionSpecification
const is = (key: string, ...values: number[]): ExpressionSpecification => ['in', ['get', key], ['literal', values]]

/** Paint keys that carry a color, so that a change of theme repaints the map instead of loading it again. */
const PAINT: [layer: string, key: string, shade: Shade][] = []
function layers(theme: Theme): LayerSpecification[] {
  PAINT.length = 0
  const c = (layer: string, key: string, shade: Shade) => {
    PAINT.push([layer, key, shade])
    return { [key]: COLORS[shade][theme === 'dark' ? 0 : 1] }
  }
  const fill = (id: Shade & string): LayerSpecification => ({ id, type: 'fill', source: id, paint: c(id, 'fill-color', id) })
  const road = (id: string, kinds: number[], shade: Shade, width: ExpressionSpecification, minzoom = 0): LayerSpecification[] => [
    { id: `${id}-edge`, type: 'line', source: 'roads', minzoom: Math.max(minzoom, 11), filter: is('kind', ...kinds), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { ...c(`${id}-edge`, 'line-color', 'edge'), 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11, 3, 16, 20] } },
    { id, type: 'line', source: 'roads', minzoom, filter: is('kind', ...kinds), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { ...c(id, 'line-color', shade), 'line-width': width } },
  ]
  const label = (id: string, source: string, shade: Shade, layout: object, more: object = {}): LayerSpecification => ({
    id, type: 'symbol', source, ...more, layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, ...layout }, paint: { ...c(id, 'text-color', shade), ...c(id, 'text-halo-color', 'halo'), 'text-halo-width': 1.4 },
  }) as LayerSpecification
  return [
    { id: 'sea', type: 'background', paint: c('sea', 'background-color', 'sea') },
    fill('land'), fill('built'), fill('works'), fill('green'), fill('water'),
    { id: 'wadis', type: 'line', source: 'wadis', minzoom: 9, paint: { ...c('wadis', 'line-color', 'water'), 'line-width': wide(9, 0.8, 15, 4) } },
    { id: 'borders', type: 'line', source: 'borders', paint: { ...c('borders', 'line-color', 'border'), 'line-width': 1.2, 'line-dasharray': [4, 2] } },
    { id: 'streets', type: 'line', source: 'streets', minzoom: 11.5, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { ...c('streets', 'line-color', 'street'), 'line-width': wide(11.5, 0.5, 14, 2, 16, 8) } },
    ...road('minor', [4], 'minor', wide(9, 0.5, 12, 1.4, 16, 12), 9),
    ...road('road', [2, 3], 'road', wide(6, 0.4, 9, 1, 12, 2.4, 16, 16)),
    ...road('trunk', [0, 1], 'trunk', wide(5, 0.8, 9, 1.8, 12, 3.4, 16, 18)),
    label('street-names', 'streets', 'faint', { 'symbol-placement': 'line', 'text-size': 11 }, { minzoom: 14.5, filter: ['!=', ['get', 'name'], ''] }),
    label('road-names', 'roads', 'faint', { 'symbol-placement': 'line', 'text-size': 11, 'symbol-spacing': 380 }, { minzoom: 12, filter: ['!=', ['get', 'name'], ''] }),
    label('road-numbers', 'roads', 'faint', { 'symbol-placement': 'line', 'text-size': 10, 'text-field': ['get', 'number'], 'text-rotation-alignment': 'viewport', 'symbol-spacing': 420 }, { minzoom: 7, filter: ['all', ['!=', ['get', 'number'], ''], is('kind', 0, 1)] }),
    ...([[5, 12.6, 11], [4, 10.4, 11], [3, 11, 12], [2, 8.8, 12], [1, 6, 13], [0, 0, 15]] as const).map(([rank, minzoom, size]) =>
      label(`places-${rank}`, 'places', rank < 3 ? 'text' : 'faint', { 'text-size': size, 'text-max-width': 8, 'text-padding': 6, 'symbol-sort-key': ['get', 'order'] }, { minzoom, filter: ['==', ['get', 'rank'], rank] })),
  ]
}
/** Routes are drawn under the place names, where they can still be read. */
export const UNDER = 'street-names'

const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })
const feature = (geometry: Geometry, properties: Record<string, unknown> = {}): Feature => ({ type: 'Feature', properties, geometry })
const areas = (list: Ring[][]) => collection([feature({ type: 'MultiPolygon', coordinates: list.map((p) => p.map((r) => { const ring = unpack(r); return [...ring, ring[0]!] })) })])
const lines = (list: Line[]) => collection([feature({ type: 'MultiLineString', coordinates: list.map(unpack) })])

let oman: Promise<OmanFile> | undefined
export async function bundledStyle(theme: Theme): Promise<StyleSpecification> {
  // A failed load is not kept, so the next map asks again.
  const f = await (oman ??= loadMapFile<OmanFile>(omanUrl).catch((e: unknown) => {
    oman = undefined
    throw e
  }))
  const source = (data: FeatureCollection, more: object = {}) => ({ type: 'geojson' as const, data, maxzoom: 14, ...more })
  return {
    version: 8,
    sources: {
      land: source(areas(f.land), { attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, Overture Maps, Natural Earth' }),
      built: source(areas(f.built)), works: source(areas(f.works)), green: source(areas(f.green)), water: source(areas(f.water)), wadis: source(lines(f.wadis)), borders: source(lines(f.borders)),
      roads: source(collection(f.roads.map(([kind, name, number, line]) => feature({ type: 'LineString', coordinates: unpack(line) }, { kind, name: f.names[name], number: f.names[number] })))),
      places: source(collection(f.places.map(([x, y, rank, name], order) => feature({ type: 'Point', coordinates: [x / 1e5, y / 1e5] }, { rank, name, order })))),
      streets: source(collection([])),
    },
    layers: layers(theme),
  }
}
/** Side streets are only needed close up. */
export async function streets(): Promise<FeatureCollection> {
  const f = await loadMapFile<StreetsFile>(streetsUrl)
  return collection(f.streets.map(([, name, line]) => feature({ type: 'LineString', coordinates: unpack(line) }, { name: f.names[name] })))
}
export const themePaint = (theme: Theme) => PAINT.map(([layer, key, shade]) => [layer, key, COLORS[shade][theme === 'dark' ? 0 : 1]] as const)
