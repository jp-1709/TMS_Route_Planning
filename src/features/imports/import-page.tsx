import { useNavigate } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/data/states'
import { Page } from '@/components/shell/page'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { WmsInbox } from './inbox'

const ImportWizard = lazy(() => import('./wizard'))
export type ImportTab = 'inbox' | 'upload'
const TABS: [ImportTab, string][] = [['inbox', 'Warehouse inbox'], ['upload', 'Excel upload']]

export function ImportPage({ tab }: { tab: ImportTab }) {
  const navigate = useNavigate()
  return (
    <Page title={t('Import Center')}>
      <div role="group" aria-label={t('Import method')} className="mb-3 flex shrink-0 gap-1 border-b px-4">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => void navigate({ to: '/import', search: id === 'inbox' ? {} : { tab: id } })} className={cn('-mb-px h-10 border-b-2 border-transparent px-3 text-sm font-medium text-muted hover:text-text', tab === id && 'border-primary-text text-text')}>{t(label)}</button>
        ))}
      </div>
      {tab === 'inbox' ? <WmsInbox /> : <Suspense fallback={<div className="px-4"><Skeleton className="mx-auto h-64 max-w-2xl" /></div>}><ImportWizard /></Suspense>}
    </Page>
  )
}
