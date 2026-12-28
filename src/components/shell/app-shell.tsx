import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { Bell, ChevronsLeft, ChevronsRight, CircleCheck, Inbox, Menu as MenuIcon, Search, Warehouse } from 'lucide-react'
import { Direction } from 'radix-ui'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { t, tn, useDirection } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDate } from '@/lib/format'
import { useHotkeys } from '@/lib/hooks'
import { setPrefs, usePref } from '@/lib/prefs'
import { useStore } from '@/lib/store'
import { toasterWanted } from '@/lib/toast'
import { api } from '@/services/api'
import { keys, STALE } from '@/services/queryKeys'
import { Button } from '../ui/button'
import { Menu, MenuCheck, MenuLabel, Popover, Sheet } from '../ui/overlay'
import { AttentionLink } from './attention'
import { Brand } from './brand'
import { mapScreen } from './map-screen'
import { NAV } from './nav'
import { UserMenu } from './user-menu'

const loadCommandBar = () => import('./command-bar')
const CommandBar = lazy(loadCommandBar)
const Toaster = lazy(() => import('./toaster'))
const ShortcutHelp = lazy(() => import('./shortcut-help'))

export function AppShell({ children }: { children: ReactNode }) {
  const dir = useDirection()
  const theme = usePref('theme')
  const collapsed = usePref('railCollapsed')
  const toasting = useStore(toasterWanted, Boolean)
  const floats = useStore(mapScreen, Boolean)
  const navigate = useNavigate()
  const [command, setCommand] = useState(false)
  const [help, setHelp] = useState(false)
  const [drawer, setDrawer] = useState(false)

  // Fetched ahead of use, so that keys typed right after Ctrl+K are not lost.
  useEffect(() => {
    const timer = setTimeout(() => void loadCommandBar(), 1500)
    return () => clearTimeout(timer)
  }, [])

  useHotkeys({
    'mod+k': (e) => {
      e.preventDefault()
      setCommand((o) => !o)
    },
    '?': () => setHelp(true),
    n: () => void navigate({ to: '/planning/new' }),
    '/': (e) => {
      e.preventDefault()
      document.querySelector<HTMLInputElement>('[data-page-search]')?.focus()
    },
  })

  return (
    <Direction.Provider dir={dir}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-on-primary" onClick={(e) => {
        e.preventDefault()
        const main = document.getElementById('main')
        main?.setAttribute('tabindex', '-1')
        main?.focus()
      }}>
        {t('Skip to content')}
      </a>
      <div className="relative flex h-dvh flex-col">
        <header className={cn('z-30 flex h-13 shrink-0 items-center gap-2 border-b bg-surface px-3', floats && 'md:map-panel md:absolute md:end-2 md:top-2 md:w-(--cluster-inner) md:gap-0.5 md:px-2')}>
          <Button variant="ghost" size="icon" className="md:hidden" aria-label={t('Open navigation')} onClick={() => setDrawer(true)}><MenuIcon /></Button>
          <span className={cn('contents', floats && 'md:hidden')}><Brand /><WarehouseSwitcher /></span>
          <button type="button" onClick={() => setCommand(true)} className={cn('ms-auto flex h-9 min-w-0 items-center gap-2 rounded-md border border-line-strong bg-bg px-2.5 text-sm text-muted hover:text-text md:mx-auto md:w-full md:max-w-sm pointer-coarse:h-11', floats && 'md:me-1 md:max-xl:w-auto')}>
            <Search aria-hidden className="size-4 shrink-0" />
            <span className={cn('truncate max-md:sr-only', floats && 'max-xl:sr-only')}>{floats ? t('Search') : t('Search orders, items, screens')}</span>
            <kbd className={cn('ms-auto font-sans text-xs max-md:hidden', floats && 'max-xl:hidden')}>Ctrl K</kbd>
          </button>
          {!floats && <DemoNote />}
          <ImportStatus />
          <Alerts />
          <UserMenu onShortcuts={() => setHelp(true)} />
        </header>
        <div className="flex min-h-0 flex-1">
          <nav aria-label={t('Main')} className={cn('flex shrink-0 flex-col max-md:hidden', floats ? 'map-panel absolute start-2 top-17 z-20 max-h-[calc(100dvh-5rem)] w-21 overflow-y-auto p-1.5' : cn('border-e bg-surface p-2', collapsed ? 'w-[60px]' : 'w-52'))}>
            <NavLinks collapsed={collapsed} tiles={floats} />
            {!floats && <button type="button" onClick={() => setPrefs({ railCollapsed: !collapsed })} aria-label={collapsed ? t('Expand navigation') : t('Collapse navigation')} className="mt-auto flex h-9 items-center gap-3 rounded-md px-3 text-sm text-muted hover:bg-hover hover:text-text">
              {collapsed ? <ChevronsRight className="size-4.5 rtl:rotate-180" /> : <ChevronsLeft className="size-4.5 rtl:rotate-180" />}
              {!collapsed && t('Collapse')}
            </button>}
          </nav>
          {children}
        </div>
      </div>
      <Sheet open={drawer} onOpenChange={setDrawer} title={<Brand />} side="start" className="max-w-64">
        <nav aria-label={t('Main')} className="p-2"><NavLinks onNavigate={() => setDrawer(false)} /></nav>
      </Sheet>
      <Suspense>
        {command && <CommandBar onClose={() => setCommand(false)} />}
        {help && <ShortcutHelp onClose={() => setHelp(false)} />}
        {toasting && <Toaster theme={theme} dir={dir} />}
      </Suspense>
    </Direction.Provider>
  )
}

function NavLinks({ collapsed, tiles, onNavigate }: { collapsed?: boolean; /** Label under the icon. */ tiles?: boolean; onNavigate?: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname })
  return (
    <ul className="grid gap-0.5">
      {NAV.map(({ to, match, label, icon: Icon }) => {
        const current = match === '/' ? path === '/' : path.startsWith(match)
        return (
          <li key={to}>
            <Link
              to={to}
              onClick={onNavigate}
              aria-current={current ? 'page' : undefined}
              title={collapsed && !tiles ? t(label) : undefined}
              className={cn('flex items-center rounded-md font-medium text-muted hover:bg-hover hover:text-text', tiles ? 'flex-col gap-0.5 px-0.5 py-1.5 text-center text-xs' : 'h-9 gap-3 px-3 text-sm pointer-coarse:h-11', current && 'bg-selected text-text hover:bg-selected')}
            >
              <Icon aria-hidden className="size-4.5 shrink-0" />
              <span className={cn(tiles ? 'leading-tight' : cn('whitespace-nowrap', collapsed && 'sr-only'))}>{t(label)}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

function WarehouseSwitcher() {
  const { data } = useQuery({ queryKey: keys.warehouses, queryFn: api.masters.warehouses, staleTime: STALE.masters })
  const [picked, setPicked] = useState<string>()
  const current = data?.find((w) => w.id === picked) ?? data?.[0]
  return (
    <Menu
      align="start"
      trigger={
        <Button variant="ghost" className="text-text max-lg:hidden" aria-label={t('Warehouse: {0}', current?.name ?? '')}>
          <Warehouse className="text-muted" /> {current?.name ?? '…'}
        </Button>
      }
    >
      <MenuLabel>{t('Warehouse')}</MenuLabel>
      {data?.map((w) => (
        <MenuCheck key={w.id} checked={w.id === current?.id} onCheckedChange={() => setPicked(w.id)}>
          {w.name} <span className="ms-auto font-mono text-xs text-muted">{w.code}</span>
        </MenuCheck>
      ))}
    </Menu>
  )
}

function DemoNote() {
  const { data } = useSession()
  if (data?.live) return <span className="shrink-0 rounded-sm border border-line-strong px-2 py-0.5 text-xs text-muted max-xl:hidden">{t('Live from ERPNext')}</span>
  if (!data?.demo) return null
  return <span className="shrink-0 rounded-sm border border-line-strong px-2 py-0.5 text-xs text-muted max-xl:hidden">{t('Demo data, today is {0}', fmtDate(data.today))}</span>
}

export const useSession = () => useQuery({ queryKey: keys.session, queryFn: api.workspace.session, staleTime: Infinity })

function ImportStatus() {
  const { data = [] } = useQuery({ queryKey: keys.importStatus, queryFn: () => api.imports.feed(5), refetchInterval: 30_000 })
  const bad = data.filter((b) => b.status === 'Needs fix').length
  return (
    <Popover
      align="end"
      label={t('Warehouse system import')}
      className="w-80"
      trigger={
        <Button variant="ghost" size="icon" className="relative" aria-label={bad ? tn('Import status: {0} batch needs a fix', 'Import status: {0} batches need a fix', bad) : t('Import status: all accepted')}>
          <Inbox />
          {bad > 0 && <Dot />}
        </Button>
      }
    >
      <h2 className="font-semibold">{t('Batches from the warehouse system')}</h2>
      <ul className="mt-2 grid gap-2.5">
        {data.map((b) => (
          <li key={b.name}>
            <div className="flex justify-between gap-2">
              <span className="font-mono text-xs">{b.sourceRef}</span>
              <span className={cn('text-xs font-medium', b.status === 'Accepted' ? 'text-success' : b.status === 'Duplicate' ? 'text-muted' : 'text-warning')}>{t(b.status)}</span>
            </div>
            <p className="text-xs text-muted">{tn('{0} order, received {1}', '{0} orders, received {1}', b.orderCount, b.receivedAt.slice(11, 16))}</p>
            {b.message && <p className="text-xs">{t(b.message)}</p>}
          </li>
        ))}
      </ul>
      <Link to="/import" className="mt-3 block rounded-md border border-line-strong py-1.5 text-center font-medium hover:bg-selected">{t('Open the Import Center')}</Link>
    </Popover>
  )
}

const Dot = () => <span aria-hidden className="absolute end-1.5 top-1.5 size-2 rounded-full bg-warning ring-2 ring-surface" />

function Alerts() {
  const { data = [] } = useQuery({ queryKey: keys.attention, queryFn: api.workspace.attention })
  const [open, setOpen] = useState(false)
  return (
    <Popover
      align="end"
      label={t('Needs attention')}
      className="w-80"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="ghost" size="icon" className="relative" aria-label={tn('Needs attention: {0} topic', 'Needs attention: {0} topics', data.length)}>
          <Bell />
          {data.length > 0 && <Dot />}
        </Button>
      }
    >
      <h2 className="font-semibold">{t('Needs attention')}</h2>
      {!data.length && <p className="mt-2 flex items-center gap-2 text-muted"><CircleCheck className="size-4 text-success" /> {t('Nothing is waiting for you.')}</p>}
      <ul className="mt-2 grid gap-1">
        {data.map((a) => (
          <li key={a.kind + (a.ref ?? '')}><AttentionLink item={a} onClick={() => setOpen(false)} /></li>
        ))}
      </ul>
    </Popover>
  )
}
