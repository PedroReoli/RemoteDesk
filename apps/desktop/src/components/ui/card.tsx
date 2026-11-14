import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

type CardProps = HTMLAttributes<HTMLElement> & { as?: 'article' | 'div' | 'section' }

export function Card({ as: Component = 'div', className, ...props }: CardProps) {
  return <Component className={cn('rounded-2xl border border-domus-border bg-domus-surface shadow-panel', className)} {...props} />
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1.5 border-b border-domus-border px-5 py-4', className)} {...props} />
}

export function CardTitle({ as: Component = 'h2', className, ...props }: HTMLAttributes<HTMLHeadingElement> & { as?: 'h2' | 'h3' }) {
  return <Component className={cn('text-base font-semibold tracking-tight text-domus-ink', className)} {...props} />
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm leading-6 text-domus-muted', className)} {...props} />
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-5', className)} {...props} />
}
