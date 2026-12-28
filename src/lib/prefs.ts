import { createStore, useStore } from './store'

/** Display preferences only. Customer data and credentials never go to browser storage. */
export interface Prefs {
  theme: 'dark' | 'light'
  railCollapsed: boolean
  /** Per screen: column id to shown/hidden. Columns not listed are fitted automatically. */
  columns: Record<string, Record<string, boolean>>
}
const KEY = 'ils-tms.prefs'
const DEFAULTS: Prefs = { theme: 'dark', railCollapsed: false, columns: {} }

function load(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) }
  } catch {
    return DEFAULTS
  }
}

const store = createStore<Prefs>(typeof window === 'undefined' ? DEFAULTS : load())

export function applyTheme() {
  document.documentElement.classList.toggle('light', store.get().theme === 'light')
}
export function setPrefs(patch: Partial<Prefs>) {
  store.set((p) => ({ ...p, ...patch }))
  applyTheme()
  try {
    localStorage.setItem(KEY, JSON.stringify(store.get()))
  } catch {
    // Storage can be blocked. The preference then lasts until reload.
  }
}
export const usePref = <K extends keyof Prefs>(key: K): Prefs[K] => useStore(store, (p) => p[key])
export const getPref = <K extends keyof Prefs>(key: K): Prefs[K] => store.get()[key]
