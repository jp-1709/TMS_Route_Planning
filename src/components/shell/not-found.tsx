import { Link } from '@tanstack/react-router'
import { t } from '@/i18n'
import { Button } from '../ui/button'
import { Page } from './page'

export function NotFound() {
  return (
    <Page title={t('Page not found')}>
      <div className="p-6">
        <p className="mb-4 text-muted">{t('There is nothing at this address.')}</p>
        <Button asChild><Link to="/">{t('Go to the Control Tower')}</Link></Button>
      </div>
    </Page>
  )
}
