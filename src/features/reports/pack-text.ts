import type { Pack, PackPeriod, PackTrip } from '@/domain/report'

import { t, tn } from '@/i18n'
import { EMPTY, fmtDate, fmtInt, fmtPct } from '@/lib/format'

const isMonth = (key: string) => key.length === 7
/** `23 Dec` on the axis, `23 Dec 2026` in tables. Months read `Dec 2026`. */
export const periodText = (key: string, short = false) => (isMonth(key) ? fmtDate(`${key}-01`).slice(3) : short ? fmtDate(key).slice(0, 6) : fmtDate(key))
export const byMonth = (periods: readonly PackPeriod[]) => !!periods[0] && isMonth(periods[0].key)
export const reasonText = (reason: string | null) => (reason ? t(reason) : t('No reason recorded'))
const share = (n: number | null) => (n === null ? EMPTY : fmtPct(n))

/** The headline figures, the same on screen and on paper. */
export function packFacts(p: Pack<PackTrip>, threshold: number): [label: string, value: string, note: string][] {
  const waiting = p.jobs - p.delivered - p.partial - p.failed
  return [
    [t('Deliveries completed'), fmtPct(p.jobs ? p.delivered / p.jobs : 0), [t('{0} of {1} planned', fmtInt(p.delivered), fmtInt(p.jobs)), p.partial && t('{0} partial', fmtInt(p.partial)), p.failed && t('{0} failed', fmtInt(p.failed)), waiting && t('{0} open', fmtInt(waiting))].filter(Boolean).join(', ')],
    [t('On-time trips'), share(p.onTime), t('of {0} closed, up to {1} min over plan', fmtInt(p.closed), threshold)],
    [t('Avg volume utilization'), fmtPct(p.volume), tn('{0} trip', '{0} trips', p.trips)],
    [t('Avg weight utilization'), fmtPct(p.weight), tn('{0} trip', '{0} trips', p.trips)],
    [t('Stops'), fmtInt(p.stopsDone), t('of {0} planned', fmtInt(p.stops))],
    [t('Distance driven'), `${fmtInt(Math.round(p.actualKm))} km`, t('{0} km planned for these trips', fmtInt(Math.round(p.plannedKm)))],
  ]
}
