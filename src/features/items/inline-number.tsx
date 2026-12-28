import { memo, useRef, useState } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtCm, fmtKg } from '@/lib/format'

export const EDITABLE = ['lengthCm', 'widthCm', 'heightCm', 'weightKg'] as const
export type EditableField = (typeof EDITABLE)[number]
export const FIELD_LABEL: Record<EditableField, string> = { lengthCm: 'Length, cm', widthCm: 'Width, cm', heightCm: 'Height, cm', weightKg: 'Weight, kg' }

/** Number cell that turns into an input. Enter or leaving saves, Tab goes to the next cell, Esc cancels. */
export const InlineNumber = memo(function InlineNumber({ id, code, field, value, tabIndex, onSave }: {
  id: string
  code: string
  field: EditableField
  value: number | null
  tabIndex: number
  onSave: (id: string, field: EditableField, value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  const label = t('{0} of {1}', t(FIELD_LABEL[field]), code)
  const parsed = draft === null || draft.trim() === '' ? null : Number(draft.replace(',', '.'))
  const invalid = parsed !== null && !(parsed > 0)

  const finish = () => {
    if (!cancelled.current && parsed !== null && !invalid && parsed !== value) onSave(id, field, parsed)
    setDraft(null)
  }
  if (draft === null) {
    const shown = value === null ? t('Add') : field === 'weightKg' ? fmtKg(value) : fmtCm(value)
    return (
      <button
        type="button"
        tabIndex={tabIndex}
        data-edit={`${id}:${field}`}
        aria-label={t('{0}, edit {1}', shown, label)}
        onClick={() => {
          cancelled.current = false
          setDraft(value === null ? '' : String(value))
        }}
        className={cn('-me-2 h-8 w-full rounded-sm border border-transparent px-2 text-end hover:border-line-strong hover:bg-bg', value === null && 'text-warning')}
      >
        {shown}
      </button>
    )
  }
  return (
    <input
      autoFocus
      inputMode="decimal"
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={draft}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          cancelled.current = true
        } else if (e.key === 'Tab') {
          const next = EDITABLE[EDITABLE.indexOf(field) + (e.shiftKey ? -1 : 1)]
          if (!next) return
          e.preventDefault()
          const grid = e.currentTarget.closest('[role=grid]')
          e.currentTarget.blur()
          // Straight away, so that a fast typist's next key lands in the next cell.
          grid?.querySelector<HTMLElement>(`[data-edit="${CSS.escape(id)}:${next}"]`)?.click()
          return
        } else if (e.key !== 'Enter') return
        const grid = e.currentTarget.closest<HTMLElement>('[role=grid]')
        e.currentTarget.blur()
        grid?.focus()
      }}
      className="-me-2 h-8 w-full rounded-sm border border-primary-text bg-bg px-2 text-end outline-none aria-invalid:border-danger aria-invalid:text-danger"
    />
  )
})
