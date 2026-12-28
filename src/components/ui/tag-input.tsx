import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { Button } from './button'
import { Input } from './form'

interface Described {
  id?: string
  'aria-invalid'?: true
  'aria-describedby'?: string
}

/** A short list of labels, typed or picked from suggestions. */
export function TagInput({ value, onChange, suggestions = [], label, ...a11y }: Described & { value: string[]; onChange: (v: string[]) => void; suggestions?: string[]; label: string }) {
  const [text, setText] = useState('')
  const listId = useId()
  const add = () => {
    const next = text.trim()
    if (next && !value.includes(next)) onChange([...value, next])
    setText('')
  }
  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {value.map((v) => (
            <li key={v} className="inline-flex h-7 items-center gap-1 rounded-sm border border-line-strong ps-2 text-xs font-medium">
              {v}
              <button type="button" aria-label={t('Remove {0}', v)} onClick={() => onChange(value.filter((x) => x !== v))} className="grid size-6 place-items-center text-muted hover:text-text"><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          {...a11y}
          list={listId}
          value={text}
          placeholder={t('Add {0}', label.toLowerCase())}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            add()
          }}
        />
        <Button size="icon" aria-label={t('Add {0}', label.toLowerCase())} disabled={!text.trim()} onClick={add}><Plus /></Button>
      </div>
      <datalist id={listId}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
    </div>
  )
}

/** Several choices from a short fixed set, all visible. */
export function ToggleGroup({ value, onChange, options, label, ...a11y }: Described & { value: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <div role="group" aria-label={label} id={a11y.id} aria-describedby={a11y['aria-describedby']} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value)
        return (
          <Button key={o.value} size="sm" aria-pressed={on} className={cn(on && 'border-primary-text bg-selected hover:bg-selected')} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}>
            {on && '✓ '}{o.label}
          </Button>
        )
      })}
    </div>
  )
}
