// Adapted from Launch UI (https://github.com/launch-ui/launch-ui), MIT; see
// ./LICENSE.md. Resolved to the landing page's one dark theme.
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Section({ className, ...props }: ComponentProps<'section'>) {
    return <section className={cn('border-b border-border/10 px-4 py-16 sm:py-24 md:py-32', className)} {...props} />
}

/** The page's content width, shared by every section and the header. */
export const container = 'mx-auto w-full max-w-7xl'

/** Section heading, centred, in the display face. */
export const heading = 'q-display text-center text-3xl leading-tight font-semibold text-balance sm:text-5xl sm:leading-tight'

// "Glass" surfaces: a hairline border that is brighter on top, over a faint
// top-down wash. Three strengths, from a quiet card to a pressed button.
export const glass = {
    card: 'border border-border/10 border-t-border/20 border-b-border/5 bg-linear-to-b from-foreground/[0.04] to-foreground/[0.01]',
    raised: 'border border-border/10 border-t-border/25 border-b-border/5 bg-linear-to-b from-foreground/[0.08] to-foreground/[0.03]',
    button: 'border border-border/10 border-t-border/30 border-b-0 bg-linear-to-b from-foreground/10 to-foreground/5 hover:from-foreground/15',
} as const
