import type { ExternalToast } from 'sonner'
import { createStore } from './store'

/** Becomes true with the first message. The app shell then shows the toaster. */
export const toasterWanted = createStore(false)
export let toasterReady = () => {}
const ready = new Promise<void>((resolve) => {
  toasterReady = resolve
})

/** The toaster loads on first use. These calls wait for it, so callers can stay synchronous. */
const sonner = () => {
  toasterWanted.set(true)
  return Promise.all([import('sonner'), ready]).then(([m]) => m.toast)
}
type Show = (message: string, options?: ExternalToast) => void

export const toast: { success: Show; warning: Show; error: Show; loading: (message: string, options?: ExternalToast) => string; dismiss: (id: string) => void } = {
  success: (m, o) => void sonner().then((s) => s.success(m, o)),
  warning: (m, o) => void sonner().then((s) => s.warning(m, o)),
  error: (m, o) => void sonner().then((s) => s.error(m, o)),
  loading(m, o) {
    const id = `t${Date.now()}${Math.random()}`
    void sonner().then((s) => s.loading(m, { ...o, id }))
    return id
  },
  dismiss: (id) => void sonner().then((s) => s.dismiss(id)),
}
