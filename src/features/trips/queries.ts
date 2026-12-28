import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useSession } from '@/components/shell/app-shell'
import { refreshOrders } from '@/features/orders/queries'
import { t } from '@/i18n'
import { toast } from '@/lib/toast'
import { minutesBetween, addMinutes } from '@/lib/time'
import { api, type TripQuery, type TripRef } from '@/services/api'
import { ConflictError, errorMessage } from '@/services/errors'
import type { TripModel } from '@/services/models'
import { keys, STALE } from '@/services/queryKeys'

export const tripsQuery = (q: TripQuery) => queryOptions({ queryKey: keys.tripList(q), queryFn: ({ signal }) => api.trips.list(q, signal), staleTime: STALE.board, placeholderData: keepPreviousData })
export const tripQuery = (id: string) => queryOptions({ queryKey: keys.trip(id), queryFn: ({ signal }) => api.trips.get(id, signal), staleTime: STALE.board })

/** One step in the life of a trip. It uses the newest copy, so trying again after a conflict works. */
export function useTripStep<A>(id: string, run: (ref: TripRef, args: A) => Promise<TripModel>, done: (trip: TripModel) => void) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (args: A) => run(client.getQueryData<TripModel>(keys.trip(id))!, args),
    onSuccess(trip) {
      client.setQueryData(keys.trip(id), trip)
      void client.invalidateQueries({ queryKey: ['trips', 'list'] })
      void client.invalidateQueries({ queryKey: keys.plans })
      void client.invalidateQueries({ queryKey: keys.masters })
      void refreshOrders(client)
      done(trip)
    },
    onError: (e) => (e instanceof ConflictError ? client.invalidateQueries({ queryKey: keys.trip(id) }) : undefined),
  })
}

/** Check marks show at once. They are sent one after the other and taken back when the server refuses. */
export function useLoadCheck(id: string) {
  const client = useQueryClient()
  const set = (loaded: (l: string[]) => string[]) => client.setQueryData<TripModel>(keys.trip(id), (x) => x && { ...x, loaded: loaded(x.loaded) })
  const mark = (keysToMark: string[], on: boolean) => set((l) => (on ? [...new Set([...l, ...keysToMark])] : l.filter((k) => !keysToMark.includes(k))))
  const { mutate } = useMutation({
    scope: { id: `check ${id}` },
    mutationFn: (v: { keys: string[]; on: boolean }) => api.trips.check(id, v.keys, v.on),
    onError(e, v) {
      mark(v.keys, !v.on)
      toast.error(t('Not saved: {0}', errorMessage(e)))
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ['trips', 'list'] }),
  })
  return (keysToMark: string[], on: boolean) => {
    void client.cancelQueries({ queryKey: keys.trip(id) })
    // Before the request, so the box never jumps back under the finger.
    mark(keysToMark, on)
    mutate({ keys: keysToMark, on })
  }
}

/** Current time in Oman by the server's clock, to the minute. */
export function useClock() {
  const { data, dataUpdatedAt } = useSession()
  return useCallback(() => {
    const now = data?.now
    const device = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Muscat', dateStyle: 'short', timeStyle: 'medium' }).format(new Date())
    return `${(now ? addMinutes(now, Math.floor((Date.now() - dataUpdatedAt) / 60_000)) : device).slice(0, 16)}:00`
  }, [data, dataUpdatedAt])
}
/** What a time field starts with: the clock when it can be true, otherwise the plan. */
export const startValue = (clock: string, planned: string) => (Math.abs(minutesBetween(planned, clock)) < 12 * 60 ? clock : planned).slice(11, 16)
