import {
  columnPinningFeature, columnSizingFeature, columnVisibilityFeature, tableFeatures, useTable, type ColumnDef,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { useHotkeys, useWidth } from '@/lib/hooks'
import { Checkbox } from '../ui/form'
import { RefreshBar, Skeleton } from './states'
import { toggle, useIsSelected, useSelectionMap, type Selection } from './selection'

export interface TableColumn<T> {
  id: string
  /** Translated already. */
  header: string
  width: number
  /** Used on phones, where only the columns without a priority fit. */
  narrowWidth?: number
  /** 1 is most important. When space runs out the highest numbers go first. Omit for columns that never hide. */
  priority?: number
  align?: 'end'
  sortable?: boolean
  /** Shares leftover width. */
  grow?: boolean
  pin?: 'start' | 'end'
  cell: (row: T, ctx: CellContext) => ReactNode
}
export interface CellContext {
  /** 0 on the active row, -1 elsewhere, so Tab does not walk through every row. */
  tabIndex: 0 | -1
}

const ROW = 44
const SELECT_WIDTH = 40
const features = tableFeatures({ columnVisibilityFeature, columnPinningFeature, columnSizingFeature })
const NO_ROWS: never[] = []

/** Chosen columns stay. The others are added by priority while they fit, so nothing is cut off or scrolls by default. */
export function fitColumns<T>(columns: TableColumn<T>[], choice: Record<string, boolean>, width: number): Set<string> {
  const shown = new Set(columns.filter((c) => choice[c.id] ?? c.priority === undefined).map((c) => c.id))
  let used = columns.reduce((n, c) => n + (shown.has(c.id) ? c.width : 0), 0)
  for (const c of columns.filter((c) => c.priority !== undefined && choice[c.id] === undefined).sort((a, b) => a.priority! - b.priority!)) {
    if (used + c.width > width) break
    shown.add(c.id)
    used += c.width
  }
  return shown
}

export interface DataTableProps<T> {
  label: string
  columns: TableColumn<T>[]
  rows: T[] | undefined
  rowId: (row: T) => string
  rowLabel: (row: T) => string
  columnChoice: Record<string, boolean>
  sort?: string
  onSort: (sort: string | undefined) => void
  selection?: Selection<T>
  onOpen: (row: T) => void
  openId?: string
  /** Total across pages, for screen readers. */
  total?: number
  offset?: number
  refreshing: boolean
  /** Rows on screen belong to the previous query. */
  stale: boolean
  empty: ReactNode
  /** Extra single-key shortcuts on the active row, e.g. `m`. */
  rowKeys?: Record<string, (row: T) => void>
}

interface LayoutColumn<T> {
  col: TableColumn<T>
  style: CSSProperties
  pinned: false | 'start' | 'end'
  edge: boolean
}

export function DataTable<T extends object>(props: DataTableProps<T>) {
  const { rows, rowId, columnChoice, selection, onOpen, sort, onSort } = props
  const [scrollRef, width] = useWidth<HTMLDivElement>()
  const extra = selection ? SELECT_WIDTH : 0
  const narrow = width > 0 && width < 480
  const columns = useMemo(() => (narrow ? props.columns.map((c) => ({ ...c, width: c.narrowWidth ?? c.width })) : props.columns), [narrow, props.columns])

  const defs = useMemo<ColumnDef<typeof features, T>[]>(() => columns.map((c) => ({ id: c.id, header: c.header, size: c.width })), [columns])
  const shown = useMemo(() => fitColumns(columns, columnChoice, width - extra), [columns, columnChoice, width, extra])
  const state = useMemo(() => {
    const visible = columns.filter((c) => shown.has(c.id))
    const spare = Math.max(0, width - extra - visible.reduce((n, c) => n + c.width, 0))
    const growing = visible.filter((c) => c.grow)
    return {
      columnVisibility: Object.fromEntries(columns.map((c) => [c.id, shown.has(c.id)])),
      columnPinning: { start: columns.filter((c) => c.pin === 'start').map((c) => c.id), end: columns.filter((c) => c.pin === 'end').map((c) => c.id) },
      columnSizing: Object.fromEntries(growing.map((c) => [c.id, c.width + Math.floor(spare / growing.length)])),
    }
  }, [columns, shown, width, extra])
  const data = rows ?? (NO_ROWS as T[])
  const table = useTable({ features, columns: defs, data, state, getRowId: rowId })

  const layout = useMemo<LayoutColumn<T>[]>(() => {
    const list = [...table.getStartVisibleLeafColumns(), ...table.getCenterVisibleLeafColumns(), ...table.getEndVisibleLeafColumns()]
    return list.map((c, i) => {
      const pinned = c.getIsPinned()
      const style: CSSProperties = { width: c.getSize() }
      if (pinned === 'start') style.insetInlineStart = extra + c.getStart('start')
      if (pinned === 'end') style.insetInlineEnd = c.getAfter('end')
      return { col: columns.find((x) => x.id === c.id)!, style, pinned, edge: pinned === 'start' && list[i + 1]?.getIsPinned() !== 'start' }
    })
    // The table instance is stable. `state` is what changes its answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, state, columns, extra])
  const total = extra + layout.reduce((n, l) => n + (l.style.width as number), 0)

  const virtual = useVirtualizer({
    count: data.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    getItemKey: (i) => rowId(data[i]!),
    overscan: 8,
    scrollPaddingStart: 40,
  })

  // ---- Keyboard ------------------------------------------------------------
  const [active, setActive] = useState(-1)
  const lastRows = useRef(data)
  useEffect(() => {
    if (lastRows.current === data) return
    lastRows.current = data
    setActive((a) => Math.min(a, data.length - 1))
  }, [data])
  const move = (to: number) => {
    const next = Math.max(0, Math.min(data.length - 1, to))
    if (!data.length) return
    setActive(next)
    virtual.scrollToIndex(next)
    // With the drawer open, moving through rows moves the drawer too.
    if (props.openId) onOpen(data[next]!)
  }
  const onRow = (run: (row: T) => void) => () => {
    const row = data[active]
    if (row) run(row)
  }
  useHotkeys({
    j: () => move(active + 1),
    k: () => move(active - 1),
    x: onRow((r) => selection && toggle(selection, rowId(r), r)),
    ...Object.fromEntries(Object.entries(props.rowKeys ?? {}).map(([k, run]) => [k, (e: globalThis.KeyboardEvent) => {
      if (!data[active]) return
      e.preventDefault()
      run(data[active]!)
    }])),
  })
  const onGridKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    const page = Math.floor((scrollRef.current?.clientHeight ?? 400) / ROW) - 2
    const step: Record<string, () => void> = {
      ArrowDown: () => move(active + 1),
      ArrowUp: () => move(active - 1),
      PageDown: () => move(active + page),
      PageUp: () => move(active - page),
      Home: () => move(0),
      End: () => move(data.length - 1),
      Enter: onRow(onOpen),
      ' ': onRow((r) => selection && toggle(selection, rowId(r), r)),
    }
    const run = step[e.key]
    if (!run) return
    e.preventDefault()
    run()
  }

  const open = useCallback((row: T, index: number) => {
    setActive(index)
    onOpen(row)
  }, [onOpen])

  const nextSort = (id: string) => (sort === id ? `-${id}` : sort === `-${id}` ? undefined : id)
  const visibleRows = virtual.getVirtualItems()

  return (
    <div className="relative min-h-0 flex-1">
      <RefreshBar active={props.refreshing} />
      <div
        ref={scrollRef}
        role="grid"
        aria-label={props.label}
        aria-rowcount={(props.total ?? data.length) + 1}
        aria-multiselectable={selection ? true : undefined}
        aria-busy={props.refreshing || rows === undefined}
        aria-activedescendant={data[active] ? `row-${rowId(data[active])}` : undefined}
        tabIndex={0}
        onKeyDown={onGridKey}
        className="group/grid h-full overflow-auto -outline-offset-2"
      >
        <div role="row" aria-rowindex={1} className="sticky top-0 z-20 flex h-10 border-b bg-raised" style={{ minWidth: total }}>
          {selection && <SelectAll rows={data} rowId={rowId} selection={selection} />}
          {layout.map(({ col, style, pinned, edge }) => {
            const dir = sort === col.id ? 'asc' : sort === `-${col.id}` ? 'desc' : null
            return (
              <div
                key={col.id}
                role="columnheader"
                aria-sort={col.sortable ? (dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none') : undefined}
                style={style}
                className={cn('flex shrink-0 items-center px-3 text-xs font-medium text-muted', col.align && 'justify-end', pinned && 'sticky z-10 bg-raised', edge && 'border-e')}
              >
                {col.sortable ? (
                  <button type="button" onClick={() => onSort(nextSort(col.id))} className={cn('flex min-w-0 items-center gap-1 rounded-sm hover:text-text', dir && 'text-text')}>
                    <span className="truncate">{col.header}</span>
                    {dir === 'asc' && <ArrowUp aria-hidden className="size-3.5 shrink-0" />}
                    {dir === 'desc' && <ArrowDown aria-hidden className="size-3.5 shrink-0" />}
                  </button>
                ) : (
                  <span className="truncate">{col.header}</span>
                )}
              </div>
            )
          })}
        </div>
        {rows === undefined ? (
          <SkeletonRows layout={layout} selectable={!!selection} minWidth={total} />
        ) : !data.length ? (
          <div className="sticky start-0" style={{ width: width || undefined }}>{props.empty}</div>
        ) : (
          <div role="presentation" className={cn('relative transition-opacity duration-150', props.stale && 'opacity-55')} style={{ height: virtual.getTotalSize(), minWidth: total }}>
            {visibleRows.map((v) => (
              <MemoRow
                key={v.key}
                row={data[v.index]!}
                id={rowId(data[v.index]!)}
                index={v.index}
                rowNumber={(props.offset ?? 0) + v.index + 2}
                top={v.start}
                layout={layout as LayoutColumn<object>[]}
                active={active === v.index}
                open={props.openId === rowId(data[v.index]!)}
                selection={selection as Selection<object> | undefined}
                rowLabel={props.rowLabel as (row: object) => string}
                onOpen={open as (row: object, index: number) => void}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

interface RowProps {
  row: object
  id: string
  index: number
  rowNumber: number
  top: number
  layout: LayoutColumn<object>[]
  active: boolean
  open: boolean
  selection: Selection<object> | undefined
  rowLabel: (row: object) => string
  onOpen: (row: object, index: number) => void
}

const MemoRow = memo(function Row({ row, id, index, rowNumber, top, layout, active, open, selection, rowLabel, onOpen }: RowProps) {
  const ctx: CellContext = { tabIndex: active ? 0 : -1 }
  return (
    <RowShell id={id} rowNumber={rowNumber} top={top} active={active} open={open} selection={selection} onClick={() => onOpen(row, index)}>
      {selection && <SelectCell row={row} id={id} selection={selection} label={rowLabel(row)} tabIndex={ctx.tabIndex} />}
      {layout.map(({ col, style, pinned, edge }) => (
        <div key={col.id} role="gridcell" style={style} className={cn('flex min-w-0 shrink-0 items-center px-3 text-sm', col.align && 'justify-end', pinned && 'sticky z-10 bg-inherit', edge && 'border-e')}>
          {col.cell(row, ctx)}
        </div>
      ))}
    </RowShell>
  )
})

/** Reads its own selection flag, so ticking one row does not render the others. */
function RowShell({ id, rowNumber, top, active, open, selection, onClick, children }: {
  id: string
  rowNumber: number
  top: number
  active: boolean
  open: boolean
  selection: Selection<object> | undefined
  onClick: () => void
  children: ReactNode
}) {
  const selected = useIsSelected(selection ?? NO_SELECTION, id)
  return (
    <div
      id={`row-${id}`}
      role="row"
      aria-rowindex={rowNumber}
      aria-selected={selection ? selected : undefined}
      onClick={(e) => {
        // Clicks inside a portal (menus, popovers) bubble through React but not through the DOM.
        if (e.currentTarget.contains(e.target as Node) && !(e.target as Element).closest('button, a, input, label')) onClick()
      }}
      style={{ transform: `translateY(${top}px)`, height: ROW }}
      className={cn(
        'absolute inset-x-0 top-0 flex cursor-pointer border-b bg-surface hover:bg-hover',
        (selected || open) && 'bg-selected hover:bg-selected',
        active && 'after:pointer-events-none after:absolute after:inset-0 after:z-20 after:border after:border-primary-text',
      )}
    >
      {children}
    </div>
  )
}
const NO_SELECTION: Selection<object> = { get: () => EMPTY_MAP, set: () => {}, subscribe: () => () => {} }
const EMPTY_MAP: ReadonlyMap<string, object> = new Map()

function SelectCell({ row, id, selection, label, tabIndex }: { row: object; id: string; selection: Selection<object>; label: string; tabIndex: number }) {
  const checked = useIsSelected(selection, id)
  return (
    <div role="gridcell" className="sticky start-0 z-10 shrink-0 bg-inherit" style={{ width: SELECT_WIDTH }}>
      <label className="grid size-full place-items-center">
        <Checkbox checked={checked} tabIndex={tabIndex} onChange={() => toggle(selection, id, row)} aria-label={t('Select {0}', label)} />
      </label>
    </div>
  )
}

function SelectAll<T>({ rows, rowId, selection }: { rows: T[]; rowId: (r: T) => string; selection: Selection<T> }) {
  const map = useSelectionMap(selection)
  const count = rows.reduce((n, r) => n + (map.has(rowId(r)) ? 1 : 0), 0)
  const all = rows.length > 0 && count === rows.length
  return (
    <div role="columnheader" className="sticky start-0 z-10 shrink-0 bg-raised" style={{ width: SELECT_WIDTH }}>
      <label className="grid size-full place-items-center">
        <Checkbox
          aria-label={t('Select all rows on this page')}
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = count > 0 && !all
          }}
          onChange={() =>
            selection.set((m) => {
              const next = new Map(m)
              for (const r of rows) {
                if (all) next.delete(rowId(r))
                else next.set(rowId(r), r)
              }
              return next
            })
          }
        />
      </label>
    </div>
  )
}

function SkeletonRows<T>({ layout, selectable, minWidth }: { layout: LayoutColumn<T>[]; selectable: boolean; minWidth: number }) {
  return (
    <div role="presentation" style={{ minWidth }}>
      {Array.from({ length: 14 }, (_, i) => (
        <div key={i} className="flex items-center border-b" style={{ height: ROW }}>
          {selectable && <div className="grid shrink-0 place-items-center" style={{ width: SELECT_WIDTH }}><Skeleton className="size-4" /></div>}
          {layout.map(({ col, style }) => (
            <div key={col.id} className={cn('flex shrink-0 px-3', col.align && 'justify-end')} style={{ width: style.width }}>
              <Skeleton className={cn('h-3', col.align ? 'w-10' : i % 3 ? 'w-3/5' : 'w-4/5')} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
