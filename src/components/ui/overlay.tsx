import { X } from 'lucide-react'
import { Dialog as RD, DropdownMenu as RM, Popover as RP } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { Button } from './button'

const CloseButton = () => (
  <RD.Close asChild>
    <Button variant="ghost" size="icon" aria-label={t('Close')} className="-me-1.5">
      <X />
    </Button>
  </RD.Close>
)

interface OverlayProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
}

export function Dialog({ open, onOpenChange, title, description, children, footer, className }: OverlayProps) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-50 animate-[fade-in_150ms_ease-out] bg-scrim" />
        <RD.Content
          data-modal="true"
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            'fixed inset-x-3 top-1/2 z-50 mx-auto flex max-h-[92dvh] max-w-lg -translate-y-1/2 animate-[fade-in_150ms_ease-out] flex-col rounded-lg border border-line-strong bg-surface outline-none',
            className,
          )}
        >
          <header className="flex items-start gap-3 px-5 pt-4 pb-3">
            <div className="min-w-0 flex-1">
              <RD.Title className="text-lg font-semibold">{title}</RD.Title>
              {description && <RD.Description className="mt-0.5 text-sm text-muted">{description}</RD.Description>}
            </div>
            <CloseButton />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 border-t px-5 py-3">{footer}</footer>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}

/** Slide-over from the end edge. `modal={false}` keeps the page behind usable, for browsing records row by row. */
export function Sheet({ open, onOpenChange, title, description, children, footer, className, modal = true, headerExtra, side = 'end' }: OverlayProps & {
  modal?: boolean
  headerExtra?: ReactNode
  side?: 'start' | 'end'
}) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange} modal={modal}>
      <RD.Portal>
        {modal && <RD.Overlay className="fixed inset-0 z-40 animate-[fade-in_150ms_ease-out] bg-scrim" />}
        <RD.Content
          data-modal={modal}
          onInteractOutside={modal ? undefined : (e) => e.preventDefault()}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            'fixed inset-y-0 z-40 flex w-full max-w-xl animate-[sheet-in_180ms_var(--ease-out)] flex-col border-line-strong bg-surface shadow-2xl outline-none',
            side === 'end' ? 'end-0 sm:rounded-s-lg sm:border-s' : 'start-0 border-e',
            className,
          )}
        >
          <header className="flex items-start gap-3 border-b px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <RD.Title className="text-lg font-semibold">{title}</RD.Title>
              {description && <RD.Description asChild><div className="mt-0.5 text-sm text-muted">{description}</div></RD.Description>}
            </div>
            {headerExtra}
            <CloseButton />
          </header>
          {/* Without a modal the page keeps focus, so the panel needs its own stop to scroll by keyboard. */}
          <div tabIndex={modal ? undefined : 0} className="min-h-0 flex-1 overflow-y-auto -outline-offset-2">{children}</div>
          {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">{footer}</footer>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}

const panel = 'z-50 animate-[pop-in_150ms_ease-out] rounded-md border border-line-strong bg-raised text-sm text-text shadow-xl outline-none'

export function Popover({ trigger, children, label, className, align = 'start', open, onOpenChange }: {
  trigger: ReactNode
  children: ReactNode
  label: string
  className?: string
  align?: 'start' | 'end'
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  return (
    <RP.Root open={open} onOpenChange={onOpenChange}>
      <RP.Trigger asChild>{trigger}</RP.Trigger>
      <RP.Portal>
        <RP.Content aria-label={label} align={align} sideOffset={6} collisionPadding={8} className={cn(panel, 'max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-16px)] overflow-y-auto p-3', className)}>
          {children}
        </RP.Content>
      </RP.Portal>
    </RP.Root>
  )
}

export function Menu({ trigger, children, align = 'end', className }: { trigger: ReactNode; children: ReactNode; align?: 'start' | 'end'; className?: string }) {
  return (
    <RM.Root modal={false}>
      <RM.Trigger asChild>{trigger}</RM.Trigger>
      <RM.Portal>
        <RM.Content align={align} sideOffset={4} collisionPadding={8} className={cn(panel, 'min-w-48 p-1', className)}>
          {children}
        </RM.Content>
      </RM.Portal>
    </RM.Root>
  )
}
const item = 'flex min-h-8 items-center gap-2 rounded-sm px-2 py-1 outline-none data-disabled:opacity-45 data-highlighted:bg-selected pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted'
export const MenuItem = ({ className, danger, ...p }: ComponentProps<typeof RM.Item> & { danger?: boolean }) => (
  <RM.Item className={cn(item, danger && 'text-danger [&_svg]:text-danger', className)} {...p} />
)
export const MenuCheck = ({ className, children, ...p }: ComponentProps<typeof RM.CheckboxItem>) => (
  <RM.CheckboxItem className={cn(item, className)} onSelect={(e) => e.preventDefault()} {...p}>
    <span className="grid size-4 shrink-0 place-items-center rounded-sm border border-line-strong text-xs leading-none">
      <RM.ItemIndicator>✓</RM.ItemIndicator>
    </span>
    {children}
  </RM.CheckboxItem>
)
export const MenuLabel = (p: ComponentProps<typeof RM.Label>) => <RM.Label className="px-2 pt-2 pb-1 text-xs text-muted" {...p} />
export const MenuSeparator = () => <RM.Separator className="-mx-1 my-1 h-px bg-line-strong" />
