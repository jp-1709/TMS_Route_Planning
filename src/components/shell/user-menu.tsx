import { useQueryClient } from '@tanstack/react-query'
import { Keyboard, Moon, RotateCcw, Sun } from 'lucide-react'
import { useState } from 'react'
import { toast } from '@/lib/toast'
import { setLocale, t, useDirection } from '@/i18n'
import { setPrefs, usePref } from '@/lib/prefs'
import { setTransport } from '@/services/api'
import { mockControls } from '@/services/mock/controls'
import { Button } from '../ui/button'
import { Menu, MenuCheck, MenuItem, MenuLabel, MenuSeparator } from '../ui/overlay'
import { useSession } from './app-shell'

export function UserMenu({ onShortcuts }: { onShortcuts: () => void }) {
  const { data } = useSession()
  const theme = usePref('theme')
  const initials = (data?.full_name ?? '').split(' ').map((w) => w[0]).join('').slice(0, 2)
  return (
    <Menu
      trigger={
        <Button variant="ghost" size="icon" aria-label={t('{0}, account of {1}', initials, data?.full_name ?? '')}>
          <span className="grid size-7 place-items-center rounded-full bg-selected text-xs font-semibold text-text">{initials || '…'}</span>
        </Button>
      }
    >
      <MenuLabel>{[data?.full_name, ...(data?.roles ?? []).map((r) => t(r))].filter(Boolean).join(', ')}</MenuLabel>
      <MenuItem onSelect={() => setPrefs({ theme: theme === 'dark' ? 'light' : 'dark' })}>
        {theme === 'dark' ? <Sun /> : <Moon />}
        {theme === 'dark' ? t('Use light theme') : t('Use dark theme')}
      </MenuItem>
      <MenuItem onSelect={onShortcuts}><Keyboard /> {t('Keyboard shortcuts')}</MenuItem>
      {data?.demo && <DemoControls />}
    </Menu>
  )
}

/** Lets a reviewer see the slow, offline and conflict states. Hidden when connected to Frappe. */
function DemoControls() {
  const client = useQueryClient()
  const dir = useDirection()
  const [, redraw] = useState(0)
  const set = (key: keyof typeof mockControls) => (on: boolean | 'indeterminate') => {
    mockControls[key] = on === true
    redraw((n) => n + 1)
    if (key !== 'conflictNext') void client.invalidateQueries()
  }
  return (
    <>
      <MenuSeparator />
      <MenuLabel>{t('Demo controls')}</MenuLabel>
      <MenuCheck checked={mockControls.slow} onCheckedChange={set('slow')}>{t('Slow network')}</MenuCheck>
      <MenuCheck checked={mockControls.offline} onCheckedChange={set('offline')}>{t('Server offline')}</MenuCheck>
      <MenuCheck checked={mockControls.conflictNext} onCheckedChange={set('conflictNext')}>{t('Someone edits first on next save')}</MenuCheck>
      <MenuCheck checked={dir === 'rtl'} onCheckedChange={(on) => setLocale({ dir: on === true ? 'rtl' : 'ltr' })}>{t('Right-to-left layout')}</MenuCheck>
      <MenuItem
        onSelect={() => {
          Object.assign(mockControls, { slow: false, offline: false, conflictNext: false })
          setTransport(null)
          void client.resetQueries()
          toast.success(t('Demo data restored'))
        }}
      >
        <RotateCcw /> {t('Restore demo data')}
      </MenuItem>
    </>
  )
}
