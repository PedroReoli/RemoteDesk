import { cva, type VariantProps } from 'class-variance-authority'
import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const alertVariants = cva('rounded-lg border px-3.5 py-2.5 text-xs leading-5', {
  variants: {
    variant: {
      info: 'border-domus-border bg-domus-paper/80 text-domus-ink',
      warning: 'border-domus-warning/40 bg-domus-warning-soft text-domus-ink',
      danger: 'border-domus-danger/45 bg-domus-danger-soft text-domus-ink',
      success: 'border-domus-success/40 bg-domus-success-soft text-domus-ink',
    },
  },
  defaultVariants: { variant: 'info' },
})

type AlertProps = HTMLAttributes<HTMLElement> & VariantProps<typeof alertVariants> & { as?: 'div' | 'section' }

export function Alert({ as: Component = 'div', className, variant, ...props }: AlertProps) {
  return <Component className={cn(alertVariants({ variant }), className)} {...props} />
}
