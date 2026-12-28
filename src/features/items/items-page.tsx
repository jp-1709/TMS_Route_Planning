import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Download, Package, Pencil, Plus, TriangleAlert, Upload } from 'lucide-react'
import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react'
import { CargoChip } from '@/components/data/chips'
import { DataTable, type TableColumn } from '@/components/data/data-table'
import { runExport } from '@/components/data/run-export'
import { EmptyState, ErrorState } from '@/components/data/states'
import { ColumnChooser, MultiFilter, Pagination } from '@/components/data/table-tools'
import { Page } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { SearchInput, Select } from '@/components/ui/form'
import { Dialog } from '@/components/ui/overlay'
import { t } from '@/i18n'
import { fmtDate, EMPTY } from '@/lib/format'
import { useSearchText, useWidth } from '@/lib/hooks'
import { getPref, setPrefs, usePref } from '@/lib/prefs'
import { api, conflictItem } from '@/services/api'
import type { ItemRow } from '@/services/models'
import { CARGO_TYPES } from '@/services/types'
import { SavedViews } from '../saved-views'
import { ITEM_EXPORT } from './export'
import { EDITABLE, FIELD_LABEL, InlineNumber, type EditableField } from './inline-number'
import { ISSUE_TEXT, itemsQuery, PACKAGING_TYPES, refreshItems, useItemUpdate, type ItemConflict } from './queries'
import { clearedItemFilters, hasItemFilters, toItemQuery, type ItemsSearch } from './search'

const ItemDrawer = lazy(() => import('./item-form'))
const UploadDialog = lazy(() => import('./upload-dialog'))

const NO_CHOICE: Record<string, boolean> = {}
const rowId = (i: ItemRow) => i.id
const rowLabel = (i: ItemRow) => t('item {0}', i.code)
const orNone = <V,>(v: V[]) => (v.length ? v : undefined)

export function ItemsPage({ search }: { search: ItemsSearch }) {
  const navigate = useNavigate({ from: '/masters/items' })
  const client = useQueryClient()
  const query = useMemo(() => toItemQuery(search), [search])
  const list = useQuery(itemsQuery(query))
  const page = list.data
  const [conflict, setConflict] = useState<ItemConflict | null>(null)
  const [uploading, setUploading] = useState(false)
  const choice = usePref('columns').items ?? NO_CHOICE
  const setChoice = (items: Record<string, boolean>) => setPrefs({ columns: { ...getPref('columns'), items } })
  const [areaRef, areaWidth] = useWidth<HTMLDivElement>()

  const update = useCallback(
    (patch: Partial<ItemsSearch>, keepPage = false) => void navigate({ search: (s) => ({ ...s, ...(keepPage ? {} : { page: undefined }), ...patch }), replace: true }),
    [navigate],
  )
  const [text, setText] = useSearchText(search.q ?? '', useCallback((q: string | undefined) => update({ q }), [update]))
  const open = useCallback((i: ItemRow) => update({ open: i.id }, true), [update])

  const { mutate } = useItemUpdate(setConflict)
  const rows = useRef(page?.rows)
  rows.current = page?.rows
  // Reads the row at save time, so it carries the timestamp of the previous save.
  const save = useCallback((id: string, field: EditableField, value: number) => {
    const row = rows.current?.find((r) => r.id === id)
    if (row) mutate({ row, patch: { [field]: value } })
  }, [mutate])

  const columns = useMemo<TableColumn<ItemRow>[]>(() => {
    const number = (field: EditableField, id: string, header: string, priority: number): TableColumn<ItemRow> => ({
      id, header, width: 96, priority, align: 'end', sortable: true,
      cell: (i, { tabIndex }) => <InlineNumber id={i.id} code={i.code} field={field} value={i[field]} tabIndex={tabIndex} onSave={save} />,
    })
    return [
      { id: 'code', header: t('Item Number'), width: 124, sortable: true, pin: 'start', cell: (i) => <span className="font-mono font-medium">{i.code}</span> },
      { id: 'description', header: t('Description'), width: 220, narrowWidth: 140, sortable: true, grow: true, cell: (i) => <span className="truncate" title={i.description}>{i.description}</span> },
      { id: 'packaging', header: t('Packaging Type'), width: 132, priority: 7, sortable: true, cell: (i) => t(i.packagingType) },
      number('lengthCm', 'length', t('Length, cm'), 3),
      number('widthCm', 'width', t('Width, cm'), 4),
      number('heightCm', 'height', t('Height, cm'), 5),
      number('weightKg', 'weight', t('Weight, kg'), 2),
      {
        id: 'cbm', header: t('CBM per unit'), width: 124, priority: 6, align: 'end', sortable: true,
        cell: (i) =>
          i.issues.length ? (
            <span className="inline-flex items-center gap-1.5 text-warning" title={i.issues.map((x) => t(ISSUE_TEXT[x])).join('. ')}>
              <TriangleAlert aria-hidden className="size-3.5" />
              <span className="sr-only">{i.issues.map((x) => t(ISSUE_TEXT[x])).join('. ')}</span>
              {i.cbm === null ? EMPTY : i.cbm.toFixed(4)}
            </span>
          ) : i.cbm!.toFixed(4),
      },
      { id: 'cargo', header: t('Cargo Type'), width: 122, priority: 1, sortable: true, cell: (i) => <CargoChip type={i.cargoType} /> },
      { id: 'modified', header: t('Updated'), width: 116, priority: 8, sortable: true, cell: (i) => <span className="text-muted">{i.modified ? fmtDate(i.modified) : EMPTY}</span> },
      { id: 'actions', header: t('Actions'), width: 88, pin: 'end', cell: (i, { tabIndex }) => <Button size="sm" tabIndex={tabIndex} aria-label={t('Edit item {0}', i.code)} onClick={() => open(i)}><Pencil className="size-3.5!" /> {t('Edit')}</Button> },
    ]
  }, [save, open])

  return (
    <Page
      title={t('Item Master')}
      section="masters"
      actions={
        <>
          <Button onClick={() => setUploading(true)}><Upload /> {t('Upload')}</Button>
          <Button disabled={!page?.total} onClick={() => void runExport(ITEM_EXPORT, () => api.items.all(query))}><Download /> {t('Export')}</Button>
          <Button variant="primary" onClick={() => update({ create: true }, true)}><Plus /> {t('Item')}</Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <SearchInput data-page-search value={text} onValueChange={setText} label={t('Search item number or description')} className="w-full sm:w-80" />
        <MultiFilter label={t('Cargo')} options={CARGO_TYPES.map((c) => ({ value: c, label: t(c), render: <CargoChip type={c} /> }))} value={search.cargo ?? []} onChange={(v) => update({ cargo: orNone(v) })} />
        <MultiFilter label={t('Packaging')} options={PACKAGING_TYPES.map((value) => ({ value, label: t(value) }))} value={search.packaging ?? []} onChange={(v) => update({ packaging: orNone(v) })} />
        <Select aria-label={t('Missing data')} className="w-auto" value={search.missing ?? ''} onChange={(e) => update({ missing: (e.target.value || undefined) as ItemsSearch['missing'] })}>
          <option value="">{t('All items')}</option>
          <option value="size">{t('Size missing')}</option>
          <option value="weight">{t('Weight missing')}</option>
        </Select>
        {hasItemFilters(search) && <Button variant="ghost" onClick={() => update(clearedItemFilters)}>{t('Clear all')}</Button>}
        <div className="ms-auto flex gap-2">
          <SavedViews
            screen="items"
            current={() => ({ search: { ...search, open: undefined, create: undefined, page: undefined }, columns: choice })}
            onApply={(v: { search: ItemsSearch; columns: Record<string, boolean> }) => {
              setChoice(v.columns)
              void navigate({ search: v.search })
            }}
          />
          <ColumnChooser columns={columns} choice={choice} onChange={setChoice} width={areaWidth} />
        </div>
      </div>
      <div ref={areaRef} className="relative flex min-h-0 flex-1 flex-col border-t bg-surface">
        {list.error && !page ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <DataTable
            label={t('Item Master')}
            columns={columns}
            rows={page?.rows}
            rowId={rowId}
            rowLabel={rowLabel}
            columnChoice={choice}
            sort={search.sort}
            onSort={(sort) => update({ sort })}
            onOpen={open}
            openId={search.open}
            total={page?.total}
            offset={(query.page - 1) * query.size}
            refreshing={list.isFetching && !!page}
            stale={list.isPlaceholderData}
            rowKeys={{ e: (i) => document.querySelector<HTMLElement>(`[data-edit^="${CSS.escape(i.id)}:"]`)?.click() }}
            empty={
              <EmptyState
                icon={Package}
                title={t('No items match')}
                text={hasItemFilters(search) ? t('Try fewer filters.') : t('Upload your item list or add the first item.')}
                action={hasItemFilters(search) ? <Button onClick={() => update(clearedItemFilters)}>{t('Clear all filters')}</Button> : <Button onClick={() => setUploading(true)}>{t('Upload')}</Button>}
              />
            }
          />
        )}
        <Pagination page={query.page} size={query.size} total={page?.total ?? 0} onPage={(p) => update({ page: p === 1 ? undefined : p }, true)} onSize={(n) => update({ size: n === 50 ? undefined : n })} />
      </div>
      <Suspense>
        {(search.open || search.create) && (
          <ItemDrawer
            key={search.open ?? 'new'}
            id={search.create ? undefined : search.open}
            onClose={() => update({ open: undefined, create: undefined }, true)}
            onSaved={() => update({ open: undefined, create: undefined }, true)}
            onConflict={(c) => {
              update({ open: undefined }, true)
              setConflict(c)
            }}
          />
        )}
        {uploading && <UploadDialog onClose={() => setUploading(false)} />}
      </Suspense>
      {conflict && (
        <Conflict
          {...conflict}
          onClose={() => {
            setConflict(null)
            void refreshItems(client)
          }}
          onRetry={(current) => {
            setConflict(null)
            mutate({ row: current, patch: conflict.patch })
          }}
        />
      )}
    </Page>
  )
}

const TEXT_FIELDS = [['description', 'Description'], ['packagingType', 'Packaging Type'], ['cargoType', 'Cargo Type']] as const

function Conflict({ error, mine, patch, onClose, onRetry }: ItemConflict & { onClose: () => void; onRetry: (current: ItemRow) => void }) {
  const current = conflictItem(error.current)
  const fields = [...EDITABLE.map((f) => [f, FIELD_LABEL[f]] as const), ...TEXT_FIELDS]
  const show = (v: string | number | null | undefined) => (v === null || v === undefined ? EMPTY : String(v))
  const changed = fields.filter(([f]) => patch[f] !== undefined || (current && current[f] !== mine[f]))
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t('Item {0} changed while you were editing', mine.code)}
      description={t('Nothing was overwritten. Compare the values and choose.')}
      footer={<><Button variant="primary" onClick={onClose}>{t('Load the latest version')}</Button>{current && <Button onClick={() => onRetry(current)}>{t('Save my change on top')}</Button>}</>}
    >
      <table className="w-full text-sm">
        <thead><tr className="border-b text-xs text-muted [&>th]:py-1.5 [&>th]:text-start [&>th]:font-medium"><th>{t('Field')}</th><th>{t('You saw')}</th><th>{t('Now')}</th><th>{t('Your change')}</th></tr></thead>
        <tbody>
          {changed.map(([f, label]) => (
            <tr key={f} className="border-b [&>td]:py-2">
              <td className="text-muted">{t(label)}</td>
              <td>{show(mine[f])}</td>
              <td className={current && current[f] !== mine[f] ? 'font-semibold text-warning' : ''}>{show(current?.[f])}</td>
              <td className="font-semibold">{patch[f] === undefined ? '' : show(patch[f])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  )
}
