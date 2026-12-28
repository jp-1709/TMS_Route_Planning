import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { OperationsSettings } from '@/features/settings/operations'
import { Page } from '@/components/shell/page'
import { t } from '@/i18n'

const LATER = ['Users and roles']

export const Route = createFileRoute('/settings/')({ component: Settings })

function Settings() {
  return (
    <Page title={t('Settings')}>
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
      <section aria-labelledby="operations" className="mx-4 mb-4 max-w-xl rounded-lg border bg-surface">
        <h2 id="operations" className="border-b px-5 py-3 font-semibold">{t('Trips and capacity')}</h2>
        <OperationsSettings />
      </section>
      <ul className="mx-4 max-w-xl divide-y rounded-lg border bg-surface">
        <li>
          <Link to="/masters/templates" className="flex items-center gap-3 px-4 py-3 hover:bg-hover">
            <span className="flex-1"><span className="font-medium">{t('Planning templates')}</span><span className="block text-sm text-muted">{t('Fill limit, speed, shifts and stop times for each customer')}</span></span>
            <ChevronRight className="size-4 text-muted rtl:rotate-180" />
          </Link>
        </li>
        <li>
          <Link to="/settings/design-system" className="flex items-center gap-3 px-4 py-3 hover:bg-hover">
            <span className="flex-1"><span className="font-medium">{t('Design system')}</span><span className="block text-sm text-muted">{t('Colours, chips, capacity bars and controls used on every screen')}</span></span>
            <ChevronRight className="size-4 text-muted rtl:rotate-180" />
          </Link>
        </li>
        {LATER.map((x) => <li key={x} className="flex justify-between px-4 py-3 text-muted"><span>{t(x)}</span><span className="text-xs">{t('Later phase')}</span></li>)}
      </ul>
      </div>
    </Page>
  )
}
