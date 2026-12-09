import type { ReactNode } from 'react'
import { MessageCircle } from 'lucide-react'
import { waLink } from '@/lib/site/config'
import { cn } from '@/lib/utils'

const sizes = {
    sm: 'h-9 gap-1.5 px-4 text-sm',
    lg: 'h-12 gap-2.5 px-6 text-base',
} as const

/**
 * The page's one action: open a WhatsApp chat with the team. `source` names
 * the button in the prefilled message (see waLink). A generic chat glyph, not
 * the WhatsApp logo, per WhatsApp's brand guidelines. Styled after Launch UI's
 * default button, in the page's one accent.
 */
export function WaButton({
    source,
    children,
    size = 'lg',
    className,
}: {
    source: string
    children: ReactNode
    size?: keyof typeof sizes
    className?: string
}) {
    return (
        <a
            href={waLink(source)}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
                'inline-flex shrink-0 items-center justify-center rounded-lg bg-linear-to-b from-primary to-primary/75 font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90',
                sizes[size],
                className,
            )}
        >
            <MessageCircle aria-hidden="true" className={size === 'sm' ? 'size-4' : 'size-5'} />
            {children}
        </a>
    )
}
