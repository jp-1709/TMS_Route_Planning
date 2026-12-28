import { useQueries } from '@tanstack/react-query'
import { esc, printPage, PrintDialog } from '@/components/data/print-dialog'
import { t } from '@/i18n'
import { fmtCbm, fmtDate, fmtInt, fmtKg } from '@/lib/format'
import type { OrderDetail, OrderRow } from '@/services/models'
import { orderQuery } from './queries'

/** Self-contained page, so printing does not depend on the app's own styles. */
export function documentHtml(orders: OrderDetail[]): string {
  const pages = orders.map((o) => `<section>
<header><div><b>${esc(t('ILS, Integrated Logistic Services'))}</b><br>${esc(t('Delivery document'))}</div><div class="id">${esc(o.id)}<br><small>${esc(t('Reference'))} ${esc(o.reference)}</small></div></header>
<dl><div><dt>${esc(t('Deliver to'))}</dt><dd>${esc(o.outletName)} (${esc(o.outletCode)})<br>${esc(o.region)}</dd></div>
<div><dt>${esc(t('Shipment date'))}</dt><dd>${esc(fmtDate(o.shipmentDate))}</dd></div>
<div><dt>${esc(t('From'))}</dt><dd>${esc(o.source)}</dd></div>
<div><dt>${esc(t('Trip'))}</dt><dd>${esc(o.trip ? `${o.trip.id}, ${o.trip.vehicle}` : t('Not planned yet'))}</dd></div></dl>
${o.remarks ? `<p>${esc(t('Remarks'))}: ${esc(o.remarks)}</p>` : ''}
<table><thead><tr><th>${esc(t('Item'))}</th><th>${esc(t('Description'))}</th><th>${esc(t('Cargo'))}</th><th class="n">${esc(t('Qty'))}</th><th class="n">${esc(t('CBM'))}</th><th class="n">${esc(t('Weight, kg'))}</th><th>${esc(t('Received'))}</th></tr></thead>
<tbody>${o.items.map((l) => `<tr><td>${esc(l.itemCode)}</td><td>${esc(l.description)}</td><td>${esc(t(l.cargoType))}</td><td class="n">${fmtInt(l.qty)}</td><td class="n">${fmtCbm(l.cbm)}</td><td class="n">${fmtKg(l.weightKg)}</td><td></td></tr>`).join('')}</tbody>
<tfoot><tr><td colspan="3">${esc(t('Total'))}</td><td class="n">${fmtInt(o.qty)}</td><td class="n">${fmtCbm(o.cbm)}</td><td class="n">${fmtKg(o.weightKg)}</td><td></td></tr></tfoot></table>
<footer><div>${esc(t('Driver name and signature'))}</div><div>${esc(t('Received by, name and signature'))}</div><div>${esc(t('Date and time'))}</div></footer></section>`)
  return printPage(orders.map((o) => o.id).join(', '), pages.join(''))
}

export function DocumentDialog({ orders, onClose }: { orders: OrderRow[]; onClose: () => void }) {
  const results = useQueries({ queries: orders.map((o) => orderQuery(o.id)) })
  const failed = results.find((r) => r.error)
  const html = results.every((r) => r.data) ? documentHtml(results.map((r) => r.data!)) : null
  return <PrintDialog title={t('Delivery document')} html={html} filename={orders.map((o) => o.id).slice(0, 3).join('-')} error={failed?.error} onRetry={() => void failed?.refetch()} onClose={onClose} />
}
