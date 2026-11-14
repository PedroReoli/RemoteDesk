import * as React from 'react'
import { cn } from '../../lib/utils'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn('mt-1 block min-h-10 w-full rounded-lg border border-domus-border bg-domus-surface px-3 py-2 text-sm text-domus-ink shadow-sm outline-none placeholder:text-domus-muted/70 focus-visible:ring-2 focus-visible:ring-domus-accent focus-visible:ring-offset-2 focus-visible:ring-offset-domus-bg disabled:cursor-not-allowed disabled:opacity-50', className)}
      {...props}
    />
  ),
)
Input.displayName = 'Input'
