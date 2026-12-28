import { ChevronDown, Search, X } from 'lucide-react'
import { useId, type ComponentProps, type ReactNode, type Ref } from 'react'
import { cn } from '@/lib/cn'
import { t } from '@/i18n'

const control =
  'h-9 w-full min-w-0 rounded-md border border-line-strong bg-bg px-2.5 text-sm text-text aria-invalid:border-danger disabled:opacity-60 pointer-coarse:h-11'

export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input className={cn(control, className)} {...p} />
export const Textarea = ({ className, ...p }: ComponentProps<'textarea'>) => (
  <textarea className={cn(control, 'h-auto min-h-18 py-2', className)} {...p} />
)
export const Select = ({ className, ...p }: ComponentProps<'select'>) => (
  <span className="relative block">
    <select className={cn(control, 'appearance-none pe-8', className)} {...p} />
    <ChevronDown aria-hidden className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
  </span>
)
export const Checkbox = ({ className, ...p }: Omit<ComponentProps<'input'>, 'type'>) => (
  <input type="checkbox" className={cn('checkbox size-4 shrink-0 cursor-pointer', className)} {...p} />
)

interface ControlProps {
  id: string
  'aria-invalid': true | undefined
  'aria-describedby': string | undefined
}
/** Label, hint and error wired to one control. */
export function Field({ label, hint, error, required, className, children }: {
  label: string
  hint?: ReactNode
  error?: string
  required?: boolean
  className?: string
  children: (props: ControlProps) => ReactNode
}) {
  const id = useId()
  const note = error ?? hint
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {label}
        {required && <span className="text-danger"> *</span>}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? `${id}-note` : undefined })}
      {note && (
        <p id={`${id}-note`} role={error ? 'alert' : undefined} className={cn('text-xs', error ? 'text-danger' : 'text-muted')}>
          {note}
        </p>
      )}
    </div>
  )
}

export function SearchInput({ value, onValueChange, label, className, inputRef, ...p }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: string
  onValueChange: (v: string) => void
  label: string
  inputRef?: Ref<HTMLInputElement>
}) {
  return (
    <span className={cn('relative block', className)}>
      <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <Input ref={inputRef} aria-label={label} placeholder={label} className="px-8" value={value} onChange={(e) => onValueChange(e.target.value)} {...p} />
      {value && (
        <button type="button" aria-label={t('Clear search')} onClick={() => onValueChange('')} className="absolute end-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-sm text-muted hover:text-text">
          <X className="size-3.5" />
        </button>
      )}
    </span>
  )
}
