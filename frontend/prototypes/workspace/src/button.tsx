import type { ComponentProps } from 'react'
import { Slot } from 'radix-ui'
import { cva, type VariantProps } from 'class-variance-authority'

// shadcn/ui Button composition with the project's semantic styles.
const buttonVariants = cva('button', {
  variants: {
    variant: { primary: 'button-primary', outline: 'button-outline' },
  },
  defaultVariants: { variant: 'primary' },
})

export function Button({
  asChild = false,
  variant,
  className,
  ...props
}: ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot.Root : 'button'
  return (
    <Component className={buttonVariants({ variant, className })} {...props} />
  )
}
