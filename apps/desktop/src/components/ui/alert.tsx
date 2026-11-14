import { cva, type VariantProps } from 'class-variance-authority'
import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const alertVariants = cva('rounded-xl border px-4 py-3 text-sm leading-6', {
  variants: {
    variant: {
      info: 'border-domus-accent/20 bg-domus-accent-soft text-domus-ink',
      warning: 'border-domus-warning/25 bg-domus-warning-soft text-domus-ink',
      danger: 'border-domus-danger/25 bg-domus-danger-soft text-domus-ink',
      success: 'border-domus-success/25 bg-domus-success-soft text-domus-ink',
    },
  },
  defaultVariants: { variant: 'info' },
})

type AlertProps = HTMLAttributes<HTMLElement> & VariantProps<typeof alertVariants> & { as?: 'div' | 'section' }

export function Alert({ as: Component = 'div', className, variant, ...props }: AlertProps) {
  return <Component className={cn(alertVariants({ variant }), className)} {...props} />
}
