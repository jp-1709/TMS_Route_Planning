import { t } from '@/i18n'
import { cn } from '@/lib/cn'

export const Brand = ({ short }: { short?: boolean }) => (
  <span className={cn('flex shrink-0 items-center gap-2', !short && 'md:w-42')}>
    <svg viewBox="0 0 28 28" className="size-7" aria-hidden>
      <rect width="28" height="28" rx="7" fill="var(--accent)" />
      <path d="M6 20V8m0 12h7.5a4 4 0 0 0 4-4v-1.5a4 4 0 0 1 4-4H22" fill="none" stroke="var(--on-accent)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="21.5" cy="10.5" r="2.4" fill="var(--on-accent)" />
    </svg>
    <span className={cn('font-semibold', short ? 'sr-only' : 'max-sm:sr-only')}>{t('ILS Transport')}</span>
  </span>
)
