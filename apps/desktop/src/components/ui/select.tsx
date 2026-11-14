import * as React from 'react'
import { cn } from '../../lib/utils'

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn('mt-1 block min-h-10 w-full rounded-lg border border-domus-border bg-domus-surface px-3 py-2 text-sm text-domus-ink shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-domus-accent focus-visible:ring-offset-2 focus-visible:ring-offset-domus-bg disabled:cursor-not-allowed disabled:opacity-50', className)}
      {...props}
    />
  ),
)
Select.displayName = 'Select'
