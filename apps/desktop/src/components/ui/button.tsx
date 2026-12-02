import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { createPortal } from 'react-dom'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const buttonVariants = cva(
  'inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-domus-accent focus-visible:ring-offset-2 focus-visible:ring-offset-domus-bg disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-domus-accent text-domus-on-accent shadow-sm hover:bg-domus-accent-strong',
        secondary: 'border border-domus-border bg-domus-paper text-domus-ink hover:bg-domus-border/60',
        ghost: 'text-domus-muted hover:bg-domus-paper hover:text-domus-ink',
        outline: 'border border-domus-border bg-transparent text-domus-ink hover:border-domus-accent hover:bg-domus-accent-soft',
        danger: 'bg-domus-danger-strong text-white hover:bg-domus-danger',
      },
      size: {
        default: 'h-9 min-h-9',
        sm: 'h-8 min-h-8 px-3 text-xs',
        lg: 'h-10 min-h-10 px-5',
        icon: 'size-9 min-h-9 px-0',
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
  ({ className, variant, size, asChild = false, title, onPointerEnter, onPointerLeave, onFocus, onBlur, onKeyDown, ...props }, ref) => {
    const Component = asChild ? Slot : 'button'
    const tooltip = title ?? props['aria-label']
    const tooltipId = React.useId()
    const [anchor, setAnchor] = React.useState<DOMRect>()
    const show = (element: HTMLElement) => { if (tooltip) setAnchor(element.getBoundingClientRect()) }
    const hide = () => setAnchor(undefined)
    return <>
      <Component ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props}
        aria-describedby={anchor && tooltip ? [props['aria-describedby'], tooltipId].filter(Boolean).join(' ') : props['aria-describedby']}
        onPointerEnter={event => { onPointerEnter?.(event); if (event.pointerType !== 'touch') show(event.currentTarget) }}
        onPointerLeave={event => { onPointerLeave?.(event); if (!event.currentTarget.matches(':focus-visible')) hide() }}
        onFocus={event => { onFocus?.(event); if (event.currentTarget.matches(':focus-visible')) show(event.currentTarget) }}
        onBlur={event => { onBlur?.(event); hide() }}
        onKeyDown={event => { onKeyDown?.(event); if (event.key === 'Escape') hide() }}
      />
      {anchor && tooltip && createPortal(
        <span id={tooltipId} role="tooltip" className="domus-tooltip" style={{
          left: Math.max(8, Math.min(anchor.left, window.innerWidth - 230)),
          ...(anchor.top > 80 ? { bottom: window.innerHeight - anchor.top + 8 } : { top: anchor.bottom + 8 }),
        }}>{tooltip}</span>, document.body)}
    </>
  },
)
Button.displayName = 'Button'

export { buttonVariants }
