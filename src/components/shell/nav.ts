import { BarChart3, ClipboardList, Database, Inbox, Map, RadioTower, Route, Settings, Truck, type LucideIcon } from 'lucide-react'
import type { LinkProps } from '@tanstack/react-router'

export interface NavItem {
  to: NonNullable<LinkProps['to']>
  /** Path prefix that marks the item as current. */
  match: string
  label: string
  icon: LucideIcon
}
export const NAV: NavItem[] = [
  { to: '/', match: '/', label: 'Control Tower', icon: RadioTower },
  { to: '/orders', match: '/orders', label: 'Orders', icon: ClipboardList },
  { to: '/import', match: '/import', label: 'Import', icon: Inbox },
  { to: '/planning', match: '/planning', label: 'Planning', icon: Map },
  { to: '/trips', match: '/trips', label: 'Trips', icon: Route },
  { to: '/reports', match: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/fleet/vehicles', match: '/fleet', label: 'Fleet', icon: Truck },
  { to: '/masters/items', match: '/masters', label: 'Masters', icon: Database },
  { to: '/settings', match: '/settings', label: 'Settings', icon: Settings },
]
