// Adapted from Launch UI (https://github.com/launch-ui/launch-ui), MIT; see
// ./LICENSE.md. A framed "screen" for the product illustration.
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Mockup({ className, ...props }: ComponentProps<'div'>) {
    return (
        <div
            className={cn(
                'relative z-10 flex overflow-hidden rounded-xl border border-border/5 border-t-border/15 shadow-2xl',
                className,
            )}
            {...props}
        />
    )
}

export function MockupFrame({ className, ...props }: ComponentProps<'div'>) {
    return <div className={cn('relative z-10 flex overflow-hidden rounded-2xl bg-border/10 p-2', className)} {...props} />
}
