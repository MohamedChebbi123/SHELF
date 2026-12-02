// Shared styling for dropdown and context menus (Radix primitives).
import type { ComponentProps, ReactNode } from 'react'
import { ContextMenu as CM, DropdownMenu as DM } from 'radix-ui'
import { Check, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

const content =
  'z-50 min-w-[200px] max-h-[min(520px,var(--radix-dropdown-menu-content-available-height,520px))] overflow-y-auto rounded-lg border border-line-strong bg-elevated p-1 text-[13px] text-fg shadow-pop animate-pop-in'
const item =
  'relative flex h-7 cursor-default select-none items-center gap-2 rounded-md px-2 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-hover [&_svg]:size-[15px] [&_svg]:shrink-0 [&_svg]:text-muted'
const danger = 'text-danger [&_svg]:!text-danger'

interface ItemExtra {
  icon?: ReactNode
  shortcut?: string
  danger?: boolean
}

function Inner({ icon, children, shortcut }: { icon?: ReactNode; children: ReactNode; shortcut?: string }) {
  return (
    <>
      {icon ?? <span className="w-[15px]" />}
      <span className="flex-1 truncate">{children}</span>
      {shortcut && <span className="ml-4 text-2xs text-subtle">{shortcut}</span>}
    </>
  )
}

/* ---------- Dropdown ---------- */
export const Dropdown = DM.Root
export const DropdownTrigger = DM.Trigger

export function DropdownContent({ className, align = 'start', ...p }: ComponentProps<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content data-shelf="menu" sideOffset={4} align={align} collisionPadding={8} className={cn(content, className)} {...p} />
    </DM.Portal>
  )
}
export function DropdownItem({ icon, shortcut, danger: d, children, className, ...p }: ComponentProps<typeof DM.Item> & ItemExtra) {
  return (
    <DM.Item className={cn(item, d && danger, className)} {...p}>
      <Inner icon={icon} shortcut={shortcut}>
        {children}
      </Inner>
    </DM.Item>
  )
}
export function DropdownCheck({ children, className, ...p }: ComponentProps<typeof DM.CheckboxItem>) {
  return (
    <DM.CheckboxItem className={cn(item, className)} onSelect={(e) => e.preventDefault()} {...p}>
      <span className="flex w-[15px] justify-center">
        <DM.ItemIndicator>
          <Check className="!text-accent" />
        </DM.ItemIndicator>
      </span>
      <span className="flex-1 truncate">{children}</span>
    </DM.CheckboxItem>
  )
}
export function DropdownRadio({ children, className, ...p }: ComponentProps<typeof DM.RadioItem>) {
  return (
    <DM.RadioItem className={cn(item, className)} {...p}>
      <span className="flex w-[15px] justify-center">
        <DM.ItemIndicator>
          <Check className="!text-accent" />
        </DM.ItemIndicator>
      </span>
      <span className="flex-1 truncate">{children}</span>
    </DM.RadioItem>
  )
}
export const DropdownRadioGroup = DM.RadioGroup
export function DropdownSeparator() {
  return <DM.Separator className="-mx-1 my-1 h-px bg-line" />
}
export function DropdownLabel({ children }: { children: ReactNode }) {
  return <DM.Label className="px-2 pb-1 pt-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">{children}</DM.Label>
}
export function DropdownSub({ label, icon, children }: { label: ReactNode; icon?: ReactNode; children: ReactNode }) {
  return (
    <DM.Sub>
      <DM.SubTrigger className={cn(item, 'data-[state=open]:bg-hover')}>
        <Inner icon={icon}>{label}</Inner>
        <ChevronRight className="-mr-1" />
      </DM.SubTrigger>
      <DM.Portal>
        <DM.SubContent data-shelf="menu" sideOffset={4} collisionPadding={8} className={content}>
          {children}
        </DM.SubContent>
      </DM.Portal>
    </DM.Sub>
  )
}

/* ---------- Context menu ---------- */
export const ContextMenu = CM.Root
export const ContextTrigger = CM.Trigger

export function ContextContent({ className, ...p }: ComponentProps<typeof CM.Content>) {
  return (
    <CM.Portal>
      <CM.Content data-shelf="menu" collisionPadding={8} className={cn(content, className)} {...p} />
    </CM.Portal>
  )
}
export function ContextItem({ icon, shortcut, danger: d, children, className, ...p }: ComponentProps<typeof CM.Item> & ItemExtra) {
  return (
    <CM.Item className={cn(item, d && danger, className)} {...p}>
      <Inner icon={icon} shortcut={shortcut}>
        {children}
      </Inner>
    </CM.Item>
  )
}
export function ContextCheck({ children, className, ...p }: ComponentProps<typeof CM.CheckboxItem>) {
  return (
    <CM.CheckboxItem className={cn(item, className)} onSelect={(e) => e.preventDefault()} {...p}>
      <span className="flex w-[15px] justify-center">
        <CM.ItemIndicator>
          <Check className="!text-accent" />
        </CM.ItemIndicator>
      </span>
      <span className="flex-1 truncate">{children}</span>
    </CM.CheckboxItem>
  )
}
export function ContextSeparator() {
  return <CM.Separator className="-mx-1 my-1 h-px bg-line" />
}
export function ContextLabel({ children }: { children: ReactNode }) {
  return <CM.Label className="px-2 pb-1 pt-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">{children}</CM.Label>
}
export function ContextSub({ label, icon, children }: { label: ReactNode; icon?: ReactNode; children: ReactNode }) {
  return (
    <CM.Sub>
      <CM.SubTrigger className={cn(item, 'data-[state=open]:bg-hover')}>
        <Inner icon={icon}>{label}</Inner>
        <ChevronRight className="-mr-1" />
      </CM.SubTrigger>
      <CM.Portal>
        <CM.SubContent data-shelf="menu" collisionPadding={8} className={content}>
          {children}
        </CM.SubContent>
      </CM.Portal>
    </CM.Sub>
  )
}
