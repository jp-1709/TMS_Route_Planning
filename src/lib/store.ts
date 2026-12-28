import { useCallback, useSyncExternalStore } from 'react'

/** Minimal external store. Components subscribe to a slice, so one change re-renders only what reads it. */
export function createStore<T>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set(next: T | ((prev: T) => T)) {
      const value = typeof next === 'function' ? (next as (prev: T) => T)(state) : next
      if (Object.is(value, state)) return
      state = value
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
  }
}
export type Store<T> = ReturnType<typeof createStore<T>>

/** The selector must return a primitive or a stable reference. */
export function useStore<T, S>(store: Store<T>, selector: (state: T) => S): S {
  const read = useCallback(() => selector(store.get()), [store, selector])
  return useSyncExternalStore(store.subscribe, read, read)
}
