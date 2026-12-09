// The Qissah mark: a letter Q whose tail is the tail of a chat bubble. The ring
// takes the surrounding text colour; the tail is the brand's one accent. Also
// used by the app (auth shell, sidebar). The icon files mirror this geometry:
// see scripts/generate-icons.mjs.
export function QissahMark({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
            <circle cx="15" cy="14.5" r="9.4" fill="none" stroke="currentColor" strokeWidth="4.8" />
            <path d="M22.4 16.9 29.2 29.4 16.9 22.5Z" fill="var(--q-kunyit)" />
        </svg>
    )
}

// The wordmark: the mark IS the Q, followed by "issah" in the display face.
// Sized in em so it scales with the font size set on the parent. Read aloud as
// one word; the pieces are hidden from assistive technology.
export function QissahWordmark({ className = '' }: { className?: string }) {
    return (
        <span className={`q-display inline-flex items-baseline font-bold leading-none ${className}`}>
            <span className="sr-only">Qissah</span>
            <QissahMark className="-mr-[0.1em] h-[1em] w-[1em] translate-y-[0.19em]" />
            <span aria-hidden="true">issah</span>
        </span>
    )
}
