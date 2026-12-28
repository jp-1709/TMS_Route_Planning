import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Plus, SearchX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Warn } from '@/components/data/chips'
import { DataTable, type TableColumn } from '@/components/data/data-table'
import { EmptyState, ErrorState } from '@/components/data/states'
import { MultiFilter, Pagination } from '@/components/data/table-tools'
import { Page } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/form'
import { PLAN_STATUSES } from '@/domain/status'
import { t } from '@/i18n'
import { fmtDate, fmtInt, fmtPct } from '@/lib/format'
import { useSearchText } from '@/lib/hooks'
import type { PlanRow } from '@/services/models'
import { PlanBadge } from './plan-status'
import { boardQuery, plansQuery } from './queries'
import { toPlanQuery, type PlansSearch } from './search'

const rowId = (p: PlanRow) => p.name
const rowLabel = (p: PlanRow) => p.planName
const NO_CHOICE = {}

export function PlansPage({ search }: { search: PlansSearch }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const { data, error, refetch, isFetching, isPlaceholderData } = useQuery(plansQuery(toPlanQuery(search)))
  const latest = useRef(search)
  useEffect(() => {
    latest.current = search
  })
  const update = useCallback((patch: PlansSearch) => void navigate({ to: '/planning', search: { ...latest.current, page: undefined, ...patch }, replace: true }), [navigate])
  const [text, setText] = useSearchText(search.q ?? '', useCallback((q: string | undefined) => update({ q }), [update]))
  const open = useCallback((p: PlanRow) => void navigate({ to: '/planning/$planId', params: { planId: p.name } }), [navigate])
  const columns = useMemo<TableColumn<PlanRow>[]>(() => [
    {
      id: 'name', header: t('Plan'), width: 190, narrowWidth: 170, pin: 'start', sortable: true,
      cell: (p, { tabIndex }) => <Link to="/planning/$planId" params={{ planId: p.name }} tabIndex={tabIndex} onMouseEnter={() => void client.prefetchQuery(boardQuery(p.name))} className="truncate font-mono font-medium hover:underline">{p.planName}</Link>,
    },
    { id: 'date', header: t('Movement date'), width: 128, sortable: true, cell: (p) => fmtDate(p.movementDate) },
    { id: 'status', header: t('Status'), width: 126, priority: 1, sortable: true, cell: (p) => <PlanBadge status={p.status} /> },
    { id: 'jobs', header: t('Jobs assigned'), width: 150, priority: 2, sortable: true, cell: (p) => (p.assigned < p.selected ? <Warn>{t('{0} of {1}', fmtInt(p.assigned), fmtInt(p.selected))}</Warn> : t('{0} of {1}', fmtInt(p.assigned), fmtInt(p.selected))) },
    { id: 'trips', header: t('Trips'), width: 76, priority: 3, align: 'end', sortable: true, cell: (p) => p.trips },
    { id: 'volume', header: t('Avg volume'), width: 108, priority: 4, align: 'end', sortable: true, cell: (p) => fmtPct(p.volumeUtilization) },
    { id: 'weight', header: t('Avg weight'), width: 108, priority: 5, align: 'end', sortable: true, cell: (p) => fmtPct(p.weightUtilization) },
    { id: 'distance', header: t('Distance (km)'), width: 122, priority: 6, align: 'end', sortable: true, cell: (p) => fmtInt(Math.round(p.distanceKm)) },
    { id: 'by', header: t('Created by'), width: 160, priority: 7, grow: true, sortable: true, cell: (p) => <span className="truncate text-muted">{p.createdBy}</span> },
  ], [client])
  const filtered = !!(search.q || search.status)
  const clear = <Button onClick={() => update({ q: undefined, status: undefined })}>{t('Clear all filters')}</Button>
  const add = <Button asChild variant="primary"><Link to="/planning/new"><Plus /> {t('New plan')}</Link></Button>
  return (
    <Page title={t('Planning')} actions={add}>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <SearchInput data-page-search value={text} onValueChange={setText} label={t('Search plan name')} className="w-full sm:w-72" />
        <MultiFilter label={t('Status')} options={PLAN_STATUSES.map((s) => ({ value: s, label: t(s) }))} value={search.status ?? []} onChange={(v) => update({ status: v.length ? v : undefined })} />
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col border-t bg-surface">
        {error && !data ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
          <DataTable label={t('Plans')} columns={columns} rows={data?.rows} rowId={rowId} rowLabel={rowLabel} columnChoice={NO_CHOICE} sort={search.sort ?? '-date'} onSort={(sort) => update({ sort })} onOpen={open} total={data?.total} refreshing={isFetching && !!data} stale={isPlaceholderData}
            empty={<EmptyState icon={SearchX} title={filtered ? t('Nothing matches') : t('No plans yet')} text={filtered ? t('Try fewer filters.') : t('A plan puts the orders of one day on trucks.')} action={filtered ? clear : add} />} />
        )}
        {data && data.total > 50 && <Pagination page={search.page ?? 1} size={50} total={data.total} onPage={(page) => update({ page })} onSize={() => {}} />}
      </div>
    </Page>
  )
}
