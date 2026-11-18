import * as React from 'react'
import { cn } from '../../lib/utils'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn('mt-1 block min-h-9 w-full rounded-lg border border-domus-border bg-domus-paper px-3 py-1.5 text-sm text-domus-ink shadow-sm outline-none placeholder:text-domus-muted/75 focus-visible:ring-2 focus-visible:ring-domus-accent focus-visible:ring-offset-1 focus-visible:ring-offset-domus-bg disabled:cursor-not-allowed disabled:opacity-50', className)}
      {...props}
    />
  ),
)
Input.displayName = 'Input'
