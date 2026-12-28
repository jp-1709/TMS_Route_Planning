import { CatchBoundary } from '@tanstack/react-router'
import { Suspense, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { ErrorState, Skeleton } from '@/components/data/states'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { useWidth } from '@/lib/hooks'
import { createStore } from '@/lib/store'
import { Brand } from './brand'

/** While a map screen is open, the search bar and the navigation float over it. */
export const mapScreen = createStore(false)
/** Width of the floating navigation with its gaps, and of a side panel. */
export const RAIL = 100
export const PANEL = 348

/** Below this width there is no room to float anything: the map comes first and the panels follow it. */
const FLOATS = 768
/** The side panels both fit beside a map that is still worth looking at. */
const BOTH = 1140
/** Title, view switch and search share one row. */
const ONE_ROW = 1200

/** For a map screen that is still loading, so that the frame around it does not change twice. */
export const useFloatingShell = () =>
  useLayoutEffect(() => {
    mapScreen.set(true)
    return () => mapScreen.set(false)
  }, [])

export type Side = 'left' | 'right'
export function useMapPanels(dockHeight: number, preferred: Record<Side, boolean> = { left: true, right: true }) {
  const [root, width] = useWidth<HTMLElement>()
  const floating = width === 0 ? typeof innerWidth === 'undefined' || innerWidth >= FLOATS : width >= FLOATS
  const roomy = width === 0 || width >= BOTH
  const [chosen, setChosen] = useState<Partial<Record<Side, boolean>>>({})
  const open = { left: chosen.left ?? preferred.left, right: chosen.right ?? (preferred.right && roomy) }
  const toggle = (side: Side) => {
    const next = !open[side]
    // Without room for both, one panel makes way for the other.
    setChosen({ ...chosen, [side]: next, ...(next && !roomy && { [side === 'left' ? 'right' : 'left']: false }) })
  }
  const insets = useMemo(() => ({ left: floating ? RAIL + (open.left ? PANEL : 0) : 0, right: floating && open.right ? PANEL : 0, bottom: floating ? dockHeight : 0 }), [floating, open.left, open.right, dockHeight])
  return { root, floating, width, open, toggle, reset: () => setChosen({}), insets }
}
export type MapPanels = ReturnType<typeof useMapPanels>

export interface MapScreenProps {
  panels: MapPanels
  /** Breadcrumb, name and status. */
  title: ReactNode
  /** View switch and main action. */
  actions: ReactNode
  /** Left out on views without a map. */
  map?: ReactNode
  resetKey: string
  /** Screens with many actions need more width to keep them beside the title. */
  oneRowAt?: number
  /** Panels, from left to right. */
  children: ReactNode
  dock?: ReactNode
  /** On a phone: the map fills the screen, or stands above the panels. */
  phoneMap?: 'full' | 'top'
}

/** A map that fills the window, with everything else floating over it. */
export function MapScreen({ panels: { root, floating, width }, title, actions, map, resetKey, oneRowAt = ONE_ROW, children, dock, phoneMap = 'top' }: MapScreenProps) {
  const oneRow = width === 0 || width >= oneRowAt
  useFloatingShell()
  const drawn = map && (
    <CatchBoundary getResetKey={() => resetKey} errorComponent={({ error, reset }) => <ErrorState error={error} onRetry={reset} title={t('The map could not be loaded')} />}>
      <Suspense fallback={<Skeleton className="h-full w-full rounded-none!" />}>{map}</Suspense>
    </CatchBoundary>
  )
  if (!floating)
    return (
      <main id="main" ref={root} className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col gap-2 p-2', phoneMap === 'top' ? 'overflow-y-auto' : 'overflow-hidden')}>
        <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border bg-surface p-2"><div className="min-w-0 flex-1">{title}</div>{actions}</div>
        {drawn && <div className={cn('isolate overflow-hidden rounded-lg border', phoneMap === 'top' ? 'h-[46dvh] shrink-0' : 'min-h-0 flex-1')}>{drawn}</div>}
        <div className={cn('flex flex-col gap-2', phoneMap === 'top' ? 'shrink-0' : !drawn && 'min-h-0 flex-1')}>{children}</div>
        {dock}
      </main>
    )
  return (
    <main id="main" ref={root} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      {drawn && <div className="absolute inset-0 isolate">{drawn}</div>}
      <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 p-2">
        <div className="flex h-13 shrink-0 items-stretch gap-2 pe-(--cluster)">
          <div className="map-panel pointer-events-auto flex min-w-0 items-center gap-3 px-3"><Brand short />{title}</div>
          {oneRow && <div className="map-panel pointer-events-auto mx-auto flex shrink-0 items-center gap-2 px-2">{actions}</div>}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2" style={{ paddingInlineStart: RAIL - 8 }}>
          {!oneRow && <div className="map-panel pointer-events-auto flex h-13 max-w-full shrink-0 items-center gap-2 self-start overflow-x-auto px-2">{actions}</div>}
          {children}
          {dock}
        </div>
      </div>
    </main>
  )
}

/** Buttons that show the same facts another way. */
export function ViewSwitch<V extends string>({ views, value, onChange }: { views: readonly (readonly [value: V, label: string, count?: number])[]; value: V; onChange: (v: V) => void }) {
  return (
    <div role="group" aria-label={t('View')} className="flex shrink-0 gap-0.5">
      {views.map(([v, label, count]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className="h-9 rounded-md px-3 text-sm font-medium text-muted hover:bg-hover hover:text-text aria-pressed:bg-primary aria-pressed:text-on-primary pointer-coarse:h-11">
          {label}{count !== undefined && <span className="ms-1.5 text-xs opacity-80">{count}</span>}
        </button>
      ))}
    </div>
  )
}
