import { esc, printPage, PrintDialog } from '@/components/data/print-dialog'
import { t } from '@/i18n'
import { fmtCbm, fmtDate, fmtInt, fmtKg, fmtPct } from '@/lib/format'
import type { TripModel } from '@/services/models'

/** For the driver and the loading bay: the stops in driving order, then the load list, last stop first. */
export function sheetHtml(x: TripModel): string {
  const cell = (v: string | number, cls = '') => `<td${cls && ` class="${cls}"`}>${esc(v)}</td>`
  const heads = (...list: string[]) => `<thead><tr>${list.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>`
  const fact = (label: string, value: string) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`
  const head = `<header><div><b>${esc(t('ILS, Integrated Logistic Services'))}</b><br>${esc(t('Trip sheet'))}</div><div class="id">${esc(x.name)}<br><small>${esc(x.plan.planName)}, ${esc(fmtDate(x.movementDate))}</small></div></header>`
  const stops = `<section>${head}<dl>${fact(t('Driver'), `${x.driver.driverName} (${x.driver.employeeId || t('no employee ID')})`)}${fact(t('Vehicle'), `${x.vehicle}, ${x.truck.vehicleType}`)}${fact(t('Planned'), `${x.plannedStart.slice(11, 16)} – ${x.plannedEnd.slice(11, 16)}`)}${fact(t('Load'), `${fmtCbm(x.totalCbm)} m³ (${fmtPct(x.volumeUtilization)}), ${fmtKg(x.totalWeightKg)} kg (${fmtPct(x.weightUtilization)})`)}</dl>
${x.overrideReason ? `<p>${esc(t('Overload allowed by {0}: {1}', x.overrideBy ?? '', x.overrideReason))}</p>` : ''}
<table>${heads(t('Stop'), t('Outlet'), t('Orders'), t('Qty'), t('Planned arrival'), t('Arrival'), t('Departure'), t('Received by'))}<tbody>${x.stops.map((s) => `<tr>${cell(s.idx, 'n')}${cell(s.outletName)}${cell(s.orders.map((o) => o.id).join(', '))}${cell(fmtInt(s.qty), 'n')}${cell(s.plannedArrival.slice(11, 16))}${cell(s.actualArrival?.slice(11, 16) ?? '')}${cell(s.actualDeparture?.slice(11, 16) ?? '')}<td></td></tr>`).join('')}</tbody></table>
<footer><div>${esc(t('Start odometer (km)'))} ${esc(x.startOdometer ?? '')}</div><div>${esc(t('End odometer (km)'))} ${esc(x.endOdometer ?? '')}</div><div>${esc(t('Driver signature'))}</div></footer></section>`
  const load = `<section>${head}<h2>${esc(t('Load list, last stop first'))}</h2><table>${heads('', t('Item'), t('Description'), t('Qty'))}${x.load.map((s) => `<tbody><tr class="group"><td colspan="4">${esc(t('Stop {0}: {1}', s.stop, s.name))}</td></tr>${s.groups.map((g) => g.lines.map((l, i) => `<tr><td class="box">${x.loaded.includes(l.key) ? '✓' : ''}</td>${cell(l.code)}<td>${i === 0 ? `<b>${esc(t(g.cargo))}</b> ` : ''}${esc(l.description)}</td>${cell(fmtInt(l.qty), 'n')}</tr>`).join('')).join('')}</tbody>`).join('')}</table><footer><div>${esc(t('Loaded by, name and signature'))}</div><div>${esc(t('Checked by, name and signature'))}</div><div>${esc(t('Date and time'))}</div></footer></section>`
  return printPage(x.name, stops + load)
}
export default function TripSheet({ trip, onClose }: { trip: TripModel; onClose: () => void }) {
  return <PrintDialog title={t('Trip sheet')} html={sheetHtml(trip)} filename={trip.name} onClose={onClose} />
}
