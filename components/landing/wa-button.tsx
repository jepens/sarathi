import type { ReactNode } from 'react'
import { MessageCircle } from 'lucide-react'
import { waLink } from '@/lib/site/config'

const tones = {
    // On paper.
    ink: 'bg-q-ink text-q-paper hover:bg-q-nila',
    // On the ink band.
    paper: 'bg-q-paper text-q-ink hover:bg-q-kunyit',
} as const

const sizes = {
    sm: 'h-10 gap-1.5 px-4 text-sm',
    lg: 'h-13 gap-2.5 px-7 text-base',
} as const

/**
 * The page's one action: open a WhatsApp chat with the team. `source` names
 * the button in the prefilled message (see waLink). A generic chat glyph, not
 * the WhatsApp logo, per WhatsApp's brand guidelines.
 */
export function WaButton({
    source,
    children,
    tone = 'ink',
    size = 'lg',
    className = '',
}: {
    source: string
    children: ReactNode
    tone?: keyof typeof tones
    size?: keyof typeof sizes
    className?: string
}) {
    return (
        <a
            href={waLink(source)}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold transition-colors ${tones[tone]} ${sizes[size]} ${className}`}
        >
            <MessageCircle aria-hidden="true" className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
            {children}
        </a>
    )
}
