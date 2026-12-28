import { Ban, CircleCheck } from 'lucide-react'
import { ChipList, Tag, Warn } from '@/components/data/chips'
import { BLOCKER_TEXT, daysUntil, expiryState, type Blocker } from '@/domain/fleet'
import { t, tn } from '@/i18n'
import { fmtDate } from '@/lib/format'

export function ExpiryText({ date, today }: { date?: string; today: string }) {
  if (!date) return <Warn>{t('Missing')}</Warn>
  const state = expiryState(date, today)
  const days = daysUntil(date, today)
  if (state === 'expired') return <span className="inline-flex items-center gap-1 text-danger"><Ban aria-hidden className="size-3.5 shrink-0" />{fmtDate(date)}, {t('expired')}</span>
  if (state === 'soon') return <Warn>{fmtDate(date)}, {days ? tn('{0} day left', '{0} days left', days) : t('last day')}</Warn>
  return <>{fmtDate(date)}</>
}

export function Availability({ blockers, tabIndex }: { blockers: Blocker[]; tabIndex: 0 | -1 }) {
  if (!blockers.length) return <span className="inline-flex items-center gap-1 text-success"><CircleCheck aria-hidden className="size-3.5" />{t('Can be planned')}</span>
  return (
    <span className="flex min-w-0 items-center gap-1 text-danger">
      <Ban aria-hidden className="size-3.5 shrink-0" />
      <ChipList values={blockers} max={1} tabIndex={tabIndex} label={t('Why it cannot be planned')} render={(b) => <span className="truncate">{t(BLOCKER_TEXT[b])}</span>} />
    </span>
  )
}

export const Permits = ({ values, tabIndex, max = 2 }: { values: string[]; tabIndex: 0 | -1; max?: number }) =>
  values.length ? <ChipList values={values} max={max} tabIndex={tabIndex} label={t('Permits')} render={(p) => <Tag><span className="max-w-40 truncate">{p}</span></Tag>} /> : <span className="text-muted">{t('None')}</span>

export const Shift = ({ from, to }: { from: string; to: string }) => <>{from.slice(0, 5)}–{to.slice(0, 5)}</>
