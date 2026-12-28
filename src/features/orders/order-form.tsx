import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Command } from 'cmdk'
import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useFieldArray, useForm, useWatch, type Control } from 'react-hook-form'
import { toast } from '@/lib/toast'
import { z } from 'zod'
import { CargoChip, Warn } from '@/components/data/chips'
import { useSession } from '@/components/shell/app-shell'
import { Button } from '@/components/ui/button'
import { Field, Input, Select, Textarea } from '@/components/ui/form'
import { Sheet } from '@/components/ui/overlay'
import { loadTotals } from '@/domain/cbm'
import { t } from '@/i18n'
import { fmtCbm, fmtDate, fmtInt, fmtKg } from '@/lib/format'
import { useDebounced } from '@/lib/hooks'
import { addDays } from '@/lib/time'
import { api } from '@/services/api'
import { ApiError, errorMessage } from '@/services/errors'
import type { ItemRow, OrderDetail } from '@/services/models'
import { keys, STALE } from '@/services/queryKeys'
import { CARGO_TYPES } from '@/services/types'
import { outletsQuery, refreshOrders } from './queries'

const schema = z.object({
  reference: z.string().trim().min(1, 'Enter a reference number.'),
  outlet: z.string().min(1, 'Choose an outlet.'),
  shipmentDate: z.string().min(1, 'Choose a date.'),
  category: z.enum(['Delivery', 'Pickup']),
  remarks: z.string(),
  lines: z
    .array(
      z.object({
        itemCode: z.string(),
        description: z.string(),
        cargoType: z.enum(CARGO_TYPES),
        cbm: z.number().nullable(),
        weight_kg: z.number().nullable(),
        qty: z.number({ error: 'Enter a quantity.' }).int('Whole units only.').positive('Must be above 0.'),
      }),
    )
    .min(1, 'Add at least one item.'),
})
type Values = z.infer<typeof schema>

export default function OrderForm({ source, onClose, onCreated }: { source?: OrderDetail; onClose: () => void; onCreated: (id: string) => void }) {
  const client = useQueryClient()
  const today = useSession().data?.today ?? ''
  const { data: outlets = [] } = useQuery(outletsQuery)
  const [failure, setFailure] = useState<string>()
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      reference: '',
      outlet: source?.outletCode ?? '',
      shipmentDate: today && addDays(today, 1),
      category: source?.category ?? 'Delivery',
      remarks: source?.remarks ?? '',
      lines: source?.items.map((l) => ({ itemCode: l.itemCode, description: l.description, cargoType: l.cargoType, cbm: l.unitCbm, weight_kg: l.unitWeightKg, qty: l.qty })) ?? [],
    },
  })
  const { register, handleSubmit, control, setError, setFocus, formState: { errors, isSubmitting, isDirty } } = form
  // Browsers draw date inputs in the device's own format, so the unambiguous form stands below.
  const shipmentDate = useWatch({ control, name: 'shipmentDate' })
  const lines = useFieldArray({ control, name: 'lines' })
  const brands = useMemo(() => {
    const groups = new Map<string, typeof outlets>()
    for (const o of outlets) groups.set(o.brandName, [...(groups.get(o.brandName) ?? []), o])
    return [...groups]
  }, [outlets])

  const close = () => {
    // Losing a half-typed order to a stray Esc is worse than one extra press.
    if (isDirty && !confirmClose) return setConfirmClose(true)
    onClose()
  }
  const [confirmClose, setConfirmClose] = useState(false)

  const submit = handleSubmit(async (v) => {
    setFailure(undefined)
    try {
      const id = await api.orders.create({ ...v, lines: v.lines.map((l) => ({ itemCode: l.itemCode, qty: l.qty })) })
      toast.success(t('Order {0} created', id))
      void refreshOrders(client)
      onCreated(id)
    } catch (e) {
      const fields = e instanceof ApiError ? e.fields : {}
      if (fields.reference_number) setError('reference', { message: fields.reference_number }, { shouldFocus: true })
      if (fields.outlet) setError('outlet', { message: fields.outlet })
      if (fields.shipment_date) setError('shipmentDate', { message: fields.shipment_date })
      if (!fields.reference_number && !fields.outlet && !fields.shipment_date) setFailure(errorMessage(e))
    }
  })
  const msg = (m: string | undefined) => m && t(m)

  return (
    <Sheet
      open
      onOpenChange={close}
      className="max-w-2xl"
      title={source ? t('Duplicate order {0}', source.id) : t('New order')}
      description={t('For late orders that did not come from the warehouse system.')}
      footer={
        confirmClose ? (
          <>
            <p role="alert" className="me-auto font-medium">{t('Discard this order?')}</p>
            <Button autoFocus onClick={() => setConfirmClose(false)}>{t('Keep editing')}</Button>
            <Button variant="danger" onClick={onClose}>{t('Discard')}</Button>
          </>
        ) : (
          <>
            <Totals control={control} />
            <Button onClick={close}>{t('Cancel')}</Button>
            <Button variant="accent" type="submit" form="order-form" disabled={isSubmitting}>{isSubmitting ? t('Creating') : t('Create order')}</Button>
          </>
        )
      }
    >
      <form id="order-form" noValidate onSubmit={(e) => void submit(e)} className="grid gap-4 p-5 sm:grid-cols-2">
        {failure && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{failure}</p>}
        <Field label={t('Reference No.')} required error={msg(errors.reference?.message)}>
          {(p) => <Input {...p} {...register('reference')} autoFocus autoComplete="off" className="font-mono" />}
        </Field>
        <Field label={t('Shipment date')} required hint={shipmentDate && fmtDate(shipmentDate)} error={msg(errors.shipmentDate?.message)}>
          {(p) => <Input {...p} {...register('shipmentDate')} type="date" min={today} />}
        </Field>
        <Field label={t('Outlet')} required error={msg(errors.outlet?.message)}>
          {(p) => (
            <Select {...p} {...register('outlet')} key={outlets.length}>
              <option value="">{t('Choose an outlet')}</option>
              {brands.map(([name, list]) => (
                <optgroup key={name} label={name}>{list.map((o) => <option key={o.code} value={o.code}>{o.name} ({o.region})</option>)}</optgroup>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('Category')}>
          {(p) => <Select {...p} {...register('category')}><option value="Delivery">{t('Delivery')}</option><option value="Pickup">{t('Pickup')}</option></Select>}
        </Field>
        <Field label={t('Remarks')} className="sm:col-span-2">{(p) => <Textarea {...p} {...register('remarks')} />}</Field>

        <section className="sm:col-span-2" aria-label={t('Items')}>
          <h3 className="mb-2 font-semibold">{t('Items')}</h3>
          <ItemPicker
            onPick={(i) => {
              const at = form.getValues('lines').findIndex((l) => l.itemCode === i.code)
              if (at < 0) lines.append({ itemCode: i.code, description: i.description, cargoType: i.cargoType, cbm: i.cbm, weight_kg: i.weightKg, qty: 1 }, { focusName: `lines.${lines.fields.length}.qty` })
              else setFocus(`lines.${at}.qty`)
            }}
          />
          {(errors.lines?.message ?? errors.lines?.root?.message) && <p role="alert" className="mt-2 text-xs text-danger">{msg(errors.lines?.message ?? errors.lines?.root?.message)}</p>}
          <ul className="mt-2 divide-y">
            {lines.fields.map((l, i) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="flex items-center gap-2"><span className="font-mono text-sm">{l.itemCode}</span> <CargoChip type={l.cargoType} /></p>
                  <p className="truncate text-xs text-muted">{l.description}</p>
                  {(l.cbm === null || l.weight_kg === null) && <p className="text-xs"><Warn>{t('No size or weight in the Item Master')}</Warn></p>}
                  {errors.lines?.[i]?.qty && <p role="alert" className="text-xs text-danger">{msg(errors.lines[i].qty.message)}</p>}
                </div>
                <Input type="number" inputMode="numeric" min={1} className="w-24 text-end" aria-label={t('Quantity of {0}', l.itemCode)} aria-invalid={errors.lines?.[i]?.qty ? true : undefined} {...register(`lines.${i}.qty`, { valueAsNumber: true })} />
                <Button variant="ghost" size="icon" aria-label={t('Remove {0}', l.itemCode)} onClick={() => lines.remove(i)}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        </section>
      </form>
    </Sheet>
  )
}

function Totals({ control }: { control: Control<Values> }) {
  const lines = useWatch({ control, name: 'lines' })
  const sum = loadTotals(lines.map((l) => ({ ...l, qty: Number.isFinite(l.qty) ? l.qty : 0 })))
  return (
    <p className="me-auto text-sm text-muted" aria-live="polite">
      {t('{0} units, {1} m³, {2} kg', fmtInt(sum.total_qty), fmtCbm(sum.total_cbm), fmtKg(sum.total_weight_kg))}
    </p>
  )
}

function ItemPicker({ onPick }: { onPick: (item: ItemRow) => void }) {
  const [text, setText] = useState('')
  const needle = useDebounced(text.trim(), 250)
  const { data, isFetching, error } = useQuery({
    queryKey: keys.items.lookup(needle),
    enabled: needle.length >= 2,
    staleTime: STALE.masters,
    queryFn: ({ signal }) => api.items.list({ search: needle, page: 1, size: 8 }, signal),
  })
  const open = text.trim().length >= 2
  return (
    <Command shouldFilter={false} label={t('Add an item')} className="rounded-md border border-line-strong bg-bg">
      <div className="flex items-center gap-2 px-2.5">
        <Plus aria-hidden className="size-4 text-muted" />
        <Command.Input value={text} onValueChange={setText} placeholder={t('Add an item by number or description')} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none" />
      </div>
      <Command.List className={open ? 'max-h-64 overflow-y-auto border-t p-1' : 'hidden'}>
        {error && <p role="alert" className="p-2 text-danger">{errorMessage(error)}</p>}
        {isFetching && !data && <p className="p-2 text-muted">{t('Searching')}</p>}
        {data?.rows.length === 0 && <p className="p-2 text-muted">{t('No item matches.')}</p>}
        {data?.rows.map((i) => (
          <Command.Item
            key={i.id}
            value={i.id}
            onSelect={() => {
              onPick(i)
              setText('')
            }}
            className="flex min-h-9 cursor-pointer items-center gap-3 rounded-sm px-2 text-sm data-[selected=true]:bg-selected"
          >
            <span className="font-mono">{i.code}</span>
            <span className="min-w-0 flex-1 truncate text-muted">{i.description}</span>
            <CargoChip type={i.cargoType} />
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  )
}
