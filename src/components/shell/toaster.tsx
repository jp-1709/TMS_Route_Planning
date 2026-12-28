import { useEffect } from 'react'
import { Toaster as Sonner } from 'sonner'
import { toasterReady } from '@/lib/toast'

/** Loaded with the first message, so it costs nothing before that. */
export default function Toaster({ theme, dir }: { theme: 'dark' | 'light'; dir: 'ltr' | 'rtl' }) {
  // Runs after Sonner's own effects, when it is listening.
  useEffect(toasterReady, [])
  return <Sonner theme={theme} dir={dir} position="bottom-center" toastOptions={{ style: { background: 'var(--raised)', color: 'var(--text)', borderColor: 'var(--border-strong)', fontFamily: 'var(--font-sans)' } }} />
}
