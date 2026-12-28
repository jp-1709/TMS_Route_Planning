import { ChevronDown, ChevronLeft, ChevronRight, Columns3 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtInt } from '@/lib/format'
import { Button } from '../ui/button'
import { Checkbox, SearchInput, Select } from '../ui/form'
import { Menu, MenuCheck, MenuItem, MenuLabel, MenuSeparator, Popover } from '../ui/overlay'
import { fitColumns, type TableColumn } from './data-table'

export interface Option<V extends string = string> {
  value: V
  label: string
  /** Muted text after the label. */
  note?: string
  render?: ReactNode
}

export function FilterButton({ label, count, onClick, children, ...rest }: { label: string; count: number; onClick?: () => void; children?: ReactNode }) {
  return (
    <Button onClick={onClick} className={cn(count > 0 && 'border-primary-text bg-selected hover:bg-selected')} {...rest}>
      {children ?? label}
      {count > 0 && <span className="rounded-sm bg-primary px-1 text-xs text-on-primary">{count}</span>}
      <ChevronDown className="text-muted" />
    </Button>
  )
}

export function MultiFilter<V extends string>({ label, options, value, onChange }: { label: string; options: Option<V>[]; value: V[]; onChange: (v: V[]) => void }) {
  const [text, setText] = useState('')
  const list = useMemo(() => {
    const needle = text.trim().toLowerCase()
    return needle ? options.filter((o) => `${o.label} ${o.note ?? ''}`.toLowerCase().includes(needle)) : options
  }, [options, text])
  return (
    <Popover label={label} className="p-2" trigger={<FilterButton label={label} count={value.length} />}>
      {options.length > 8 && <SearchInput label={t('Search {0}', label.toLowerCase())} value={text} onValueChange={setText} className="mb-2" />}
      <div role="group" aria-label={label} className="max-h-72 overflow-y-auto">
        {list.map((o) => (
          <label key={o.value} className="flex min-h-8 items-center gap-2 rounded-sm px-2 hover:bg-hover pointer-coarse:min-h-11">
            <Checkbox checked={value.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value))} />
            {o.render ?? <span className="min-w-0 flex-1 truncate">{o.label}</span>}
            {o.note && <span className="text-xs text-muted">{o.note}</span>}
          </label>
        ))}
        {!list.length && <p className="px-2 py-3 text-muted">{t('Nothing matches.')}</p>}
      </div>
      {value.length > 0 && (
        <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => onChange([])}>{t('Clear')}</Button>
      )}
    </Popover>
  )
}

export function ColumnChooser<T>({ columns, choice, onChange, width }: {
  columns: TableColumn<T>[]
  choice: Record<string, boolean>
  onChange: (choice: Record<string, boolean>) => void
  width: number
}) {
  const shown = fitColumns(columns, choice, width)
  return (
    <Menu trigger={<Button><Columns3 /> <span className="max-md:sr-only">{t('Columns')}</span></Button>} className="max-h-[70dvh] overflow-y-auto">
      <MenuLabel>{t('Columns shown')}</MenuLabel>
      {columns.filter((c) => c.priority !== undefined).map((c) => (
        <MenuCheck key={c.id} checked={shown.has(c.id)} onCheckedChange={(on) => onChange({ ...choice, [c.id]: on === true })}>
          {c.header}
        </MenuCheck>
      ))}
      <MenuSeparator />
      <MenuItem disabled={!Object.keys(choice).length} onSelect={() => onChange({})}>{t('Fit to screen automatically')}</MenuItem>
    </Menu>
  )
}

export function Pagination({ page, size, total, onPage, onSize }: { page: number; size: number; total: number; onPage: (p: number) => void; onSize: (s: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size))
  const from = total ? (page - 1) * size + 1 : 0
  return (
    <nav aria-label={t('Pages')} className="flex h-12 shrink-0 items-center justify-between gap-3 border-t px-3 text-sm">
      <p className="text-muted" aria-live="polite">
        {t('{0} to {1} of {2}', fmtInt(from), fmtInt(Math.min(total, page * size)), fmtInt(total))}
      </p>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-muted max-sm:hidden">
          {t('Rows')}
          <Select className="h-8 w-20" value={size} onChange={(e) => onSize(Number(e.target.value))}>
            {[50, 100, 250, 500].map((n) => <option key={n}>{n}</option>)}
          </Select>
        </label>
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t('Previous page')}><ChevronLeft className="rtl:rotate-180" /></Button>
        <span className="text-muted">{t('{0} / {1}', page, pages)}</span>
        <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t('Next page')}><ChevronRight className="rtl:rotate-180" /></Button>
      </div>
    </nav>
  )
}
