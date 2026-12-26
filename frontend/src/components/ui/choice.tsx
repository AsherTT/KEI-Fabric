import { useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronsUpDown } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { ProjectDialogAccess } from '@/features/portal/shared'

export type ChoiceItem<T extends string = string> = readonly [T, string]

export function Choice<T extends string = string>({
  label,
  items,
  value,
  onChange,
  children,
  align = 'start',
  modal = false,
  className,
  disabled,
  id,
}: {
  label: string
  items: readonly ChoiceItem<T>[]
  value: T
  onChange: (value: T) => void
  children?: ReactNode
  align?: 'start' | 'center' | 'end'
  modal?: boolean
  className?: string
  disabled?: boolean
  id?: string
}) {
  const projectAccess = useContext(ProjectDialogAccess)
  const [open, setOpen] = useState(false)
  const blocked = projectAccess === false || Boolean(disabled)
  const effectiveOpen = blocked ? false : open

  useLayoutEffect(() => {
    if (blocked && open) setOpen(false)
  }, [blocked, open])

  const active = items.find(([key]) => key === value)
  const display = active?.[1] ?? value
  return (
    <DropdownMenu.Root
      modal={modal}
      open={effectiveOpen}
      onOpenChange={next => setOpen(blocked ? false : next)}
    >
      <DropdownMenu.Trigger
        id={id}
        type="button"
        disabled={disabled}
        aria-label={label}
        data-choice-value={value}
        data-choice-count={items.length}
        className={'kei-choice-trigger' + (className ? ' ' + className : '')}
      >
        <span className="kei-choice-label">{children ?? display}</span>
        {children ? <ChevronsUpDown aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="kei-choice-menu"
          align={align}
          sideOffset={8}
          hideWhenDetached={!modal}
          collisionPadding={modal ? 12 : { top: 54, bottom: 12, left: 12, right: 12 }}
        >
          {items.map(([key, name]) => (
            <DropdownMenu.Item
              key={key}
              className="kei-choice-item"
              data-selected={key === value ? 'true' : undefined}
              onSelect={() => onChange(key)}
            >
              <span>{name}</span>
              {key === value && <Check aria-hidden="true" />}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
