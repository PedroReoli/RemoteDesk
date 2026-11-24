import * as React from 'react'
import { cn } from '../../lib/utils'

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn('domus-select mt-1 block min-h-9 w-full px-3 py-1.5 text-sm shadow-sm outline-none disabled:cursor-not-allowed disabled:opacity-50', className)}
      {...props}
    />
  ),
)
Select.displayName = 'Select'
