import { CONTACT_EMAIL, LEGAL_CITY, LEGAL_ENTITY, LOGIN_URL, SITE_NAME } from '@/lib/site/config'
import { QissahWordmark } from './qissah-mark'
import { WaButton } from './wa-button'

// Closing call to action, then the footer. Privacy and terms links are added
// once the documents in docs/legal are final; there is no placeholder link.
export function SiteFooter() {
    return (
        <>
            <section className="border-t">
                <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
                    <h2 className="q-display max-w-3xl text-[length:clamp(2.5rem,6.4vw,4.5rem)] font-bold leading-[1]">
                        Mulai juga dari <span className="q-mark whitespace-nowrap">satu chat.</span>
                    </h2>
                    <p className="mt-6 max-w-lg text-lg leading-relaxed text-q-ink-soft">
                        Ceritakan usaha Anda. Kami jawab apakah Qissah cocok, dan membantu memasangnya bila cocok.
                    </p>
                    <WaButton source="penutup" className="mt-9">
                        Chat tim Qissah di WhatsApp
                    </WaButton>
                </div>
            </section>

            <footer className="border-t">
                <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-10 sm:px-8 md:flex-row md:items-start md:justify-between">
                    <div className="max-w-md">
                        <p>
                            <QissahWordmark className="text-[1.5rem]" />
                        </p>
                        <p className="mt-4 text-sm leading-relaxed text-q-ink-soft">
                            {SITE_NAME} adalah layanan {LEGAL_ENTITY}, {LEGAL_CITY}.
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-q-ink-soft">
                            WhatsApp adalah merek dagang WhatsApp LLC. {SITE_NAME} tidak berafiliasi dengan Meta.
                        </p>
                    </div>
                    <ul className="flex flex-col gap-3 text-sm font-semibold">
                        <li>
                            <a href={LOGIN_URL} className="underline-offset-4 hover:text-q-nila hover:underline">
                                Masuk ke dashboard
                            </a>
                        </li>
                        {CONTACT_EMAIL && (
                            <li>
                                <a
                                    href={`mailto:${CONTACT_EMAIL}`}
                                    className="underline-offset-4 hover:text-q-nila hover:underline"
                                >
                                    {CONTACT_EMAIL}
                                </a>
                            </li>
                        )}
                    </ul>
                </div>
            </footer>
        </>
    )
}
