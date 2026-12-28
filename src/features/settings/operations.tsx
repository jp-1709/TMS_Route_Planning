import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ErrorState, Skeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/form'
import { TagInput, ToggleGroup } from '@/components/ui/tag-input'
import { refreshMasters, settingsQuery } from '@/features/masters/queries'
import { t } from '@/i18n'
import { toast } from '@/lib/toast'
import { api } from '@/services/api'
import { camelFields } from '@/services/camel'
import { ApiError, ConflictError, errorMessage } from '@/services/errors'
import type { SettingsModel } from '@/services/models'
import { ROLES, type Role } from '@/services/types'

export function OperationsSettings() {
  const { data, error, refetch } = useQuery(settingsQuery)
  // The form keeps the version it started from. A background refresh must not replace what is being typed.
  const [round, setRound] = useState(0)
  if (error && !data) return <ErrorState error={error} onRetry={() => void refetch()} />
  if (!data) return <div className="space-y-3 p-5"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-40" /><Skeleton className="h-9 w-64" /></div>
  return <SettingsForm key={round} initial={data} onFresh={() => setRound((n) => n + 1)} />
}

function SettingsForm({ initial, onFresh }: { initial: SettingsModel; onFresh: () => void }) {
  const client = useQueryClient()
  const [saved] = useState(initial)
  const [reasons, setReasons] = useState(saved.delayReasons)
  const [minutes, setMinutes] = useState(String(saved.lateThresholdMinutes))
  const [roles, setRoles] = useState<string[]>(saved.capacityOverrideRoles)
  const next = { delayReasons: reasons, lateThresholdMinutes: minutes.trim() ? Number(minutes) : NaN, capacityOverrideRoles: roles as Role[] }
  const changed = JSON.stringify(next) !== JSON.stringify({ delayReasons: saved.delayReasons, lateThresholdMinutes: saved.lateThresholdMinutes, capacityOverrideRoles: saved.capacityOverrideRoles })
  const save = useMutation({
    mutationFn: () => api.settings.update(saved, next),
    onSuccess: (doc) => {
      client.setQueryData(settingsQuery.queryKey, doc)
      toast.success(t('Settings saved'))
      onFresh()
    },
  })
  const errors = save.error instanceof ApiError ? camelFields(save.error.fields) : {}
  const err = (k: string) => errors[k] && t(errors[k])
  return (
    <form
      className="space-y-5 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      {save.error && (
        <div role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">
          {errorMessage(save.error)}
          {save.error instanceof ConflictError && <button type="button" className="ms-2 font-medium underline" onClick={() => void refreshMasters(client).then(onFresh)}>{t('Load the latest version')}</button>}
        </div>
      )}
      <Field label={t('Delay reasons')} required error={err('delayReasons')} hint={t('Offered when a late trip is closed. "Other" always asks for a note.')}>
        {(p) => <TagInput {...p} label={t('Delay reason')} value={reasons} onChange={setReasons} />}
      </Field>
      <Field label={t('A trip is late after (minutes)')} required error={err('lateThresholdMinutes')} hint={t('Counted against the planned duration. Above this, a reason is required.')} className="max-w-64">
        {(p) => <Input {...p} inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />}
      </Field>
      <Field label={t('Roles that may override truck capacity')} required error={err('capacityOverrideRoles')} hint={t('Each override needs a typed reason and is logged on the trip.')}>
        {(p) => <ToggleGroup {...p} label={t('Roles that may override truck capacity')} value={roles} onChange={setRoles} options={ROLES.map((r) => ({ value: r, label: t(r) }))} />}
      </Field>
      <Button variant="accent" type="submit" disabled={!changed || save.isPending}>{save.isPending ? t('Saving') : t('Save')}</Button>
    </form>
  )
}
