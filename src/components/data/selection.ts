import { useCallback, useState } from 'react'
import { createStore, useStore, type Store } from '@/lib/store'

export type Selection<T> = Store<ReadonlyMap<string, T>>

export const useSelection = <T,>(): Selection<T> => useState(() => createStore<ReadonlyMap<string, T>>(new Map()))[0]
export const useIsSelected = <T,>(s: Selection<T>, id: string) => useStore(s, useCallback((m: ReadonlyMap<string, T>) => m.has(id), [id]))
const identity = <T,>(m: T) => m
export const useSelectionMap = <T,>(s: Selection<T>) => useStore(s, identity<ReadonlyMap<string, T>>)

export function toggle<T>(s: Selection<T>, id: string, row: T, on?: boolean) {
  s.set((m) => {
    const next = new Map(m)
    if (on ?? !m.has(id)) next.set(id, row)
    else next.delete(id)
    return next
  })
}
