import { AnnotatedChat } from './annotated-chat'
import { WaButton } from './wa-button'

export function Hero() {
    return (
        <section>
            <div className="mx-auto grid max-w-6xl gap-14 px-5 pb-16 pt-12 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12 lg:pb-24 lg:pt-20">
                <div>
                    <p className="q-note text-[1.35rem] leading-tight text-q-nila">
                        Asisten AI di nomor WhatsApp usaha Anda
                    </p>
                    <h1 className="q-display mt-4 text-[length:clamp(2.9rem,11vw,4.6rem)] font-bold leading-[0.98] lg:text-[length:clamp(3.6rem,5.5vw,4.6rem)]">
                        Setiap pesanan berawal dari <span className="q-mark whitespace-nowrap">satu chat.</span>
                    </h1>
                    <p className="mt-7 max-w-md text-lg leading-relaxed text-q-ink-soft">
                        Qissah membalas calon pelanggan dari daftar harga dan info yang Anda berikan, mencatat
                        setiap calon pesanan, lalu menyerahkan percakapan ke Anda saat perlu manusia.
                    </p>
                    <div className="mt-9 flex flex-wrap items-center gap-x-7 gap-y-4">
                        <WaButton source="hero">Chat tim Qissah di WhatsApp</WaButton>
                        <a
                            href="#cara-kerja"
                            className="font-semibold underline decoration-q-line decoration-2 underline-offset-[6px] transition-colors hover:decoration-q-nila"
                        >
                            Lihat cara kerjanya
                        </a>
                    </div>
                    <p className="mt-7 max-w-md text-sm leading-relaxed text-q-ink-soft">
                        Masih pilot terbatas. Tim kami membantu pemasangan sampai berjalan.
                    </p>
                </div>

                <AnnotatedChat />
            </div>
        </section>
    )
}
