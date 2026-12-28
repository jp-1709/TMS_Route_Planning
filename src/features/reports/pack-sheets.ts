import type { Pack } from '@/domain/report'
import { t } from '@/i18n'
import { toSheet, type SheetData } from '@/lib/spreadsheet'
import type { ReportTrip } from '@/services/models'
import { byMonth, periodText, reasonText } from './pack-text'
import { pickColumns, tripListSheet } from './columns'

const PCT = '0.0%'
/** One workbook: summary, figures by day, delays, overloads and the trips behind them. */
export function packSheets(p: Pack<ReportTrip>, rows: ReportTrip[], threshold: number, period: string): SheetData[] {
  const month = byMonth(p.periods)
  const figure = (label: string, value: number | null, format: string) => ({ label, value, format })
  const summary = [
    figure('Trips', p.trips, '0'), figure('Trips closed', p.closed, '0'), figure('Deliveries planned', p.jobs, '#,##0'), figure('Deliveries completed', p.delivered, '#,##0'), figure('Deliveries partial', p.partial, '0'), figure('Deliveries failed', p.failed, '0'),
    figure('Stops planned', p.stops, '#,##0'), figure('Stops done', p.stopsDone, '#,##0'), figure(`On-time trips (up to ${threshold} min over plan)`, p.onTime, PCT), figure('Avg volume utilization', p.volume, PCT), figure('Avg weight utilization', p.weight, PCT),
    figure('Planned distance of closed trips (km)', p.plannedKm, '#,##0'), figure('Actual distance of closed trips (km)', p.actualKm, '#,##0'),
  ]
  // Each figure keeps its own number format, so a percentage is a real percentage.
  const first: SheetData = {
    sheet: 'Summary', columns: [{ header: t('Figure'), type: 'text', width: 42 }, { header: period, type: 'number', width: 28 }],
    rows: summary.map((s) => [t(s.label), s.value]), formats: summary.map((s) => [undefined, s.format]),
  }
  return [
    first,
    toSheet({
      sheet: month ? 'By month' : 'By day',
      columns: [
        month ? { header: t('Month'), type: 'text', value: (d) => periodText(d.key) } : { header: t('Date'), type: 'date', value: (d) => d.key },
        { header: t('Trips'), type: 'number', value: (d) => d.trips }, { header: t('Planned deliveries'), type: 'number', width: 18, value: (d) => d.jobs }, { header: t('Completed deliveries'), type: 'number', width: 20, value: (d) => d.delivered }, { header: t('Stops'), type: 'number', value: (d) => d.stops },
        { header: t('Avg volume utilization'), type: 'number', format: PCT, width: 22, value: (d) => d.volume }, { header: t('Avg weight utilization'), type: 'number', format: PCT, width: 22, value: (d) => d.weight }, { header: t('On-time trips'), type: 'number', format: PCT, value: (d) => d.onTime },
      ],
    }, p.periods),
    toSheet({ sheet: 'Delay reasons', columns: [{ header: t('Reason'), type: 'text', width: 24, value: (d) => reasonText(d.reason) }, { header: t('Late trips'), type: 'number', value: (d) => d.trips }, { header: t('Running share'), type: 'number', format: PCT, value: (d) => d.share }, { header: t('Time over plan'), type: 'duration', width: 16, value: (d) => d.minutes }] }, p.delays),
    toSheet({ ...tripListSheet(pickColumns(['trip', 'date', 'vehicle', 'driver', 'volumeUse', 'weightUse', 'override'])), sheet: 'Above 100%' }, p.over),
    toSheet(tripListSheet(pickColumns(undefined)), rows),
  ]
}
