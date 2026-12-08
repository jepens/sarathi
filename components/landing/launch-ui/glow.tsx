// Adapted from Launch UI (https://github.com/launch-ui/launch-ui), MIT; see
// ./LICENSE.md. Two stacked radial gradients: "senja" wide, "kunyit" at the core.
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const positions = {
    top: 'top-0',
    bottom: 'bottom-0',
    center: 'top-1/2',
} as const

export function Glow({
    className,
    variant = 'top',
    ...props
}: ComponentProps<'div'> & { variant?: keyof typeof positions }) {
    return (
        <div aria-hidden="true" className={cn('pointer-events-none absolute w-full', positions[variant], className)} {...props}>
            <div
                className={cn(
                    'absolute left-1/2 h-[256px] w-[60%] -translate-x-1/2 scale-[2.5] rounded-[50%] bg-radial from-q-senja/50 from-10% to-q-senja/0 to-60% sm:h-[512px]',
                    variant === 'center' && '-translate-y-1/2',
                )}
            />
            <div
                className={cn(
                    'absolute left-1/2 h-[128px] w-[40%] -translate-x-1/2 scale-200 rounded-[50%] bg-radial from-q-kunyit/30 from-10% to-q-senja/0 to-60% sm:h-[256px]',
                    variant === 'center' && '-translate-y-1/2',
                )}
            />
        </div>
    )
}
