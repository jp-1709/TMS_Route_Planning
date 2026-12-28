import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from '@/lib/toast'
import { z } from 'zod'
import { ErrorState, Skeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/form'
import { Sheet } from '@/components/ui/overlay'
import { itemIssues, unitCbm } from '@/domain/cbm'
import { t } from '@/i18n'
import { EMPTY } from '@/lib/format'
import { api } from '@/services/api'
import { ApiError, ConflictError, errorMessage } from '@/services/errors'
import type { ItemFields } from '@/services/mappers'
import type { ItemRow } from '@/services/models'
import { keys } from '@/services/queryKeys'
import { CARGO_TYPES } from '@/services/types'
import { FIELD_LABEL, EDITABLE } from './inline-number'
import { ISSUE_TEXT, PACKAGING_TYPES, refreshItems, type ItemConflict } from './queries'

const optional = z.number().positive('Must be above 0.').nullable()
const schema = z.object({
  code: z.string().trim().min(1, 'Enter an item number.'),
  description: z.string().trim().min(1, 'Enter a description.'),
  packagingType: z.string(),
  cargoType: z.enum(CARGO_TYPES),
  lengthCm: optional,
  widthCm: optional,
  heightCm: optional,
  weightKg: optional,
})
type Values = z.infer<typeof schema>
const toNumber = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v))

interface Props {
  onClose: () => void
  onSaved: (row: ItemRow) => void
  /** Not needed when adding. */
  onConflict?: (c: ItemConflict) => void
}

/** Opens by id, so a shared link works even when the item is not on the current page. */
export default function ItemDrawer({ id, ...rest }: Props & { id?: string; newCode?: string }) {
  const { data, error, refetch } = useQuery({
    queryKey: keys.items.detail(id ?? ''),
    enabled: !!id,
    // Always the latest copy: this form is about to save over it.
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) => api.items.get(id!, signal),
  })
  if (!id) return <ItemForm {...rest} />
  if (data) return <ItemForm item={data} {...rest} />
  return (
    <Sheet open onOpenChange={rest.onClose} title={<span className="font-mono">{id}</span>}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <div className="grid gap-4 p-5"><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-24" /></div>}
    </Sheet>
  )
}

function ItemForm({ item, newCode, onClose, onSaved, onConflict }: Props & { item?: ItemRow; newCode?: string }) {
  const client = useQueryClient()
  // A background refetch must not swap the timestamp under a half-edited form.
  const [base] = useState(item)
  const [failure, setFailure] = useState<string>()
  const { register, handleSubmit, control, setError, formState: { errors, isSubmitting, dirtyFields } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: base ?? { code: newCode ?? '', description: '', packagingType: 'Carton', cargoType: 'Dry', lengthCm: null, widthCm: null, heightCm: null, weightKg: null },
  })
  const submit = handleSubmit(async ({ code, ...fields }) => {
    setFailure(undefined)
    try {
      let saved: ItemRow
      if (base) {
        const patch = Object.fromEntries(Object.entries(fields).filter(([k]) => dirtyFields[k as keyof Values])) as Partial<ItemFields>
        if (!Object.keys(patch).length) return onClose()
        try {
          saved = await api.items.update(base, patch)
        } catch (e) {
          if (e instanceof ConflictError) return onConflict?.({ error: e, mine: base, patch })
          throw e
        }
      } else saved = await api.items.create(code, fields)
      toast.success(base ? t('Item {0} saved', saved.code) : t('Item {0} added', saved.code))
      void refreshItems(client)
      onSaved(saved)
    } catch (e) {
      if (e instanceof ApiError && e.fields.item_code) setError('code', { message: e.fields.item_code }, { shouldFocus: true })
      else setFailure(errorMessage(e))
    }
  })
  const msg = (m: string | undefined) => m && t(m)
  const [lengthCm, widthCm, heightCm, weightKg] = useWatch({ control, name: ['lengthCm', 'widthCm', 'heightCm', 'weightKg'] })
  const live = { length_cm: lengthCm, width_cm: widthCm, height_cm: heightCm, weight_kg: weightKg }
  const cbm = unitCbm(live)

  return (
    <Sheet
      open
      onOpenChange={onClose}
      title={base ? <span className="font-mono">{base.code}</span> : t('New item')}
      description={base?.description ?? t('Orders use the size and weight entered here.')}
      footer={
        <>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="accent" type="submit" form="item-form" disabled={isSubmitting}>{isSubmitting ? t('Saving') : base ? t('Save item') : t('Add item')}</Button>
        </>
      }
    >
      <form id="item-form" noValidate onSubmit={(e) => void submit(e)} className="grid grid-cols-2 gap-4 p-5">
        {failure && <p role="alert" className="col-span-2 rounded-md bg-danger-bg px-3 py-2 text-danger">{failure}</p>}
        <Field label={t('Item Number')} required error={msg(errors.code?.message)} hint={base ? t('The number cannot be changed.') : undefined} className="col-span-2">
          {(p) => <Input {...p} {...register('code')} readOnly={!!base} autoFocus={!base && !newCode} autoComplete="off" className="font-mono read-only:opacity-60" />}
        </Field>
        <Field label={t('Description')} required error={msg(errors.description?.message)} className="col-span-2">
          {(p) => <Input {...p} {...register('description')} autoFocus={!!base || !!newCode} />}
        </Field>
        <Field label={t('Packaging Type')}>
          {(p) => <Select {...p} {...register('packagingType')}>{[...new Set([...PACKAGING_TYPES, ...(base ? [base.packagingType] : [])])].map((x) => <option key={x} value={x}>{t(x)}</option>)}</Select>}
        </Field>
        <Field label={t('Cargo Type')}>
          {(p) => <Select {...p} {...register('cargoType')}>{CARGO_TYPES.map((x) => <option key={x} value={x}>{t(x)}</option>)}</Select>}
        </Field>
        {EDITABLE.map((f) => (
          <Field key={f} label={t(FIELD_LABEL[f])} error={msg(errors[f]?.message)}>
            {(p) => <Input {...p} {...register(f, { setValueAs: toNumber })} type="number" step="any" min={0} inputMode="decimal" />}
          </Field>
        ))}
        <div className="col-span-2 rounded-md border bg-raised p-3">
          <p className="flex justify-between"><span className="text-muted">{t('CBM per unit')}</span> <strong>{cbm === null ? EMPTY : `${cbm.toFixed(6)} m³`}</strong></p>
          {itemIssues(live).map((i) => <p key={i} className="mt-1 flex items-center gap-1.5 text-sm text-warning"><TriangleAlert aria-hidden className="size-3.5" /> {t(ISSUE_TEXT[i])}</p>)}
        </div>
      </form>
    </Sheet>
  )
}
