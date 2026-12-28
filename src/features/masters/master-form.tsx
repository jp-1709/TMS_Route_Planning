import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Fragment, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox, Field, Input, Select } from '@/components/ui/form'
import { Sheet } from '@/components/ui/overlay'
import { TagInput, ToggleGroup } from '@/components/ui/tag-input'
import { t } from '@/i18n'
import { fmtDate } from '@/lib/format'
import { toast } from '@/lib/toast'
import type { Resource } from '@/services/api'
import { camelFields } from '@/services/camel'
import { ApiError, ConflictError, errorMessage } from '@/services/errors'
import { refreshMasters } from './queries'

export interface FieldOption {
  value: string
  label: string
}
export interface FieldDef<M> {
  key: keyof M & string
  label: string
  kind: 'text' | 'number' | 'percent' | 'combo' | 'date' | 'time' | 'select' | 'tags' | 'toggles' | 'check'
  required?: boolean
  hint?: string
  options?: FieldOption[]
  /** Codes other records refer to cannot change later. */
  fixed?: boolean
  wide?: boolean
  mono?: boolean
}
export interface MasterRecord {
  name: string
  modified?: string
}

export interface MasterFormProps<M extends MasterRecord> {
  resource: Resource<M>
  noun: string
  fields: FieldDef<M>[]
  record?: M
  /** Starting values of a new record. */
  blank: Partial<M>
  /** Shown under the fields and kept up to date while typing. */
  summary?: (draft: Partial<M>) => ReactNode
  onClose: () => void
  onSaved: (record: M) => void
}

export function MasterForm<M extends MasterRecord>({ resource, noun, fields, record, blank, summary, onClose, onSaved }: MasterFormProps<M>) {
  const client = useQueryClient()
  // The copy the user started from: a background refresh must not swap its timestamp.
  const [base] = useState(record)
  const [draft, setDraft] = useState<Partial<M>>(() => ({ ...(base ?? blank) }))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [leaving, setLeaving] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const get = (k: string) => (draft as Record<string, unknown>)[k]
  const was = (k: string) => ((base ?? blank) as Record<string, unknown>)[k]
  const changed = fields.filter((f) => JSON.stringify(get(f.key)) !== JSON.stringify(was(f.key)))
  const set = (key: string, value: unknown) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors(({ [key]: _gone, ...rest }) => rest)
  }

  const save = useMutation({
    mutationFn: () => {
      const values = Object.fromEntries((base ? changed : fields).map((f) => [f.key, get(f.key)])) as Partial<M>
      return base ? resource.update(base, values) : resource.create({ ...blank, ...values })
    },
    onSuccess(saved) {
      toast.success(base ? t('{0} saved', saved.name) : t('{0} added', saved.name))
      void refreshMasters(client)
      onSaved(saved)
    },
    onError(e) {
      if (!(e instanceof ApiError)) return
      const found = camelFields(e.fields)
      setErrors(found)
      const first = fields.findIndex((f) => found[f.key])
      if (first >= 0) form.current?.querySelectorAll<HTMLElement>('[data-field]')[first]?.querySelector<HTMLElement>('input, select, button')?.focus()
    },
  })
  const conflict = save.error instanceof ConflictError ? save.error : null
  const close = () => {
    if (changed.length && !leaving && !save.isPending) return setLeaving(true)
    onClose()
  }
  const first = fields.find((f) => (base ? !f.fixed : !get(f.key)))?.key
  const [focusKey] = useState(first)
  const title = base ? base.name : t('New {0}', t(noun))

  return (
    <Sheet
      open
      onOpenChange={close}
      title={title}
      className="max-w-2xl"
      footer={
        // Keyed: a reused button would turn into the submit button during its own click and save.
        leaving ? (
          <Fragment key="leave">
            <p role="alert" className="me-auto font-medium">{t('Discard your changes?')}</p>
            <Button autoFocus onClick={() => setLeaving(false)}>{t('Keep editing')}</Button>
            <Button variant="danger" onClick={onClose}>{t('Discard')}</Button>
          </Fragment>
        ) : (
          <Fragment key="edit">
            <Button onClick={close}>{t('Cancel')}</Button>
            <Button variant="accent" type="submit" form="master-form" disabled={save.isPending || (!!base && !changed.length)}>{save.isPending ? t('Saving') : t('Save')}</Button>
          </Fragment>
        )
      }
    >
      <form
        id="master-form"
        ref={form}
        noValidate
        className="grid gap-4 p-5 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        {conflict ? (
          <div role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">
            <p>{t('Someone else changed this record after you opened it. Nothing was overwritten.')}</p>
            <button type="button" className="mt-1 font-medium underline" onClick={() => {
              void refreshMasters(client)
              onClose()
            }}>{t('Close and load the latest version')}</button>
          </div>
        ) : (
          save.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{errorMessage(save.error)}</p>
        )}
        {fields.map((f) => (
          <div key={f.key} data-field className={f.wide ? 'sm:col-span-2' : undefined}>
            <Control field={f} value={get(f.key)} error={errors[f.key]} readOnly={!!base && !!f.fixed} autoFocus={f.key === focusKey} onChange={(v) => set(f.key, v)} />
          </div>
        ))}
        {summary && <div className="rounded-md border bg-raised p-3 sm:col-span-2">{summary(draft)}</div>}
      </form>
    </Sheet>
  )
}

function Control<M>({ field: f, value, error, readOnly, autoFocus, onChange }: { field: FieldDef<M>; value: unknown; error?: string; readOnly: boolean; autoFocus: boolean; onChange: (v: unknown) => void }) {
  const label = t(f.label)
  if (f.kind === 'check')
    return (
      <label className="flex min-h-9 items-center gap-2 sm:mt-5">
        <Checkbox checked={value === true} onChange={(e) => onChange(e.target.checked)} /> {label}
      </label>
    )
  const text = (value as string | undefined) ?? ''
  const hint = f.kind === 'date' && text ? fmtDate(text) : f.hint && t(f.hint)
  return (
    <Field label={label} required={f.required} error={error && t(error)} hint={hint}>
      {(p) => {
        switch (f.kind) {
          case 'tags':
            return <TagInput {...p} label={label} value={(value as string[] | undefined) ?? []} suggestions={f.options?.map((o) => o.value)} onChange={onChange} />
          case 'toggles':
            return <ToggleGroup {...p} label={label} value={(value as string[] | undefined) ?? []} options={f.options ?? []} onChange={onChange} />
          case 'select':
            return (
              <Select {...p} value={text} disabled={readOnly} onChange={(e) => onChange(e.target.value)}>
                {(!f.required || !text) && <option value="">{t('None')}</option>}
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            )
          case 'percent':
            return <NumberInput {...p} value={value == null ? null : Math.round((value as number) * 1000) / 10} onChange={(v) => onChange(v === null ? null : v / 100)} />
          case 'combo':
            return (
              <>
                <Input {...p} list={`${p.id}-list`} value={text} onChange={(e) => onChange(e.target.value)} />
                <datalist id={`${p.id}-list`}>{f.options?.map((o) => <option key={o.value} value={o.value} />)}</datalist>
              </>
            )
          case 'number':
            return <NumberInput {...p} value={value as number | null | undefined} onChange={onChange} />
          default:
            return <Input {...p} autoFocus={autoFocus} type={f.kind} readOnly={readOnly} className={`read-only:opacity-60 ${f.mono ? 'font-mono' : ''}`} value={text} onChange={(e) => onChange(e.target.value)} />
        }
      }}
    </Field>
  )
}

/** Keeps what was typed ("0." or "-") while passing on a number or null. */
function NumberInput({ value, onChange, ...p }: { id: string; value: number | null | undefined; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value))
  return (
    <Input
      {...p}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const n = Number(e.target.value.replace(',', '.'))
        onChange(e.target.value.trim() === '' ? null : n)
      }}
    />
  )
}
