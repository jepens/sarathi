import { CONTACT_EMAIL, LEGAL_CITY, LEGAL_ENTITY, LOGIN_URL, SITE_NAME, waLink } from '@/lib/site/config'
import { Glow } from './launch-ui/glow'
import { Section, SectionHeader, container } from './launch-ui/section'
import { QissahWordmark } from './qissah-mark'
import { WaButton } from './wa-button'

const pages = [
    { href: '#cara-kerja', label: 'Cara kerja' },
    { href: '#fitur', label: 'Fitur' },
    { href: '#mulai', label: 'Cara mulai' },
    { href: '#tanya-jawab', label: 'Tanya jawab' },
] as const

const link = 'text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline'

// Closing call to action, then the footer, both after Launch UI's (MIT, see
// launch-ui/LICENSE.md). Privacy and terms links are added once the documents
// in docs/legal are final; there is no placeholder link.
export function SiteFooter() {
    return (
        <>
            <Section className="group relative overflow-hidden">
                <div className={`${container} relative z-10 flex flex-col items-center`}>
                    <SectionHeader
                        title={
                            <>
                                Mulai juga dari <span className="whitespace-nowrap text-q-kunyit">satu chat.</span>
                            </>
                        }
                        className="max-w-xl"
                    >
                        Ceritakan usaha Anda. Kami jawab apakah Qissah cocok, dan membantu memasangnya bila cocok.
                    </SectionHeader>
                    <WaButton source="penutup" className="mt-8">
                        Chat tim Qissah di WhatsApp
                    </WaButton>
                </div>
                <div className="absolute top-0 left-0 h-full w-full translate-y-4 opacity-80 transition-all duration-500 ease-in-out group-hover:-translate-y-8 group-hover:opacity-100 motion-reduce:transition-none">
                    <Glow variant="bottom" />
                </div>
            </Section>

            <footer className="w-full bg-background">
                <div className={`${container} pt-14 pb-8`}>
                    <div className="grid grid-cols-2 gap-x-8 gap-y-10 md:grid-cols-[2fr_1fr_1fr]">
                        <div className="col-span-2 flex flex-col gap-4 md:col-span-1">
                            <div>
                                <QissahWordmark className="text-[1.5rem]" />
                            </div>
                            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
                                Asisten AI di nomor WhatsApp usaha Anda, untuk usaha jasa yang menerima pesanan lewat
                                chat.
                            </p>
                        </div>
                        <div className="flex flex-col gap-3">
                            <h3 className="text-sm font-semibold">Halaman</h3>
                            {pages.map((page) => (
                                <a key={page.href} href={page.href} className={link}>
                                    {page.label}
                                </a>
                            ))}
                        </div>
                        <div className="flex flex-col gap-3">
                            <h3 className="text-sm font-semibold">Kontak</h3>
                            <a href={waLink('footer')} target="_blank" rel="noopener noreferrer" className={link}>
                                Chat di WhatsApp
                            </a>
                            {CONTACT_EMAIL && (
                                <a href={`mailto:${CONTACT_EMAIL}`} className={link}>
                                    {CONTACT_EMAIL}
                                </a>
                            )}
                            <a href={LOGIN_URL} className={link}>
                                Masuk ke dashboard
                            </a>
                        </div>
                    </div>
                    <div className="mt-12 flex flex-col gap-2 border-t border-border/15 pt-6 text-xs leading-relaxed text-muted-foreground md:flex-row md:justify-between md:gap-8">
                        <p>
                            {SITE_NAME} adalah layanan {LEGAL_ENTITY}, {LEGAL_CITY}.
                        </p>
                        <p>WhatsApp adalah merek dagang WhatsApp LLC. {SITE_NAME} tidak berafiliasi dengan Meta.</p>
                    </div>
                </div>
            </footer>
        </>
    )
}
