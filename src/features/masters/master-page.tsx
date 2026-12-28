import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Pencil, Plus, SearchX } from 'lucide-react'
import { useCallback, useMemo, type ReactNode } from 'react'
import { DataTable, type TableColumn } from '@/components/data/data-table'
import { EmptyState, ErrorState } from '@/components/data/states'
import { ColumnChooser, MultiFilter, type Option } from '@/components/data/table-tools'
import { Page, type Section } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/form'
import { t, tn } from '@/i18n'
import { useSearchText, useWidth } from '@/lib/hooks'
import { getPref, setPrefs, usePref } from '@/lib/prefs'
import type { Resource } from '@/services/api'
import { MasterForm, type FieldDef, type MasterRecord } from './master-form'
import { masterQuery } from './queries'
import type { MasterSearch } from './search'

export interface MasterColumn<M> extends TableColumn<M> {
  /** Makes the column sortable. Blanks sort first, because they usually need attention. */
  value?: (row: M) => string | number | null | undefined
}
export interface MasterFilter<M> {
  id: string
  label: string
  options: (Option & { test: (row: M) => boolean })[]
}
export interface MasterConfig<M extends MasterRecord> {
  id: string
  title: string
  noun: string
  section: Section
  resource: Resource<M>
  columns: MasterColumn<M>[]
  fields: FieldDef<M>[]
  blank: Partial<M>
  filters?: MasterFilter<M>[]
  searchText: (row: M) => string
  searchLabel: string
  summary?: (draft: Partial<M>) => ReactNode
}

const NO_CHOICE: Record<string, boolean> = {}
const collator = new Intl.Collator('en', { numeric: true })
const nameOf = (r: MasterRecord) => r.name

export function MasterPage<M extends MasterRecord>({ config: c, search }: { config: MasterConfig<M>; search: MasterSearch }) {
  const navigate = useNavigate()
  const { data, error, refetch, isFetching } = useQuery(masterQuery(c.resource))
  const [areaRef, areaWidth] = useWidth<HTMLDivElement>()
  const choice = usePref('columns')[c.id] ?? NO_CHOICE
  const setChoice = (next: Record<string, boolean>) => setPrefs({ columns: { ...getPref('columns'), [c.id]: next } })
  const update = useCallback((patch: Partial<MasterSearch>) => void navigate({ to: '.', search: (s: MasterSearch) => ({ ...s, ...patch }), replace: true }), [navigate])
  const [text, setText] = useSearchText(search.q ?? '', useCallback((q: string | undefined) => update({ q }), [update]))
  const open = useCallback((r: M) => update({ open: r.name }), [update])
  const close = useCallback(() => update({ open: undefined, create: undefined }), [update])

  const rows = useMemo(() => {
    if (!data) return undefined
    const needle = search.q?.toLowerCase()
    const active = (c.filters ?? []).map((f) => f.options.filter((o) => search.f?.[f.id]?.includes(o.value))).filter((o) => o.length)
    const found = data.filter((r) => (!needle || c.searchText(r).toLowerCase().includes(needle)) && active.every((any) => any.some((o) => o.test(r))))
    const value = c.columns.find((x) => x.id === search.sort?.replace(/^-/, ''))?.value
    if (!value) return found
    const sign = search.sort!.startsWith('-') ? -1 : 1
    return found.sort((a, b) => {
      const [x, y] = [value(a) ?? '', value(b) ?? '']
      return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)))
    })
  }, [data, search.q, search.f, search.sort, c])

  const columns = useMemo<MasterColumn<M>[]>(() => [
    ...c.columns.map((x) => ({ ...x, sortable: !!x.value })),
    { id: 'actions', header: t('Actions'), width: 88, pin: 'end', cell: (r, { tabIndex }) => <Button size="sm" tabIndex={tabIndex} aria-label={t('Edit {0}', r.name)} onClick={() => open(r)}><Pencil className="size-3.5!" /> {t('Edit')}</Button> },
  ], [c.columns, open])
  const filtered = !!(search.q || search.f)
  const clear = () => update({ q: undefined, f: undefined })
  const record = search.open ? data?.find((r) => r.name === search.open) : undefined
  const addButton = <Button variant="primary" onClick={() => update({ create: true })}><Plus /> {t('Add {0}', t(c.noun))}</Button>

  return (
    <Page title={t(c.title)} section={c.section} actions={addButton}>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <SearchInput data-page-search value={text} onValueChange={setText} label={t(c.searchLabel)} className="w-full sm:w-72" />
        {c.filters?.map((f) => (
          <MultiFilter key={f.id} label={t(f.label)} options={f.options} value={search.f?.[f.id] ?? []} onChange={(v) => {
            const next = { ...search.f, [f.id]: v }
            if (!v.length) delete next[f.id]
            update({ f: Object.keys(next).length ? next : undefined })
          }} />
        ))}
        {filtered && <Button variant="ghost" onClick={clear}>{t('Clear all')}</Button>}
        <div className="ms-auto"><ColumnChooser columns={columns} choice={choice} onChange={setChoice} width={areaWidth} /></div>
      </div>
      <div ref={areaRef} className="relative flex min-h-0 flex-1 flex-col border-t bg-surface">
        {error && !data ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          <DataTable
            label={t(c.title)}
            columns={columns}
            rows={rows}
            rowId={nameOf}
            rowLabel={nameOf}
            columnChoice={choice}
            sort={search.sort}
            onSort={(sort) => update({ sort })}
            onOpen={open}
            openId={search.open}
            refreshing={isFetching && !!data}
            stale={false}
            empty={<EmptyState icon={SearchX} title={filtered ? t('Nothing matches') : t('Nothing here yet')} text={filtered ? t('Try fewer filters.') : t('Add the first record.')} action={filtered ? <Button onClick={clear}>{t('Clear all filters')}</Button> : addButton} />}
          />
        )}
        <p className="flex h-10 shrink-0 items-center border-t px-3 text-sm text-muted" aria-live="polite">{rows && tn('{0} record', '{0} records', rows.length)}</p>
      </div>
      {(record || search.create) && (
        <MasterForm key={record?.name ?? 'new'} resource={c.resource} noun={c.noun} fields={c.fields} record={search.create ? undefined : record} blank={c.blank} summary={c.summary} onClose={close} onSaved={close} />
      )}
    </Page>
  )
}
