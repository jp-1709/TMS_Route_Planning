import { CircleCheck } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { DataTable, type TableColumn } from '@/components/data/data-table'
import { EmptyState } from '@/components/data/states'
import { FIELD_INFO, hasError, ISSUE_LABEL, issueKey, WARNINGS, type ImportField, type ImportLine, type Issue } from '@/domain/order-import'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { useStore } from '@/lib/store'
import { editLines, importStore, type ImportState } from './session'

interface GridRow {
  line: ImportLine
  issues: Issue[]
}
const NO_ISSUES: Issue[] = []
const NO_CHOICE = {}
const rowId = (r: GridRow) => String(r.line.row)
const rowLabel = (r: GridRow) => t('Row {0}', r.line.row)
/** Puts the cursor in the first cell with a problem. */
const focusRow = (r: GridRow) => {
  const row = document.getElementById(`row-${r.line.row}`)
  ;(row?.querySelector<HTMLInputElement>('input[aria-invalid]') ?? row?.querySelector('input'))?.focus()
}

function EditCell({ row, field, value, issue, tabIndex }: { row: number; field: ImportField; value: string; issue?: Issue; tabIndex: number }) {
  const [draft, setDraft] = useState<string>()
  const cancelled = useRef(false)
  const error = issue && !WARNINGS.has(issue.code)
  return (
    <input
      value={draft ?? value}
      tabIndex={tabIndex}
      aria-label={t('{0}, row {1}', t(FIELD_INFO[field].label), row)}
      aria-invalid={error || undefined}
      title={issue ? t(ISSUE_LABEL[issue.code]) : undefined}
      onFocus={(e) => {
        cancelled.current = false
        e.target.select()
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const next = draft?.trim()
        if (!cancelled.current && next !== undefined && next !== value) void editLines([row], field, next)
        setDraft(undefined)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return
        e.stopPropagation()
        cancelled.current = e.key === 'Escape'
        const grid = e.currentTarget.closest<HTMLElement>('[role=grid]')
        e.currentTarget.blur()
        grid?.focus()
      }}
      className={cn('-mx-2 h-8 w-[calc(100%+1rem)] min-w-0 rounded-sm border border-transparent bg-transparent px-2 hover:border-line-strong focus:border-primary-text focus:bg-bg', issue && (error ? 'border-danger text-danger' : 'border-warning'), field !== 'remarks' && 'font-mono text-xs')}
    />
  )
}

const SHOWN: [ImportField, number, number | undefined][] = [
  ['reference', 148, undefined], ['outlet', 100, undefined], ['date', 120, 1], ['item', 124, undefined], ['qty', 76, undefined], ['category', 120, 3], ['destination', 160, 4], ['weight', 86, 5], ['length', 86, 6], ['width', 86, 7],
]

export type RowFilter = 'all' | 'problems' | (string & {})

export function ErrorGrid({ filter }: { filter: RowFilter }) {
  const lines = useStore(importStore, (s: ImportState) => s.lines)
  const result = useStore(importStore, (s: ImportState) => s.result)
  const version = useStore(importStore, (s: ImportState) => s.version)
  // Rows are picked when the filter changes, not on each edit. A corrected row stays in place instead of jumping away.
  const picked = useMemo(() => {
    const { lines, result } = importStore.get()
    if (filter === 'all') return null
    const matches = (l: ImportLine) => {
      const found = result?.issues.get(l.row)
      return !!found && (filter === 'problems' ? hasError(found) : found.some((i) => issueKey(i, l) === filter))
    }
    return new Set(lines.filter(matches).map((l) => l.row))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, version])
  const rows = useMemo<GridRow[]>(
    () => lines.filter((l) => !picked || picked.has(l.row)).map((line) => ({ line, issues: result?.issues.get(line.row) ?? NO_ISSUES })),
    [lines, result, picked],
  )
  const columns = useMemo<TableColumn<GridRow>[]>(() => [
    { id: 'row', header: t('Row'), width: 60, pin: 'start', cell: (r) => <span className="text-muted">{r.line.row}</span> },
    ...SHOWN.map(([field, width, priority]): TableColumn<GridRow> => ({
      id: field, header: t(FIELD_INFO[field].label), width, priority,
      cell: (r, { tabIndex }) => <EditCell row={r.line.row} field={field} value={r.line.values[field]} issue={r.issues.find((i) => i.field === field)} tabIndex={tabIndex} />,
    })),
    {
      id: 'problem', header: t('Problem'), width: 250, priority: 2, grow: true,
      cell: ({ issues }) => (issues.length ? <span className={cn('truncate', hasError(issues) ? 'text-danger' : 'text-warning')} title={issues.map((i) => t(ISSUE_LABEL[i.code])).join('. ')}>{issues.map((i) => t(ISSUE_LABEL[i.code])).join('. ')}</span> : <span className="inline-flex items-center gap-1 text-success"><CircleCheck aria-hidden className="size-3.5" />{t('Ready')}</span>),
    },
  ], [])
  return (
    <DataTable
      label={t('Lines of the file')}
      columns={columns}
      rows={rows}
      rowId={rowId}
      rowLabel={rowLabel}
      columnChoice={NO_CHOICE}
      onSort={() => {}}
      onOpen={focusRow}
      refreshing={false}
      stale={false}
      empty={<EmptyState icon={CircleCheck} title={t('No problems left')} text={t('Every line in this view is ready to import.')} />}
    />
  )
}
