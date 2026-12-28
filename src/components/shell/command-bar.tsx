import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Command } from 'cmdk'
import { ClipboardList, Package, Plus, Search } from 'lucide-react'
import { Dialog as RD } from 'radix-ui'
import { useState } from 'react'
import { t } from '@/i18n'
import { useDebounced } from '@/lib/hooks'
import { api } from '@/services/api'
import { errorMessage } from '@/services/errors'
import { keys } from '@/services/queryKeys'
import { StatusBadge } from '../data/chips'
import { NAV } from './nav'

const row = 'flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 text-sm data-[selected=true]:bg-selected [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted'
const group = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted'

export default function CommandBar({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('')
  const needle = useDebounced(text.trim())
  const navigate = useNavigate()
  const { data, isFetching, error } = useQuery({
    queryKey: keys.search(needle),
    enabled: needle.length >= 2,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const [orders, items] = await Promise.all([
        api.orders.list({ tab: 'all', search: needle, page: 1, size: 6 }, signal),
        api.items.list({ search: needle, page: 1, size: 5 }, signal),
      ])
      return { orders: orders.rows, items: items.rows }
    },
  })
  const go = (run: () => void) => () => {
    onClose()
    run()
  }
  const lower = text.trim().toLowerCase()
  const screens = NAV.filter((n) => !lower || t(n.label).toLowerCase().includes(lower))
  const results = needle.length >= 2 ? data : undefined
  const nothing = needle.length >= 2 && !isFetching && !error && !screens.length && !results?.orders.length && !results?.items.length

  return (
    <RD.Root open onOpenChange={onClose}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-50 bg-scrim" />
        <RD.Content data-modal="true" aria-describedby={undefined} className="fixed inset-x-3 top-[10dvh] z-50 mx-auto max-w-xl animate-[pop-in_150ms_ease-out] overflow-hidden rounded-lg border border-line-strong bg-surface shadow-2xl outline-none">
          <RD.Title className="sr-only">{t('Search and commands')}</RD.Title>
          <Command shouldFilter={false} label={t('Search and commands')}>
            <div className="flex items-center gap-3 border-b px-4">
              <Search aria-hidden className="size-4 text-muted" />
              <Command.Input value={text} onValueChange={setText} placeholder={t('Order, reference, outlet, item or screen')} className="h-13 flex-1 bg-transparent text-lg outline-none" />
              {isFetching && <span className="text-xs text-muted">{t('Searching')}</span>}
            </div>
            <Command.List className="max-h-[60dvh] overflow-y-auto p-2">
              {error && <p role="alert" className="px-3 py-2 text-danger">{errorMessage(error)}</p>}
              {nothing && <p className="px-3 py-6 text-center text-muted">{t('Nothing found for “{0}”.', needle)}</p>}
              {!!results?.orders.length && (
                <Command.Group heading={t('Orders')} className={group}>
                  {results.orders.map((o) => (
                    <Command.Item key={o.id} value={`order-${o.id}`} className={row} onSelect={go(() => void navigate({ to: '/orders', search: { tab: 'all', q: o.id, open: o.id } }))}>
                      <ClipboardList />
                      <span className="font-mono">{o.id}</span>
                      <span className="min-w-0 flex-1 truncate text-muted">{o.reference}, {o.outletName}</span>
                      <StatusBadge status={o.status} />
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {!!results?.items.length && (
                <Command.Group heading={t('Items')} className={group}>
                  {results.items.map((i) => (
                    <Command.Item key={i.id} value={`item-${i.id}`} className={row} onSelect={go(() => void navigate({ to: '/masters/items', search: { q: i.code, open: i.id } }))}>
                      <Package />
                      <span className="font-mono">{i.code}</span>
                      <span className="min-w-0 flex-1 truncate text-muted">{i.description}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {!lower && (
                <Command.Group heading={t('Actions')} className={group}>
                  <Command.Item value="new-order" className={row} onSelect={go(() => void navigate({ to: '/orders', search: { create: true } }))}><Plus /> {t('New order')}</Command.Item>
                </Command.Group>
              )}
              {screens.length > 0 && (
                <Command.Group heading={t('Screens')} className={group}>
                  {screens.map(({ to, label, icon: Icon }) => (
                    <Command.Item key={to} value={`screen-${to}`} className={row} onSelect={go(() => void navigate({ to }))}><Icon /> {t(label)}</Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}
