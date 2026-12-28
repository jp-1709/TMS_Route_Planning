import { Link, type LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { t } from '@/i18n'

const SECTIONS = {
  masters: [['/masters/items', 'Items'], ['/masters/customers', 'Customers'], ['/masters/brands', 'Brands'], ['/masters/outlets', 'Outlets'], ['/masters/templates', 'Planning templates']],
  fleet: [['/fleet/vehicles', 'Vehicles'], ['/fleet/drivers', 'Drivers']],
} as const satisfies Record<string, readonly (readonly [LinkProps['to'], string])[]>
export type Section = keyof typeof SECTIONS

const tab = '-mb-px flex h-10 shrink-0 items-center border-b-2 border-transparent px-3 text-sm font-medium text-muted hover:text-text'
const SectionNav = ({ section }: { section: Section }) => (
  <nav aria-label={t('Section')} className="mb-3 flex shrink-0 gap-1 overflow-x-auto border-b px-4">
    {SECTIONS[section].map(([to, label]) => (
      <Link key={to} to={to} className={tab} activeOptions={{ includeSearch: false }} activeProps={{ className: 'border-primary-text! text-text!' }}>{t(label)}</Link>
    ))}
  </nav>
)

export function Page({ title, actions, section, children }: { title: string; actions?: ReactNode; section?: Section; children: ReactNode }) {
  return (
    <main id="main" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 pb-2">
        <h1 className="text-xl font-semibold">{title}</h1>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {section && <SectionNav section={section} />}
      {children}
    </main>
  )
}
