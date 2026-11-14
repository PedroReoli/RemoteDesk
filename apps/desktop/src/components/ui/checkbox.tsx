import * as React from 'react'
import { cn } from '../../lib/utils'

export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} type="checkbox" className={cn('size-4 rounded border-domus-border accent-domus-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-domus-accent focus-visible:ring-offset-2 focus-visible:ring-offset-domus-bg disabled:cursor-not-allowed disabled:opacity-50', className)} {...props} />
  ),
)
Checkbox.displayName = 'Checkbox'
