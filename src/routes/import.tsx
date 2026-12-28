import { createFileRoute } from '@tanstack/react-router'
import { ImportPage } from '@/features/imports/import-page'

export const Route = createFileRoute('/import')({
  validateSearch: (s: Record<string, unknown>): { tab?: 'upload' } => (s.tab === 'upload' ? { tab: 'upload' } : {}),
  component: Import,
})

function Import() {
  return <ImportPage tab={Route.useSearch().tab ?? 'inbox'} />
}
