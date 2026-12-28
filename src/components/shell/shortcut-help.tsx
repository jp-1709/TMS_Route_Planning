import { t } from '@/i18n'
import { Dialog } from '../ui/overlay'

const SHORTCUTS: [keys: string[], text: string][] = [
  [['Ctrl', 'K'], 'Search and commands'],
  [['/'], 'Go to the search field of the screen'],
  [['N'], 'New plan'],
  [['J'], 'Next row'],
  [['K'], 'Previous row'],
  [['Enter'], 'Open the row'],
  [['X'], 'Select the row'],
  [['M'], 'Move to another date, plan or trip'],
  [['['], 'Move the stop up'],
  [[']'], 'Move the stop down'],
  [['Ctrl', 'Z'], 'Undo on the plan board'],
  [['Ctrl', 'Y'], 'Redo on the plan board'],
  [['E'], 'Edit the size and weight of an item'],
  [['Esc'], 'Close'],
  [['?'], 'Show this list'],
]
export default function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={onClose} title={t('Keyboard shortcuts')} className="max-w-sm">
      <dl className="grid gap-2">
        {SHORTCUTS.map(([keys, text]) => (
          <div key={text} className="flex items-center justify-between gap-4">
            <dt>{t(text)}</dt>
            <dd className="flex gap-1">{keys.map((k) => <kbd key={k} className="min-w-6 rounded-sm border border-line-strong bg-raised px-1.5 py-0.5 text-center font-sans text-xs">{k}</kbd>)}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  )
}
