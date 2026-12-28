import { keepPreviousData, queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from '@/lib/toast'
import { itemIssues, round, unitCbm, type ItemIssue } from '@/domain/cbm'
import { t } from '@/i18n'
import { api, type ItemQuery } from '@/services/api'
import { ConflictError, errorMessage } from '@/services/errors'
import type { ItemFields } from '@/services/mappers'
import type { ItemRow } from '@/services/models'
import { keys, STALE } from '@/services/queryKeys'
import type { Page } from '@/services/types'

export const PACKAGING_TYPES = ['Bag', 'Bag in Box', 'Bundle', 'Carton', 'Crate', 'Tray']

export const ISSUE_TEXT: Record<ItemIssue, string> = {
  missing_dimensions: 'Size is missing',
  missing_weight: 'Weight is missing',
  implausible_dimensions: 'Check the size, one side looks wrong',
  implausible_density: 'Check the weight, it does not fit the size',
}

export const itemsQuery = (q: ItemQuery) =>
  queryOptions({ queryKey: keys.items.list(q), queryFn: ({ signal }) => api.items.list(q, signal), staleTime: STALE.masters, placeholderData: keepPreviousData })

/** Item sizes feed order totals, so orders are refreshed with them. */
export const refreshItems = (client: QueryClient) =>
  Promise.all([keys.items.all, keys.orders.all, keys.attention, ['search']].map((queryKey) => client.invalidateQueries({ queryKey })))

/** The same derivation the server does, so the row is right before the reply arrives. */
export function withPatch(row: ItemRow, patch: Partial<ItemFields>): ItemRow {
  const next = { ...row, ...patch }
  const doc = { length_cm: next.lengthCm, width_cm: next.widthCm, height_cm: next.heightCm, weight_kg: next.weightKg }
  const cbm = unitCbm(doc)
  return { ...next, cbm: cbm && round(cbm, 6), issues: itemIssues(doc) }
}

export interface ItemConflict {
  error: ConflictError
  mine: ItemRow
  patch: Partial<ItemFields>
}

interface ItemEdit {
  row: ItemRow
  patch: Partial<ItemFields>
}
const ITEM_UPDATE = ['item-update'] as const

export function useItemUpdate(onConflict: (c: ItemConflict) => void) {
  const client = useQueryClient()
  /** Timestamps our own saves produced. The next queued edit continues from there. */
  const [saved] = useState(() => new Map<string, string>())
  const replace = (id: string, next: (row: ItemRow) => ItemRow) =>
    client.setQueriesData<Page<ItemRow>>({ queryKey: keys.items.lists }, (page) => page && { ...page, rows: page.rows.map((r) => (r.id === id ? next(r) : r)) })
  /** Edits of the same item that wait behind the current one and must stay visible. */
  const queued = (current: ItemEdit) =>
    client.getMutationCache().findAll({ mutationKey: ITEM_UPDATE, status: 'pending' }).map((m) => m.state.variables as ItemEdit).filter((v) => v !== current && v.row.id === current.row.id)

  return useMutation({
    mutationKey: ITEM_UPDATE,
    // One save at a time, in the order they were typed.
    scope: { id: 'item-update' },
    mutationFn: ({ row, patch }: ItemEdit) => {
      const own = saved.get(row.id)
      const modified = own && row.modified && own > row.modified ? own : row.modified
      return api.items.update({ id: row.id, modified }, patch)
    },
    async onMutate({ row, patch }) {
      replace(row.id, (r) => withPatch(r, patch))
      await client.cancelQueries({ queryKey: keys.items.lists })
    },
    onSuccess(item, edit) {
      if (item.modified) saved.set(item.id, item.modified)
      replace(item.id, () => queued(edit).reduce((r, e) => withPatch(r, e.patch), item))
    },
    onError(e, { row, patch }) {
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, row[k as keyof ItemFields]])) as Partial<ItemFields>
      replace(row.id, (r) => withPatch(r, before))
      if (e instanceof ConflictError) onConflict({ error: e, mine: row, patch })
      else toast.error(t('{0} was not saved: {1}', row.code, errorMessage(e)))
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: keys.orders.all })
      void client.invalidateQueries({ queryKey: keys.attention })
    },
  })
}
