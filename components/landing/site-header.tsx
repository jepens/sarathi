import Link from 'next/link'
import { LOGIN_URL } from '@/lib/site/config'
import { QissahWordmark } from './qissah-mark'
import { WaButton } from './wa-button'

const sections = [
    { href: '#cara-kerja', label: 'Cara kerja' },
    { href: '#fitur', label: 'Fitur' },
    { href: '#tanya-jawab', label: 'Tanya jawab' },
] as const

export function SiteHeader() {
    return (
        <header className="sticky top-0 z-40 border-b bg-q-paper/90 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5 sm:px-8">
                <Link href="/" className="flex items-center">
                    <QissahWordmark className="text-[1.7rem]" />
                </Link>

                <nav aria-label="Bagian halaman" className="hidden items-center gap-8 md:flex">
                    {sections.map((s) => (
                        <a
                            key={s.href}
                            href={s.href}
                            className="text-sm font-medium text-q-ink-soft transition-colors hover:text-q-ink"
                        >
                            {s.label}
                        </a>
                    ))}
                </nav>

                <div className="flex items-center gap-3 sm:gap-5">
                    {/* Existing customers; the app lives on its own host. */}
                    <a
                        href={LOGIN_URL}
                        className="text-sm font-semibold underline-offset-4 transition-colors hover:text-q-nila hover:underline"
                    >
                        Masuk
                    </a>
                    <WaButton source="header" size="sm">
                        <span className="sm:hidden">Chat</span>
                        <span className="hidden sm:inline">Chat di WhatsApp</span>
                    </WaButton>
                </div>
            </div>
        </header>
    )
}
