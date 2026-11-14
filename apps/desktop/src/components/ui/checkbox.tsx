import * as React from 'react'
import { cn } from '../../lib/utils'

export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} type="checkbox" className={cn('size-4 rounded border-domus-border accent-domus-accent focus-visible:ring-2 focus-visible:ring-domus-accent focus-visible:ring-offset-2', className)} {...props} />
  ),
)
Checkbox.displayName = 'Checkbox'
