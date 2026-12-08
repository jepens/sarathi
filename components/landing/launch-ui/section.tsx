// Adapted from Launch UI (https://github.com/launch-ui/launch-ui), MIT; see
// ./LICENSE.md. Resolved to the landing page's one dark theme.
//
// This file is also the page's layout system: one content width, one section
// rhythm and one type scale, so every section lines up with the others.
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Vertical rhythm: every section gets the same padding and a hairline below. */
export function Section({ className, ...props }: ComponentProps<'section'>) {
    return <section className={cn('border-b border-border/10 py-16 sm:py-20 lg:py-28', className)} {...props} />
}

/** Content width: 1152px of content inside a 20px (mobile) or 32px gutter. */
export const container = 'mx-auto w-full max-w-[76rem] px-5 sm:px-8'

// Type scale. Display face for h1/h2 only; everything else is the body face.
export const heading =
    'q-display text-[1.75rem] leading-[1.15] font-semibold text-balance sm:text-4xl sm:leading-[1.12] lg:text-[2.75rem] lg:leading-[1.1]'
export const lead = 'text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg'
export const cardTitle = 'text-lg leading-snug font-semibold'
export const cardBody = 'text-[0.9375rem] leading-relaxed text-muted-foreground'
export const eyebrow = 'text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase'

/** Space between a section's header and its content. */
export const sectionBody = 'mt-10 sm:mt-14'

/** Centred section header: the h2 and, optionally, one lead paragraph. */
export function SectionHeader({ title, children, className }: { title: ReactNode; children?: ReactNode; className?: string }) {
    return (
        <div className={cn('mx-auto flex max-w-2xl flex-col items-center gap-4 text-center', className)}>
            <h2 className={heading}>{title}</h2>
            {children && <p className={lead}>{children}</p>}
        </div>
    )
}

// "Glass" surfaces: a hairline border that is brighter on top, over a faint
// top-down wash. Three strengths, from a quiet card to a pressed button.
export const glass = {
    card: 'border border-border/10 border-t-border/20 border-b-border/5 bg-linear-to-b from-foreground/[0.04] to-foreground/[0.01]',
    raised: 'border border-border/10 border-t-border/25 border-b-border/5 bg-linear-to-b from-foreground/[0.08] to-foreground/[0.03]',
    button: 'border border-border/10 border-t-border/30 border-b-0 bg-linear-to-b from-foreground/10 to-foreground/5 hover:from-foreground/15',
} as const

/** A card: one radius and one padding everywhere. */
export const card = `${glass.card} rounded-2xl p-6 lg:p-7`

/** Square tile that holds a section's icons. */
export const iconTile = `${glass.raised} grid size-10 shrink-0 place-items-center rounded-xl text-q-kunyit [&_svg]:size-5 [&_svg]:stroke-[1.5]`

/** Round chip that holds a step number (or a quiet icon). */
export const stepChip = 'grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular-nums [&_svg]:size-4 [&_svg]:stroke-[1.5]'
