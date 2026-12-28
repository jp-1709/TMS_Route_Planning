import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bookmark, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/form'
import { Popover } from '@/components/ui/overlay'
import { t } from '@/i18n'
import { api } from '@/services/api'
import { errorMessage } from '@/services/errors'
import type { SavedView } from '@/services/types'
import { keys } from '@/services/queryKeys'

/** Named filter, sort and column sets, kept on the server so they follow the user between devices. */
export function SavedViews<S extends object>({ screen, current, onApply }: { screen: SavedView['screen']; current: () => S; onApply: (state: S) => void }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const { data = [] } = useQuery({ queryKey: keys.views(screen), queryFn: () => api.views.list(screen) })
  const refresh = () => client.invalidateQueries({ queryKey: keys.views(screen) })
  const onError = (e: unknown) => void toast.error(errorMessage(e))
  const save = useMutation({
    mutationFn: () => api.views.save(screen, label.trim(), JSON.stringify(current())),
    onSuccess: () => {
      toast.success(t('View “{0}” saved', label.trim()))
      setLabel('')
    },
    onError,
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: api.views.remove, onError, onSettled: refresh })
  return (
    <Popover open={open} onOpenChange={setOpen} label={t('Saved views')} align="end" trigger={<Button><Bookmark /> <span className="max-md:sr-only">{t('Views')}</span></Button>}>
      <h2 className="font-semibold">{t('Saved views')}</h2>
      {!data.length && <p className="mt-1 text-xs text-muted">{t('Set filters, sorting and columns, then save them here under a name.')}</p>}
      <ul className="mt-2">
        {data.map((v) => (
          <li key={v.id} className="flex items-center gap-1">
            <button
              type="button"
              className="min-h-8 min-w-0 flex-1 truncate rounded-sm px-2 text-start hover:bg-selected"
              onClick={() => {
                onApply(JSON.parse(v.state) as S)
                setOpen(false)
              }}
            >
              {v.label}
            </button>
            <Button variant="ghost" size="sm" aria-label={t('Delete view {0}', v.label)} onClick={() => remove.mutate(v.id)}><Trash2 /></Button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (label.trim()) save.mutate()
        }}
      >
        <Input aria-label={t('Name of the view')} placeholder={t('Name of the view')} value={label} onChange={(e) => setLabel(e.target.value)} />
        <Button type="submit" variant="primary" disabled={!label.trim() || save.isPending}>{t('Save')}</Button>
      </form>
    </Popover>
  )
}
