import type { ReactNode } from 'react'
import { qissahFontVariables } from '@/lib/site/fonts'
import { QissahWordmark } from '@/components/landing/qissah-mark'
import { Glow } from '@/components/landing/launch-ui/glow'
import { glass } from '@/components/landing/launch-ui/section'

// Full-page states outside the app shell: a wrong address, something broke.
// They wear the landing and auth identity (the `.q-landing` scope in
// app/globals.css, the shared fonts, the Launch UI glow), so a failure still
// looks like Qissah. No 'use client' here: app/not-found.tsx renders it on the
// server, the error boundaries on the client.

/** The page's actions, drawn like the buttons of the landing and auth pages. */
export const statusAction = {
    primary:
        'inline-flex h-11 items-center justify-center rounded-lg bg-linear-to-b from-primary to-primary/75 px-5 text-base font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90',
    secondary: `${glass.button} inline-flex h-11 items-center justify-center rounded-lg px-5 text-base font-semibold transition-colors`,
} as const

export function StatusPage({
    eyebrow,
    title,
    children,
    actions,
    note,
}: {
    /** Short label above the title, e.g. "Kode 404". */
    eyebrow: string
    title: string
    /** One or two sentences: what happened and what to do. */
    children: ReactNode
    actions: ReactNode
    /** Small print under the actions, e.g. an error reference. */
    note?: ReactNode
}) {
    return (
        <main
            className={`q-landing ${qissahFontVariables} relative flex min-h-dvh flex-col overflow-hidden antialiased`}
        >
            <Glow variant="bottom" className="opacity-60" />

            <header className="relative z-10 px-6 pt-8 sm:px-10 sm:pt-10">
                <QissahWordmark className="text-[1.6rem]" />
            </header>

            <div className="relative z-10 flex flex-1 items-center px-6 py-12 sm:px-10">
                <div className="mx-auto w-full max-w-md">
                    <p className="text-xs font-semibold tracking-[0.14em] text-q-kunyit uppercase">{eyebrow}</p>
                    <h1 className="q-display mt-3 text-3xl font-semibold text-balance sm:text-4xl">{title}</h1>
                    <p className="mt-3 text-base leading-relaxed text-pretty text-muted-foreground">{children}</p>
                    <div className="mt-8 flex flex-wrap gap-3">{actions}</div>
                    {note && <p className="mt-6 text-xs text-muted-foreground">{note}</p>}
                </div>
            </div>
        </main>
    )
}
