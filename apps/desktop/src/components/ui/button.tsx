import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const buttonVariants = cva(
  'inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-domus-accent focus-visible:ring-offset-2 focus-visible:ring-offset-domus-bg disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-domus-accent text-white shadow-sm hover:bg-domus-accent-strong',
        secondary: 'border border-domus-border bg-domus-surface text-domus-ink hover:bg-domus-paper',
        ghost: 'text-domus-muted hover:bg-domus-paper hover:text-domus-ink',
        outline: 'border border-domus-border bg-transparent text-domus-ink hover:border-domus-accent hover:bg-domus-accent-soft',
        danger: 'bg-domus-danger text-white hover:bg-domus-danger-strong',
      },
      size: {
        default: 'h-10',
        sm: 'h-9 min-h-9 px-3 text-xs',
        lg: 'h-11 px-5',
        icon: 'size-10 min-h-10 px-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Component = asChild ? Slot : 'button'
    return <Component ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  },
)
Button.displayName = 'Button'

export { buttonVariants }
