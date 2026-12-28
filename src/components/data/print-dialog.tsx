import { Printer } from 'lucide-react'
import { ErrorState, Skeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import { t } from '@/i18n'
import { output } from '@/lib/output'
import { toast } from '@/lib/toast'
import { errorMessage } from '@/services/errors'

export const esc = (v: string | number) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Shared look of printed pages: A4, black on white. */
export const PRINT_CSS = `@page{size:A4;margin:14mm}body{font:12px/1.45 Inter,Arial,sans-serif;color:#111;margin:0;background:#fff}section{break-after:page;padding:8px}section:last-child{break-after:auto}
header{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:8px;font-size:14px}.id{text-align:right;font-weight:700;font-size:18px}small{font-weight:400;font-size:12px}h2{font-size:14px;margin:18px 0 6px}
dl{display:grid;grid-template-columns:2fr 1fr 1fr 1.5fr;gap:12px;margin:14px 0}dt{color:#555;font-size:11px}dd{margin:0;font-weight:600}
table{width:100%;border-collapse:collapse}tr{break-inside:avoid}th,td{border:1px solid #bbb;padding:5px 6px;text-align:left}.n{text-align:right;font-variant-numeric:tabular-nums}thead{background:#eee}tfoot,.group{font-weight:700}.box{width:16px}
footer{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:56px}footer div{border-top:1px solid #111;padding-top:4px}`
export const printPage = (title: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style>${body}</html>`

/** Preview with a print button, or a download where the host cannot print. `html` is null while it loads. */
export function PrintDialog({ title, html, filename, error, onRetry, onClose }: { title: string; html: string | null; filename: string; error?: unknown; onRetry?: () => void; onClose: () => void }) {
  const { print, save } = output()
  const send = () => {
    if (!html) return
    const job = print ? print(html) : save(new Blob([html], { type: 'text/html' }), `${filename}.html`)
    job.catch((e: unknown) => toast.error(errorMessage(e)))
  }
  return (
    <Dialog open onOpenChange={onClose} className="max-w-3xl" title={title} footer={<><Button onClick={onClose}>{t('Close')}</Button><Button variant="primary" disabled={!html} onClick={send}><Printer /> {print ? t('Print') : t('Download')}</Button></>}>
      {error ? <ErrorState error={error} onRetry={onRetry} /> : html ? <Preview html={html} /> : <Skeleton className="h-96" />}
    </Dialog>
  )
}

/** Drawn in a shadow root, so the document keeps its own black-on-white styles. */
function Preview({ html }: { html: string }) {
  return (
    <div
      className="overflow-x-auto rounded-md bg-white p-2"
      ref={(el) => {
        if (!el) return
        const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
        // Every value in the document was escaped when it was built.
        root.innerHTML = html.replace('body{', ':host{color-scheme:light}section{min-width:620px;')
      }}
    />
  )
}
