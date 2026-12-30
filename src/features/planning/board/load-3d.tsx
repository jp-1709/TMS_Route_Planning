import { useQueries, useQuery } from '@tanstack/react-query'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { ErrorState, Skeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import { pack, truckSpace, type Carton, type Placed } from '@/domain/loading'
import type { RouteStop, Truck } from '@/domain/planning'
import { masterQuery } from '@/features/masters/queries'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtInt } from '@/lib/format'
import { api } from '@/services/api'
import { keys, STALE } from '@/services/queryKeys'

const COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#9333ea', '#ea580c', '#0d9488', '#4f46e5']
const colour = (stop: number) => COLORS[(stop - 1) % COLORS.length]!
/** More boxes than this would make the picture slow. */
const MOST = 3000

interface Box extends Carton {
  name: string
  description: string
}

/** 3D picture of the load: what stands where, and in which order it goes in. */
export default function Load3D({ truck, stops, title, onClose }: { truck: Truck; stops: RouteStop[]; title: string; onClose: () => void }) {
  const vehicles = useQuery(masterQuery(api.resources.vehicles))
  const items = useQuery({ queryKey: ['load', 'items'], queryFn: () => api.items.all({ page: 1, size: 500 }), staleTime: STALE.masters })
  const ids = stops.flatMap((s) => s.jobs)
  const orders = useQueries({ queries: ids.map((id) => ({ queryKey: keys.orders.detail(id), queryFn: ({ signal }: { signal: AbortSignal }) => api.orders.get(id, signal), staleTime: STALE.orders })) })
  const error = items.error ?? vehicles.error ?? orders.find((o) => o.error)?.error
  const ready = !!items.data && !!vehicles.data && orders.every((o) => o.data)
  return (
    <Dialog open onOpenChange={onClose} title={t('3D load plan, {0}', title)} description={t('The last delivery is loaded first, so each stop is at the door when the truck gets there.')} className="max-w-5xl">
      {error ? <ErrorState error={error} /> : !ready ? <Skeleton className="h-96 rounded-lg!" />
        : <Scene truck={truck} stops={stops} vehicle={vehicles.data!.find((v) => v.name === truck.id)} items={items.data!} orders={orders.map((o) => o.data!)} />}
    </Dialog>
  )
}

type Item = Awaited<ReturnType<typeof api.items.all>>[number]
type Order = Awaited<ReturnType<typeof api.orders.get>>
type Vehicle = Awaited<ReturnType<typeof api.resources.vehicles.list>>[number]

function Scene({ truck, stops, vehicle, items, orders }: { truck: Truck; stops: RouteStop[]; vehicle: Vehicle | undefined; items: Item[]; orders: Order[] }) {
  const { space, placed, left, unsized, cut, used } = useMemo(() => {
    const space = truckSpace(vehicle ?? {}, truck.cbm)
    const size = new Map(items.map((i) => [i.code, i]))
    const byId = new Map(orders.map((o) => [o.id, o]))
    const boxes: Box[] = []
    let unsized = 0
    let cut = 0
    // From the last stop, so that anything cut off belongs to the boxes loaded last.
    stops.map((s, i) => [s, i] as const).reverse().forEach(([s, i]) => {
      for (const id of s.jobs) for (const line of byId.get(id)?.items ?? []) {
        const item = size.get(line.itemCode)
        // Without sizes, a cube of the line's volume stands in.
        const side = line.unitCbm ? Math.cbrt(line.unitCbm) * 100 : 0
        const [l, w, h] = item?.lengthCm && item.widthCm && item.heightCm ? [item.lengthCm, item.widthCm, item.heightCm] : [side, side, side]
        const qty = Math.ceil(line.qty)
        if (!l) unsized += qty
        else for (let n = 0; n < qty; n++) {
          if (boxes.length >= MOST) cut++
          else boxes.push({ stop: i + 1, code: line.itemCode, name: s.name, description: line.description, l, w, h })
        }
      }
    })
    const { placed, left } = pack(space, boxes)
    const used = placed.reduce((n, b) => n + b.l * b.w * b.h, 0) / (space.length * space.width * space.height)
    return { space, placed, left, unsized, cut, used }
  }, [truck, stops, vehicle, items, orders])

  const [shown, setShown] = useState(placed.length)
  const [playing, setPlaying] = useState(false)
  const [turn, setTurn] = useState({ x: 62, z: -30 })
  const [only, setOnly] = useState<number | null>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const step = Math.max(1, Math.ceil(placed.length / 120))
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setShown((n) => Math.min(placed.length, n + step)), 60)
    return () => clearInterval(timer)
  }, [playing, placed.length, step])
  if (playing && shown >= placed.length) setPlaying(false)

  // One centimetre of truck in screen pixels, so that the longest truck still fits.
  const k = 350 / Math.max(space.length, 1)
  const move = (e: PointerEvent) => {
    if (!drag.current) return
    const dx = e.clientX - drag.current.x
    const dy = e.clientY - drag.current.y
    drag.current = { x: e.clientX, y: e.clientY }
    setTurn((r) => ({ x: Math.min(90, Math.max(0, r.x - dy / 3)), z: r.z + dx / 3 }))
  }
  const angle = (turn.z * Math.PI) / 180
  const counts = stops.map((_, i) => placed.filter((b) => b.carton.stop === i + 1).length)
  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_15rem]">
      <div>
        <style>{'@keyframes load-in{from{opacity:0;translate:0 0 60px}to{opacity:1;translate:0 0 0}}'}</style>
        <div
          role="img" aria-label={t('{0} boxes in the truck, {1}% of its space used', placed.length, Math.round(used * 100))}
          onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={move} onPointerUp={() => (drag.current = null)}
          className="relative h-104 cursor-grab touch-none overflow-hidden rounded-lg border bg-track select-none" style={{ perspective: 1800 }}
        >
          <div className="absolute top-1/2 left-1/2" style={{ transformStyle: 'preserve-3d', transform: `rotateX(${turn.x}deg) rotateZ(${turn.z}deg)` }}>
            <div style={{ transformStyle: 'preserve-3d', transform: `translate3d(${(-space.length * k) / 2}px, ${(-space.width * k) / 2}px, ${(-space.height * k) / 2}px)` }}>
              <Floor l={space.length * k} w={space.width * k} h={space.height * k} />
              {placed.slice(0, shown).map((b, i) => <Cuboid key={i} b={b} k={k} dim={only !== null && b.carton.stop !== only} fresh={playing} near={Math.cos(angle) >= 0} door={Math.sin(angle) >= 0} />)}
            </div>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" onClick={() => { if (!playing && shown >= placed.length) setShown(0); setPlaying(!playing) }}>{playing ? <><Pause aria-hidden className="size-4" /> {t('Pause')}</> : <><Play aria-hidden className="size-4" /> {t('Play loading')}</>}</Button>
          <input type="range" min={0} max={placed.length} value={shown} onChange={(e) => { setPlaying(false); setShown(Number(e.target.value)) }} aria-label={t('Boxes loaded')} className="min-w-0 flex-1" />
          <span className="text-sm whitespace-nowrap">{t('{0} of {1}', fmtInt(shown), fmtInt(placed.length))}</span>
          <Button size="sm" variant="ghost" aria-label={t('Reset the view')} onClick={() => setTurn({ x: 62, z: -30 })}><RotateCcw aria-hidden className="size-4" /></Button>
        </div>
        <p className="mt-1 text-xs text-muted">{t('Drag to turn. The cab is at the dashed wall, the door at the open end.')}</p>
      </div>
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{t('{0}% of the space used', Math.round(used * 100))}</p>
        {space.assumed && <p className="mt-1 text-xs text-warning">{t('This truck has no sizes recorded, so a usual body of the same volume is shown.')}</p>}
        {left.length > 0 && <p className="mt-1 text-xs text-danger">{t('{0} boxes do not fit', left.length)}</p>}
        {unsized > 0 && <p className="mt-1 text-xs text-warning">{t('{0} boxes have no size and are not shown', unsized)}</p>}
        {cut > 0 && <p className="mt-1 text-xs text-warning">{t('{0} more boxes are not drawn', cut)}</p>}
        <p className="mt-3 mb-1 text-xs text-muted">{t('Loading order. Choose a stop to highlight it.')}</p>
        <ol className="grid max-h-80 grid-cols-1 gap-1 overflow-x-hidden overflow-y-auto">
          {stops.map((s, i) => ({ s, i })).reverse().map(({ s, i }) => (
            <li key={s.outlet}>
              <button type="button" aria-pressed={only === i + 1} onClick={() => setOnly(only === i + 1 ? null : i + 1)} className="flex w-full items-center gap-2 rounded-md border px-2 py-1 text-start aria-pressed:border-primary-text">
                <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ background: colour(i + 1) }} />
                <span className="min-w-0 flex-1 truncate">{t('Stop {0}', i + 1)}, {s.name}</span>
                <span className="text-muted">{fmtInt(counts[i]!)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

/** The truck bed, its cab wall and the outline of the box. */
function Floor({ l, w, h }: { l: number; w: number; h: number }) {
  const face = 'absolute top-0 left-0 origin-top-left border'
  return (
    <>
      <div className={`${face} border-line-strong bg-surface`} style={{ width: l, height: w }} />
      <div className={`${face} border-dashed border-line-strong`} style={{ width: h, height: w, transform: 'rotateY(-90deg)' }} />
      <div className={`${face} border-line-strong`} style={{ width: l, height: h, transform: 'rotateX(90deg)' }} />
    </>
  )
}

function Cuboid({ b, k, dim, fresh, near, door }: { b: Placed<Box>; k: number; dim: boolean; fresh: boolean; near: boolean; door: boolean }) {
  const [l, w, h] = [b.l * k, b.w * k, b.h * k]
  const color = colour(b.carton.stop)
  // Shades are mixed into the colour: a filter would give every face its own layer, and thousands of them do not draw.
  const face = (width: number, height: number, transform: string, shade: string) => (
    <div className="absolute top-0 left-0 origin-top-left border border-black/35" style={{ width, height, transform, background: shade === '0' ? color : `color-mix(in srgb, ${color}, ${shade})` }} />
  )
  return (
    <div title={`${t('Stop {0}', b.carton.stop)}, ${b.carton.name}: ${b.carton.code} ${b.carton.description}`} className={cn('absolute top-0 left-0', fresh && 'animate-[load-in_250ms_ease-out]')} style={{ transformStyle: 'preserve-3d', transform: `translate3d(${b.x * k}px, ${b.y * k}px, ${b.z * k}px)`, opacity: dim ? 0.12 : 1 }}>
      {/* Only the faces turned to the viewer, which is half the work for the browser. */}
      {face(l, w, `translateZ(${h}px)`, 'white 15%')}
      {face(l, h, near ? `translateY(${w}px) rotateX(90deg)` : 'rotateX(90deg)', 'black 15%')}
      {face(h, w, door ? `translateX(${l}px) rotateY(-90deg)` : 'rotateY(-90deg)', 'black 30%')}
    </div>
  )
}
