import { cva, type VariantProps } from 'class-variance-authority'
import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold',
  {
    variants: {
      variant: {
        neutral: 'border-domus-border bg-domus-paper text-domus-muted',
        success: 'border-domus-success/25 bg-domus-success-soft text-domus-success',
        warning: 'border-domus-warning/25 bg-domus-warning-soft text-domus-warning',
        danger: 'border-domus-danger/25 bg-domus-danger-soft text-domus-danger',
        info: 'border-domus-accent/25 bg-domus-accent-soft text-domus-accent',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
)

export function Badge({ className, variant, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}
