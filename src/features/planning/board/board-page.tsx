import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { ErrorState, Skeleton } from '@/components/data/states'
import { useFloatingShell } from '@/components/shell/map-screen'
import { Page } from '@/components/shell/page'
import { t } from '@/i18n'
import { boardQuery } from '../queries'
import type { View } from './board'

const Board = lazy(() => import('./board'))
function Loading() {
  useFloatingShell()
  return (
  <main id="main" aria-busy className="flex min-w-0 flex-1 flex-col gap-2 p-2 md:ps-25">
    <Skeleton className="h-13 w-80 rounded-lg!" />
    <div className="flex min-h-0 flex-1 gap-2"><Skeleton className="w-92 rounded-lg!" /><div className="flex-1" /><Skeleton className="w-80 rounded-lg! max-lg:hidden" /></div>
    <Skeleton className="h-14 rounded-lg!" />
  </main>
  )
}

export function BoardPage({ id, view, onView }: { id: string; view: View; onView: (v: View) => void }) {
  const { data, error, refetch } = useQuery(boardQuery(id))
  if (error && !data) return <Page title={t('Plan')}><ErrorState error={error} onRetry={() => void refetch()} /></Page>
  if (!data) return <Loading />
  return <Suspense fallback={<Loading />}><Board key={id} data={data} view={view} onView={onView} /></Suspense>
}
