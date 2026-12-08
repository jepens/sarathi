import Link from 'next/link'
import { LOGIN_URL } from '@/lib/site/config'
import { container } from './launch-ui/section'
import { QissahWordmark } from './qissah-mark'
import { WaButton } from './wa-button'

const sections = [
    { href: '#cara-kerja', label: 'Cara kerja' },
    { href: '#fitur', label: 'Fitur' },
    { href: '#tanya-jawab', label: 'Tanya jawab' },
] as const

// Adapted from Launch UI's navbar (MIT, see launch-ui/LICENSE.md): a sticky
// bar over a blurred strip that fades out below it.
export function SiteHeader() {
    return (
        <header className="sticky top-0 z-50 -mb-4 px-4 pb-4">
            <div
                aria-hidden="true"
                className="absolute left-0 h-24 w-full bg-background/15 backdrop-blur-lg [mask-image:linear-gradient(to_top,transparent_0%,black_35%)]"
            />
            <div className={`${container} relative flex items-center justify-between gap-4 py-4`}>
                <div className="flex items-center gap-10">
                    <Link href="/" className="flex items-center">
                        <QissahWordmark className="text-[1.6rem]" />
                    </Link>
                    <nav aria-label="Bagian halaman" className="hidden items-center gap-7 md:flex">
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
                </div>

                <div className="flex items-center gap-4 sm:gap-5">
                    {/* Existing customers; the app lives on its own host. */}
                    <a href={LOGIN_URL} className="text-sm font-medium underline-offset-4 hover:underline">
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
