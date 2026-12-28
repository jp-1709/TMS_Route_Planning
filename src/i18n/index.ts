import { useSyncExternalStore } from 'react'

/**
 * Source-string translation, the same model as Frappe's `__()`: the English text is the key,
 * `{0}` marks a value. A translation is a plain `{ source: translation }` map, so Frappe's
 * translation files can be loaded as they are.
 */
type Messages = Record<string, string>

let locale = 'en'
let dir: 'ltr' | 'rtl' = 'ltr'
let messages: Messages = {}
let version = 0
const listeners = new Set<() => void>()

export function setLocale(next: { locale?: string; dir?: 'ltr' | 'rtl'; messages?: Messages }) {
  locale = next.locale ?? locale
  dir = next.dir ?? dir
  messages = next.messages ?? messages
  version++
  document.documentElement.lang = locale
  document.documentElement.dir = dir
  listeners.forEach((l) => l())
}

export function t(source: string, ...params: (string | number)[]): string {
  const text = messages[source] ?? source
  return params.length ? text.replace(/\{(\d+)\}/g, (m, i: string) => String(params[Number(i)] ?? m)) : text
}

/** Picks the singular or plural source string. `{0}` is the count. */
export const tn = (one: string, many: string, n: number, ...rest: (string | number)[]) => t(n === 1 ? one : many, formatInt(n), ...rest)

const formatInt = (n: number) => new Intl.NumberFormat('en-GB').format(n)

export const getDir = () => dir
export function useDirection() {
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => version, () => 0)
  return dir
}
