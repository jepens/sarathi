// Adapted from Launch UI (https://github.com/launch-ui/launch-ui), MIT; see
// ./LICENSE.md. One entry of a feature grid: icon tile, title, description.
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { cardBody, cardTitle, iconTile } from './section'

export function Item({ className, ...props }: ComponentProps<'div'>) {
    return <div className={cn('flex flex-col gap-3 text-foreground', className)} {...props} />
}

export function ItemIcon({ className, ...props }: ComponentProps<'span'>) {
    return <span aria-hidden="true" className={cn(iconTile, 'mb-1', className)} {...props} />
}

export function ItemTitle({ className, ...props }: ComponentProps<'h4'>) {
    return <h4 className={cn(cardTitle, className)} {...props} />
}

export function ItemDescription({ className, ...props }: ComponentProps<'p'>) {
    return <p className={cn(cardBody, className)} {...props} />
}
