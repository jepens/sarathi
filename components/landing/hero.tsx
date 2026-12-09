import { ArrowRight } from 'lucide-react'
import { Glow } from './launch-ui/glow'
import { Mockup, MockupFrame } from './launch-ui/mockup'
import { Section, container, glass } from './launch-ui/section'
import { InboxMockup } from './inbox-mockup'
import { WaButton } from './wa-button'

// Adapted from Launch UI's hero (MIT, see launch-ui/LICENSE.md): badge,
// headline, one action, then the product in a frame with the glow behind it.
// The text stack tapers (headline widest, then the paragraph, then the
// buttons) and the gaps grow towards the mockup, so the eye reads it as one
// block above one picture. The section fades out over its last 10rem, so the
// mockup sinks into the page.
export function Hero() {
    return (
        <Section className="overflow-hidden pt-12 pb-0 [mask-image:linear-gradient(to_top,transparent_0,black_10rem)] sm:pt-16 sm:pb-0 lg:pt-20 lg:pb-0">
            <div className={`${container} flex flex-col items-center text-center`}>
                <p className="q-appear inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full border border-border/20 px-3.5 py-1.5 text-xs font-semibold">
                    <span className="text-muted-foreground">Masih pilot terbatas</span>
                    <a href="#mulai" className="flex items-center gap-1 underline-offset-4 hover:underline">
                        Pemasangan dibantu tim
                        <ArrowRight aria-hidden="true" className="size-3" />
                    </a>
                </p>

                <h1 className="q-appear q-display relative z-10 mt-6 bg-linear-to-r from-foreground to-muted-foreground bg-clip-text text-[length:clamp(2.5rem,11.5vw,3.5rem)] leading-[1.05] font-semibold text-transparent sm:text-6xl sm:leading-[1.05] lg:text-[5rem] lg:leading-[1.02] xl:text-[5.5rem]">
                    Setiap pesanan berawal <br className="hidden sm:inline" />
                    dari <span className="whitespace-nowrap text-q-kunyit">satu chat.</span>
                </h1>

                <p className="q-appear relative z-10 mt-6 max-w-[46rem] text-base leading-relaxed font-medium text-pretty text-muted-foreground [--q-delay:100ms] sm:text-lg lg:text-xl lg:leading-relaxed">
                    Qissah adalah asisten AI di nomor WhatsApp usaha Anda. Ia membalas calon pelanggan dari daftar
                    harga dan info yang Anda berikan, mencatat setiap calon pesanan, lalu menyerahkan percakapan ke
                    Anda saat perlu manusia.
                </p>

                <div className="q-appear relative z-10 mt-8 flex w-full flex-col items-center justify-center gap-3 [--q-delay:300ms] sm:w-auto sm:flex-row sm:gap-4">
                    <WaButton source="hero" className="w-full max-w-xs sm:w-auto sm:max-w-none">
                        Chat tim Qissah di WhatsApp
                    </WaButton>
                    <a
                        href="#cara-kerja"
                        className={`${glass.button} inline-flex h-12 w-full max-w-xs items-center justify-center rounded-lg px-6 font-semibold shadow-md transition-colors sm:w-auto sm:max-w-none`}
                    >
                        Lihat cara kerjanya
                    </a>
                </div>

                <div className="relative mt-14 w-full sm:mt-16">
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
