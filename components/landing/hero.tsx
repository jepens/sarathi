import { ArrowRight } from 'lucide-react'
import { Glow } from './launch-ui/glow'
import { Mockup, MockupFrame } from './launch-ui/mockup'
import { Section, container, glass } from './launch-ui/section'
import { InboxMockup } from './inbox-mockup'
import { WaButton } from './wa-button'

// Adapted from Launch UI's hero (MIT, see launch-ui/LICENSE.md): badge,
// headline, one action, then the product in a frame with the glow behind it.
// The section fades out over its last 10rem, so the mockup sinks into the page.
export function Hero() {
    return (
        <Section className="overflow-hidden pt-10 pb-0 [mask-image:linear-gradient(to_top,transparent_0,black_10rem)] sm:pt-16 sm:pb-0 md:pt-20 md:pb-0">
            <div className={`${container} flex flex-col items-center gap-6 text-center sm:gap-10`}>
                <p className="q-appear inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full border border-border/20 px-3 py-1 text-xs font-semibold">
                    <span className="text-muted-foreground">Masih pilot terbatas</span>
                    <a href="#mulai" className="flex items-center gap-1 underline-offset-4 hover:underline">
                        Pemasangan dibantu tim
                        <ArrowRight aria-hidden="true" className="size-3" />
                    </a>
                </p>

                <h1 className="q-appear q-display relative z-10 max-w-5xl bg-linear-to-r from-foreground to-muted-foreground bg-clip-text text-[length:clamp(2.5rem,11.5vw,3.75rem)] leading-[1.05] font-semibold text-transparent sm:text-balance sm:text-6xl sm:leading-[1.05] md:text-7xl lg:text-8xl lg:leading-[1.05]">
                    Setiap pesanan berawal dari <span className="whitespace-nowrap text-q-kunyit">satu chat.</span>
                </h1>

                <p className="q-appear relative z-10 max-w-[740px] text-base font-medium text-balance text-muted-foreground [--q-delay:100ms] sm:text-xl">
                    Qissah adalah asisten AI di nomor WhatsApp usaha Anda. Ia membalas calon pelanggan dari daftar
                    harga dan info yang Anda berikan, mencatat setiap calon pesanan, lalu menyerahkan percakapan ke
                    Anda saat perlu manusia.
                </p>

                <div className="q-appear relative z-10 flex flex-col items-center justify-center gap-3 [--q-delay:300ms] sm:flex-row sm:gap-4">
                    <WaButton source="hero">Chat tim Qissah di WhatsApp</WaButton>
                    <a
                        href="#cara-kerja"
                        className={`${glass.button} inline-flex h-12 items-center justify-center rounded-lg px-6 font-semibold shadow-md transition-colors`}
                    >
                        Lihat cara kerjanya
                    </a>
                </div>

                <div className="relative w-full pt-8 sm:pt-12">
                    <MockupFrame className="q-appear [--q-delay:700ms]">
                        <Mockup className="w-full bg-background/90">
                            <InboxMockup />
                        </Mockup>
                    </MockupFrame>
                    <Glow variant="top" className="q-appear-zoom [--q-delay:1000ms]" />
                </div>
            </div>
        </Section>
    )
}
