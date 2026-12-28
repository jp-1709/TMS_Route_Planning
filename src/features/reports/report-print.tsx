import { esc, printPage, PrintDialog } from '@/components/data/print-dialog'
import type { Pack, PackPeriod } from '@/domain/report'
import { durationText } from '@/domain/trip'
import { t, tn } from '@/i18n'
import { EMPTY, fmtDate, fmtInt, fmtPct } from '@/lib/format'
import type { ReportTrip } from '@/services/models'
import type { ReportColumn } from './columns'
import { byMonth, packFacts, periodText, reasonText } from './pack-text'

const cell = (v: string | number, cls = '') => `<td${cls && ` class="${cls}"`}>${esc(v)}</td>`
const heads = (list: string[], from = 1) => `<thead><tr>${list.map((h, i) => `<th${i >= from ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>`
const top = (title: string, period: string) => `<header><div><b>${esc(t('ILS, Integrated Logistic Services'))}</b><br>${esc(title)}</div><div class="id">${esc(period)}</div></header>`

/** All columns on landscape paper. The type shrinks with their number. */
export function tripListHtml(rows: ReportTrip[], columns: ReportColumn[], period: string): string {
  const size = columns.length > 20 ? 6.5 : columns.length > 12 ? 8.5 : 11
  const right = (c: ReportColumn) => (c.type === 'number' || c.type === 'duration' ? 'n' : c.id === 'locations' ? 'wide' : '')
  const style = `<style>@page{size:A4 landscape;margin:8mm}table{font-size:${size}px;line-height:1.25;margin-top:10px}th,td{padding:2px 3px;vertical-align:top}.wide{min-width:170px}td:first-child{white-space:nowrap}</style>`
  return printPage(t('Trip list'), `${style}<section>${top(`${t('Trip list')}, ${tn('{0} trip', '{0} trips', rows.length)}`, period)}<table><thead><tr>${columns.map((c) => `<th class="${right(c)}">${esc(t(c.header))}</th>`).join('')}</tr></thead><tbody>${rows.map((x) => `<tr>${columns.map((c) => cell(c.text(x), right(c))).join('')}</tr>`).join('')}</tbody></table></section>`)
}

const W = 640
const H = 150
const PAD = 34
const INK = ['#2a78d6', '#eb6834']
/** A still drawing for paper. The tables below it hold every value. */
function drawing(periods: PackPeriod[], kind: 'bars' | 'lines', keys: ('jobs' | 'delivered' | 'volume' | 'weight')[], names: string[]): string {
  const share = kind === 'lines'
  const most = Math.max(1, ...periods.flatMap((p) => keys.map((k) => p[k])))
  const y = (v: number) => H - (v / most) * (H - 12)
  const slot = (W - PAD) / periods.length
  const mid = (i: number) => PAD + slot * (i + 0.5)
  const bar = Math.min(12, slot * 0.36)
  const marks = kind === 'bars'
    ? periods.map((p, i) => keys.map((k, n) => `<rect x="${(mid(i) + (n ? 0.5 : -bar - 0.5)).toFixed(1)}" y="${y(p[k]).toFixed(1)}" width="${bar.toFixed(1)}" height="${(H - y(p[k])).toFixed(1)}" fill="${INK[n]}"/>`).join('')).join('')
    : keys.map((k, n) => `<polyline fill="none" stroke="${INK[n]}" stroke-width="2" stroke-linejoin="round" points="${periods.map((p, i) => `${mid(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ')}"/>${periods.length === 1 ? `<circle cx="${mid(0)}" cy="${y(periods[0]![k])}" r="4" fill="${INK[n]}"/>` : ''}`).join('')
  const every = Math.ceil(periods.length / 10)
  const ticks = share ? [0, 0.5, 1] : [0, Math.round(most / 2), most]
  return `<p class="key">${names.map((n, i) => `<i style="background:${INK[i]}"></i>${esc(n)}`).join(' ')}</p><svg viewBox="0 0 ${W} ${H + 16}" width="100%" role="img" aria-label="${esc(names.join(', '))}">${ticks.map((v) => `<line x1="${PAD}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="${share && v === 1 ? '#555' : '#ddd'}"${share && v === 1 ? ' stroke-dasharray="6 4"' : ''}/><text x="${PAD - 5}" y="${y(v) + 3}" text-anchor="end">${esc(share ? fmtPct(v) : fmtInt(v))}</text>`).join('')}${marks}${periods.map((p, i) => (i % every ? '' : `<text x="${mid(i).toFixed(1)}" y="${H + 13}" text-anchor="middle">${esc(periodText(p.key, true))}</text>`)).join('')}</svg>`
}

export function kpiHtml(p: Pack<ReportTrip>, threshold: number, period: string): string {
  const style = '<style>svg text{font-size:9px;fill:#444}.key{margin:4px 0;font-size:11px}.key i{print-color-adjust:exact;-webkit-print-color-adjust:exact;display:inline-block;width:9px;height:9px;margin:0 4px 0 10px}.key i:first-child{margin-left:0}dl{grid-template-columns:repeat(3,1fr)}dd small{display:block;color:#555}h2{break-after:avoid}th,td{padding:3px 6px}td:first-child{white-space:nowrap}</style>'
  const facts = packFacts(p, threshold).map(([label, value, note]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}<small>${esc(note)}</small></dd></div>`).join('')
  const days = p.periods.map((d) => `<tr>${cell(periodText(d.key))}${[fmtInt(d.trips), fmtInt(d.jobs), fmtInt(d.delivered), fmtInt(d.stops), fmtPct(d.volume), fmtPct(d.weight), d.onTime === null ? EMPTY : fmtPct(d.onTime)].map((v) => cell(v, 'n')).join('')}</tr>`).join('')
  const delays = p.delays.map((d) => `<tr>${cell(reasonText(d.reason))}${cell(fmtInt(d.trips), 'n')}${cell(fmtPct(d.share), 'n')}${cell(durationText(d.minutes), 'n')}</tr>`).join('')
  const over = p.over.map((x) => `<tr>${cell(x.name)}${cell(fmtDate(x.movement_date))}${cell(x.vehicle)}${cell(fmtPct(x.volume_utilization), 'n')}${cell(fmtPct(x.weight_utilization), 'n')}${cell(x.override_reason ?? t('No reason recorded'))}</tr>`).join('')
  const title = t('Customer KPI pack')
  return printPage(title, `${style}<section>${top(title, period)}<dl>${facts}</dl>
<h2>${esc(t('Deliveries, planned and completed'))}</h2>${drawing(p.periods, 'bars', ['jobs', 'delivered'], [t('Planned'), t('Completed')])}
<h2>${esc(t('Average utilization'))}</h2>${drawing(p.periods, 'lines', ['volume', 'weight'], [t('Volume'), t('Weight')])}
<h2>${esc(t('Delay reasons'))}</h2>${delays ? `<table>${heads([t('Reason'), t('Late trips'), t('Running share'), t('Time over plan')])}<tbody>${delays}</tbody></table>` : `<p>${esc(t('No late trips in this period.'))}</p>`}
<h2>${esc(t('Trips above 100%'))}</h2>${over ? `<table>${heads([t('Trip'), t('Date'), t('Vehicle'), t('Volume'), t('Weight'), t('Reason for the overload')], 9)}<tbody>${over}</tbody></table>` : `<p>${esc(t('No trip was above 100%.'))}</p>`}</section>
<section>${top(title, period)}<h2>${esc(byMonth(p.periods) ? t('By month') : t('By day'))}</h2><table>${heads([t('Period'), t('Trips'), t('Planned deliveries'), t('Completed deliveries'), t('Stops'), t('Avg volume'), t('Avg weight'), t('On time')])}<tbody>${days}</tbody></table></section>`)
}

export default function ReportPrint({ kind, rows, pack, columns, period, threshold, filename, onClose }: { kind: 'kpi' | 'trips'; rows: ReportTrip[]; pack: Pack<ReportTrip>; columns: ReportColumn[]; period: string; threshold: number; filename: string; onClose: () => void }) {
  return <PrintDialog title={kind === 'kpi' ? t('Customer KPI pack') : t('Trip list')} html={kind === 'kpi' ? kpiHtml(pack, threshold, period) : tripListHtml(rows, columns, period)} filename={filename} onClose={onClose} />
}
