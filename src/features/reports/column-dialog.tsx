import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/form'
import { Dialog } from '@/components/ui/overlay'
import { t, tn } from '@/i18n'
import { REPORT_COLUMNS, STANDARD } from './columns'

const NAME = new Map(REPORT_COLUMNS.map((c) => [c.id, c.header]))

/** Chooses which columns a report has and in which order. Applies to screen, Excel and print alike. */
export default function ColumnDialog({ value, onSave, onClose }: { value: string[]; onSave: (cols: string[] | undefined) => void; onClose: () => void }) {
  const [on, setOn] = useState(value)
  const off = REPORT_COLUMNS.filter((c) => !on.includes(c.id))
  const move = (i: number, by: number) => setOn((l) => {
    const next = [...l]
    ;[next[i], next[i + by]] = [next[i + by]!, next[i]!]
    return next
  })
  const standard = on.join() === STANDARD.join()
  return (
    <Dialog
      open onOpenChange={onClose} title={t('Report columns')} description={t('For the screen, the Excel file and the print view. Save the result under Views to keep it for a customer.')}
      footer={<><Button variant="ghost" className="me-auto" disabled={standard} onClick={() => setOn(STANDARD)}>{t('Standard set')}</Button><Button onClick={onClose}>{t('Cancel')}</Button><Button variant="primary" disabled={!on.length} onClick={() => onSave(standard ? undefined : on)}>{t('Apply')}</Button></>}
    >
      <h3 className="text-sm font-semibold">{tn('{0} column in this order', '{0} columns in this order', on.length)}</h3>
      <ol className="mt-1">
        {on.map((id, i) => {
          const name = t(NAME.get(id)!)
          return (
            <li key={id} className="flex min-h-9 items-center gap-2 border-b last:border-b-0">
              <label className="flex min-w-0 flex-1 items-center gap-2"><Checkbox checked onChange={() => setOn((l) => l.filter((x) => x !== id))} /><span className="truncate">{name}</span></label>
              <Button variant="ghost" size="icon" className="size-8" aria-label={t('Move {0} up', name)} disabled={!i} onClick={() => move(i, -1)}><ArrowUp /></Button>
              <Button variant="ghost" size="icon" className="size-8" aria-label={t('Move {0} down', name)} disabled={i === on.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
            </li>
          )
        })}
      </ol>
      {!on.length && <p role="alert" className="text-danger">{t('Choose at least one column.')}</p>}
      {off.length > 0 && <h3 className="mt-4 text-sm font-semibold">{t('Not in the report')}</h3>}
      <ul className="mt-1 grid sm:grid-cols-2">
        {off.map((c) => <li key={c.id}><label className="flex min-h-9 items-center gap-2"><Checkbox checked={false} onChange={() => setOn((l) => [...l, c.id])} />{t(c.header)}</label></li>)}
      </ul>
    </Dialog>
  )
}
