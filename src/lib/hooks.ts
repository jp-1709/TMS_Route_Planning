import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export function useDebounced<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** Local text for instant typing. The URL follows 300 ms after the last key. */
export function useSearchText(value: string, onChange: (q: string | undefined) => void) {
  const [text, setText] = useState(value)
  const settled = useDebounced(text)
  const [sent, setSent] = useState(value)
  // The URL changed from outside, e.g. "Clear all" or a link: show it.
  if (value !== sent) {
    setSent(value)
    setText(value)
  }
  useEffect(() => {
    const next = settled.trim()
    if (settled === text && next !== sent) {
      setSent(next)
      onChange(next || undefined)
    }
  }, [settled, text, sent, onChange])
  return [text, setText] as const
}

/** Element width, measured at most once per frame. */
export function useWidth<E extends HTMLElement>() {
  const ref = useRef<E>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.clientWidth)
    let frame = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setWidth(el.clientWidth))
    })
    ro.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
    }
  }, [])
  return [ref, width] as const
}

const isTyping = (el: Element | null) =>
  !!el && (el.matches('input:not([type=checkbox]), textarea, select, [contenteditable=true]') || !!el.closest('[role=menu], [role=listbox]'))

type KeyMap = Record<string, (e: KeyboardEvent) => void>
/**
 * Page-level shortcuts. Keys are `KeyboardEvent.key` values, lower case, with `mod+` for Ctrl/Cmd.
 * Plain keys are ignored while the user types or a modal dialog is open.
 */
export function useHotkeys(map: KeyMap, enabled = true) {
  const latest = useRef(map)
  useEffect(() => {
    latest.current = map
  })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return
      const mod = e.ctrlKey || e.metaKey
      const run = latest.current[(mod ? 'mod+' : '') + e.key.toLowerCase()]
      if (!run) return
      if (!mod && (isTyping(document.activeElement) || document.querySelector('[data-modal=true]'))) return
      run(e)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
