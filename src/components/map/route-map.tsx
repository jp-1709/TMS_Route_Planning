import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { LngLatBounds, Map as MapView, Marker, NavigationControl, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { FeatureCollection } from 'geojson'
import { t, tn } from '@/i18n'
import { getPref, usePref } from '@/lib/prefs'
import { loadNetwork, type RoadNetwork } from '@/lib/road-network'
import { bundledStyle, streets, themePaint, UNDER } from './basemap'

setWorkerUrl(workerUrl)
const TILES = import.meta.env.VITE_MAP_STYLE_URL
/** Kept in one place so a truck looks alike wherever it is drawn. */
export interface MapRoute {
  id: string
  color: string
  stops: { name: string; lat?: number | null; lng?: number | null }[]
}
export interface MapPoint {
  name: string
  lat: number
  lng: number
}
/** A truck on the road. */
export interface MapVehicle extends MapPoint {
  route: string
  color: string
  /** Compass direction in degrees. */
  heading: number
  title: string
}
export interface RouteMapProps {
  /** The view is fitted again when this changes, never on edits. */
  view: string
  origin: MapPoint
  routes: MapRoute[]
  /** Places without a trip. */
  loose?: MapPoint[]
  vehicles?: MapVehicle[]
  /** Where the chosen truck has really been, as [longitude, latitude]. */
  track?: [number, number][]
  /** Drawn strong while the others fade. */
  focus: string | null
  /** Fills the view. */
  picked: string | null
  onHover: (id: string | null) => void
  onPick: (id: string | null) => void
  /** Pixels covered by panels. */
  insets: { left: number; right: number; bottom: number }
}
/** Pixels between two stops below which they share one marker. */
const NEAR = 24
/** Lines move closer together from far away, where they would hide the road they follow. */
const SIDE: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 6, ['*', ['get', 'side'], 0.35], 12, ['get', 'side']]
/** One dash pattern, shifted by half a step at a time. */
const DASHES = [...Array.from({ length: 7 }, (_, i) => [i / 2, 4, 3 - i / 2]), ...Array.from({ length: 7 }, (_, i) => [0, (i + 1) / 2, 3, 3.5 - i / 2])]

interface Pin {
  lng: number
  lat: number
  route: string | null
  color: string
  text: string
  title: string
}
/** `1, 2`, `4–6` or `×7`. The multiplication sign keeps a count from looking like a stop number. */
function groupText(list: Pin[], one: boolean) {
  const n = list.map((p) => Number(p.text)).sort((a, b) => a - b)
  if (!one || !n[0]) return `×${n.length}`
  if (n.at(-1)! - n[0] === n.length - 1 && n.length > 2) return `${n[0]}–${n.at(-1)}`
  return n.length < 3 ? n.join(', ') : `×${n.length}`
}
const pinEl = (cls: string, text: string, title: string) => {
  const el = document.createElement('div')
  el.className = `map-pin ${cls}`
  el.textContent = text
  el.title = title
  return el
}

const TRUCK = `<svg viewBox="0 0 22 44" width="20" height="40" aria-hidden="true"><rect x="2.5" y="13" width="17" height="29" rx="3" fill="#f4f7fc" stroke="#0a111f" stroke-width="1.5"/><path d="M4 11.5V6a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v5.5z" fill="currentColor" stroke="#0a111f" stroke-width="1.5"/><path d="M6 7.5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2V9H6z" fill="#0a111f"/><rect x="6" y="17" width="10" height="21" rx="1.5" fill="currentColor"/></svg>`
function truckEl(v: MapVehicle) {
  const el = document.createElement('div')
  el.className = 'map-truck'
  el.style.color = v.color
  el.innerHTML = TRUCK
  const name = document.createElement('span')
  name.textContent = v.name
  el.append(name)
  return el
}

export default function RouteMap({ view, origin, routes, loose, vehicles, track, focus, picked, onHover, onPick, insets }: RouteMapProps) {
  const theme = usePref('theme')
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapView | null>(null)
  const [failed, setFailed] = useState(false)
  const [network, setNetwork] = useState<RoadNetwork | null>(null)
  const events = useRef({ onHover, onPick })
  useEffect(() => {
    events.current = { onHover, onPick }
  })

  const pins = useMemo(() => {
    const pins: Pin[] = routes.flatMap((r) => r.stops.flatMap((s, i) => (s.lat == null || s.lng == null ? [] : [{ lng: s.lng, lat: s.lat, route: r.id, color: r.color, text: String(i + 1), title: s.name }])))
    for (const p of loose ?? []) pins.push({ lng: p.lng, lat: p.lat, route: null, color: '', text: '!', title: p.name })
    return pins
  }, [routes, loose])

  const lines = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: routes.map((r, i) => {
      const places = [origin, ...r.stops.flatMap(({ lat, lng }) => (lat == null || lng == null ? [] : [{ lat, lng }])), origin]
      const coordinates = places.slice(1).flatMap((to, n) => network?.path(places[n]!, to) ?? [[places[n]!.lng, places[n]!.lat], [to.lng, to.lat]])
      // Trips that share a road lie side by side. Way out and way back are on their own side of it.
      return { type: 'Feature', properties: { route: r.id, color: r.color, side: 1.5 + i * 3 }, geometry: { type: 'LineString', coordinates } }
    }),
  }), [routes, origin, network])

  useEffect(() => {
    let m: MapView
    let gone = false
    loadNetwork().then((n) => !gone && setNetwork(n), () => {})
    try {
      m = new MapView({ container: box.current!, style: TILES ?? { version: 8, sources: {}, layers: [] }, center: [57.9, 23.4], zoom: 7, minZoom: 4.5, maxZoom: 16, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: true } })
    } catch {
      // No WebGL in this browser. The list and timeline carry the same facts.
      queueMicrotask(() => setFailed(true))
      return
    }
    m.touchZoomRotate.disableRotation()
    m.addControl(new NavigationControl({ showCompass: false }), 'bottom-right')
    let ready = false
    const setup = () => {
      if (m.getSource('routes')) return
      ready = true
      const under = m.getLayer(UNDER) ? UNDER : undefined
      m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'routes-edge', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0a111f', 'line-width': 5, 'line-offset': SIDE } }, under)
      m.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-offset': SIDE } }, under)
      m.addLayer({ id: 'flow', type: 'line', source: 'routes', filter: ['==', ['get', 'route'], ''], paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [0, 4, 3], 'line-offset': SIDE } }, under)
      m.addSource('track', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'track', type: 'line', source: 'track', layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } }, under)
      m.addLayer({ id: 'routes-hit', type: 'line', source: 'routes', paint: { 'line-width': 12, 'line-opacity': 0, 'line-offset': SIDE } })
      setMap(m)
    }
    let bundled = false
    const showBundled = async () => {
      if (bundled) return
      bundled = true
      try {
        const style = await bundledStyle(getPref('theme'))
        if (gone) return
        // `diff: false` so that `style.load` always follows. It does not wait for every line to be drawn, as `idle` does.
        m.setStyle(style, { diff: false })
        m.once('style.load', setup)
        const close = () => {
          if (m.getZoom() < 11) return
          m.off('zoomend', close)
          streets().then((data) => void (!gone && m.getSource<GeoJSONSource>('streets')?.setData(data)), () => {})
        }
        m.on('zoomend', close)
      } catch {
        // Routes and stops still show on an empty ground.
        if (gone) return
        m.setStyle({ version: 8, sources: {}, layers: [] }, { diff: false })
        m.once('style.load', setup)
      }
    }
    if (TILES) {
      m.on('load', setup)
      // The map service cannot be reached: the bundled map takes over.
      m.on('error', () => !ready && void showBundled())
    } else void showBundled()
    const at = (e: { features?: { properties: Record<string, unknown> }[] }) => (e.features?.[0]?.properties.route as string | undefined) ?? null
    m.on('mousemove', 'routes-hit', (e) => {
      m.getCanvas().style.cursor = 'pointer'
      events.current.onHover(at(e))
    })
    m.on('mouseleave', 'routes-hit', () => {
      m.getCanvas().style.cursor = ''
      events.current.onHover(null)
    })
    m.on('click', 'routes-hit', (e) => events.current.onPick(at(e)))
    return () => {
      gone = true
      setMap(null)
      m.remove()
    }
  }, [])

  useEffect(() => {
    if (!map?.getLayer(UNDER)) return
    for (const [layer, key, color] of themePaint(theme)) map.setPaintProperty(layer, key as 'line-color', color)
  }, [map, theme])

  useEffect(() => void map?.getSource<GeoJSONSource>('routes')?.setData(lines), [map, lines])

  useEffect(() => void map?.getSource<GeoJSONSource>('track')?.setData({ type: 'FeatureCollection', features: track && track.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: track } }] : [] }), [map, track])

  // ---- Stops, grouped where they would cover each other ----
  useEffect(() => {
    if (!map) return
    let shown: Marker[] = []
    let frame = 0
    const depot = new Marker({ element: pinEl('map-depot', '', origin.name) }).setLngLat([origin.lng, origin.lat]).addTo(map)
    const draw = () => {
      shown.forEach((m) => m.remove())
      const groups: { x: number; y: number; pins: Pin[] }[] = []
      // The trip in focus is drawn on its own, so its numbers can always be read when there is room.
      for (const pin of [...pins].sort((a, b) => Number(b.route === focus) - Number(a.route === focus))) {
        const { x, y } = map.project([pin.lng, pin.lat])
        const near = groups.find((g) => Math.hypot(g.x - x, g.y - y) < NEAR && (!focus || (g.pins[0]!.route === focus) === (pin.route === focus)))
        if (near) near.pins.push(pin)
        else groups.push({ x, y, pins: [pin] })
      }
      shown = groups.map(({ pins: list }) => {
        const [first] = list as [Pin, ...Pin[]]
        const one = list.every((p) => p.route === first.route)
        const many = list.length > 1
        const el = pinEl(many ? 'map-group' : '', many ? groupText(list, one) : first.text, many ? `${tn('{0} stop', '{0} stops', list.length)}: ${list.map((p) => p.title).join(', ')}` : first.title)
        if (one && first.route) {
          el.style.background = first.color
          el.onpointerenter = () => events.current.onHover(first.route)
          el.onpointerleave = () => events.current.onHover(null)
        } else el.classList.add('map-mixed')
        if (focus && !list.some((p) => p.route === focus)) el.style.opacity = '0.25'
        el.onclick = () => {
          if (many) {
            const b = new LngLatBounds()
            list.forEach((p) => b.extend([p.lng, p.lat]))
            map.fitBounds(b, { padding: 160, maxZoom: Math.min(15, map.getZoom() + 3) })
          } else if (first.route) events.current.onPick(first.route)
        }
        return new Marker({ element: el }).setLngLat([first.lng, first.lat]).addTo(map)
      })
    }
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(draw)
    }
    draw()
    map.on('zoom', later)
    return () => {
      cancelAnimationFrame(frame)
      map.off('zoom', later)
      depot.remove()
      shown.forEach((m) => m.remove())
    }
  }, [map, pins, focus, origin.lng, origin.lat, origin.name])

  useEffect(() => {
    if (!map) return
    const strength = (rest: number, on: number): ExpressionSpecification | number => (focus ? ['case', ['==', ['get', 'route'], focus], on, rest] : on)
    map.setPaintProperty('routes', 'line-opacity', strength(0.2, 0.95))
    map.setPaintProperty('routes-edge', 'line-opacity', strength(0.05, 0.6))
    map.setFilter('flow', ['==', ['get', 'route'], focus ?? ''])
    if (!focus || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Dashes run from the warehouse along the route.
    let n = 0
    const timer = setInterval(() => {
      if (!document.hidden) map.setPaintProperty('flow', 'line-dasharray', DASHES[(n = (n + 1) % DASHES.length)]!)
    }, 90)
    return () => clearInterval(timer)
  }, [map, focus])

  // ---- Trucks ----
  const trucks = useRef(new Map<string, Marker>())
  useEffect(() => {
    if (!map) return
    const seen = trucks.current
    const here = new Set(vehicles?.map((v) => v.route))
    for (const [id, m] of seen) {
      if (here.has(id)) continue
      m.remove()
      seen.delete(id)
    }
    for (const v of vehicles ?? []) {
      let m = seen.get(v.route)
      if (!m) {
        const el = truckEl(v)
        el.onpointerenter = () => events.current.onHover(v.route)
        el.onpointerleave = () => events.current.onHover(null)
        el.onclick = () => events.current.onPick(v.route)
        seen.set(v.route, (m = new Marker({ element: el }).setLngLat([v.lng, v.lat]).addTo(map)))
      }
      m.setLngLat([v.lng, v.lat])
      const el = m.getElement()
      el.title = v.title
      el.style.opacity = focus && focus !== v.route ? '0.35' : ''
      el.querySelector('svg')!.style.rotate = `${v.heading}deg`
    }
  }, [map, vehicles, focus])
  useEffect(() => {
    const seen = trucks.current
    return () => {
      seen.forEach((m) => m.remove())
      seen.clear()
    }
  }, [map])

  // ---- Show the chosen trip, or everything ----
  const { left, right, bottom } = insets
  useEffect(() => {
    if (!map) return
    const b = new LngLatBounds().extend([origin.lng, origin.lat])
    for (const p of pins) if (!picked || p.route === picked) b.extend([p.lng, p.lat])
    const wide = map.getContainer().clientWidth > left + right + 200
    map.fitBounds(b, { padding: { top: bottom ? 100 : 40, bottom: bottom + 40, left: wide ? left + 40 : 30, right: wide ? right + 40 : 30 }, maxZoom: 12, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500 })
    // Edits must not move the map under the planner's hand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, picked, left, right, bottom, view])

  if (failed) return <p className="grid h-full place-items-center p-6 text-center text-muted">{t('This browser cannot draw the map. The list and the timeline show the same trips.')}</p>
  return <div ref={box} role="region" aria-label={t('Map of the trips. The trip list holds the same information.')} className="h-full w-full" style={{ '--map-end': `${right + 12}px`, '--map-bottom': `${bottom + 8}px` } as CSSProperties} />
}
