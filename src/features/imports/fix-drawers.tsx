import { useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { MasterForm } from '@/features/masters/master-form'
import { OUTLET_BLANK, useOutletFields } from '@/features/masters/outlet-config'
import { api } from '@/services/api'
import type { ItemRow } from '@/services/models'

const ItemDrawer = lazy(() => import('@/features/items/item-form'))

export type Fix = { kind: 'item' | 'outlet' | 'item_data'; code: string }

/** Adds or completes a master record on top of the import, which stays as it is behind the drawer. */
export function FixDrawer({ fix, onClose, onItem, onOutlet }: { fix: Fix; onClose: () => void; onItem: (i: ItemRow) => void; onOutlet: () => void }) {
  if (fix.kind === 'outlet') return <OutletDrawer code={fix.code} onClose={onClose} onSaved={onOutlet} />
  return <Suspense>{fix.kind === 'item' ? <ItemDrawer newCode={fix.code} onClose={onClose} onSaved={onItem} /> : <ExistingItem code={fix.code} onClose={onClose} onSaved={onItem} />}</Suspense>
}

function ExistingItem({ code, onClose, onSaved }: { code: string; onClose: () => void; onSaved: (i: ItemRow) => void }) {
  const { data } = useQuery({ queryKey: ['items', 'by-code', code], queryFn: async ({ signal }) => (await api.items.list({ search: code, page: 1, size: 50 }, signal)).rows.find((i) => i.code === code) ?? null })
  return data ? <ItemDrawer id={data.id} onClose={onClose} onSaved={onSaved} onConflict={onClose} /> : null
}

function OutletDrawer({ code, onClose, onSaved }: { code: string; onClose: () => void; onSaved: () => void }) {
  const client = useQueryClient()
  const fields = useOutletFields()
  return (
    <MasterForm resource={api.resources.outlets} noun="outlet" fields={fields} blank={{ ...OUTLET_BLANK, name: code }} onClose={onClose} onSaved={() => {
      void client.invalidateQueries({ queryKey: ['imports'] })
      onSaved()
    }} />
  )
}
