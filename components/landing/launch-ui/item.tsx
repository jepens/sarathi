// Adapted from Launch UI (https://github.com/launch-ui/launch-ui), MIT; see
// ./LICENSE.md. One entry of a feature grid.
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Item({ className, ...props }: ComponentProps<'div'>) {
    return <div className={cn('flex flex-col gap-3 p-4 text-foreground', className)} {...props} />
}

export function ItemTitle({ className, ...props }: ComponentProps<'h3'>) {
    return <h3 className={cn('flex items-center gap-2.5 text-base leading-tight font-semibold tracking-tight', className)} {...props} />
}

export function ItemDescription({ className, ...props }: ComponentProps<'p'>) {
    return <p className={cn('text-sm leading-relaxed text-muted-foreground', className)} {...props} />
}

export function ItemIcon({ className, ...props }: ComponentProps<'span'>) {
    return <span aria-hidden="true" className={cn('flex shrink-0 items-center text-q-kunyit [&_svg]:size-5 [&_svg]:stroke-[1.25]', className)} {...props} />
}
