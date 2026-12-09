import Link from 'next/link'
import { LOGIN_URL } from '@/lib/site/config'
import { container } from './launch-ui/section'
import { QissahWordmark } from './qissah-mark'
import { WaButton } from './wa-button'

const sections = [
    { href: '#cara-kerja', label: 'Cara kerja' },
    { href: '#fitur', label: 'Fitur' },
    { href: '#mulai', label: 'Cara mulai' },
    { href: '#tanya-jawab', label: 'Tanya jawab' },
] as const

// Sticky bar: wordmark left, section links centred, the two actions right.
// Three grid columns keep the links on the page's centre line whatever the
// widths of the sides. The button label is short below lg so the right side
// stays narrow enough for that to hold on tablets too.
export function SiteHeader() {
    return (
        <header className="sticky top-0 z-50 border-b border-border/10 bg-background/80 backdrop-blur-lg">
            <div className={`${container} grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-6`}>
                <Link href="/" className="flex items-center justify-self-start">
                    <QissahWordmark className="text-[1.6rem]" />
                </Link>

                <nav aria-label="Bagian halaman" className="hidden items-center gap-8 md:flex">
                    {sections.map((s) => (
                        <a
                            key={s.href}
                            href={s.href}
                            className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                            {s.label}
                        </a>
                    ))}
                </nav>

                {/* nowrap: the column must reserve the full width of this group,
                    or the button is pushed off the edge on tablet widths. */}
                <div className="col-start-3 flex items-center gap-4 justify-self-end whitespace-nowrap sm:gap-5">
                    {/* Existing customers; the app lives on its own host. */}
                    <a href={LOGIN_URL} className="text-sm font-medium underline-offset-4 hover:underline">
                        Masuk
                    </a>
                    <WaButton source="header" size="sm">
                        <span className="lg:hidden">Chat</span>
                        <span className="hidden lg:inline">Chat di WhatsApp</span>
                    </WaButton>
                </div>
            </div>
        </header>
    )
}
