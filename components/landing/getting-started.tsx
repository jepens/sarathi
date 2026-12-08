import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Section, container, glass, heading } from './launch-ui/section'
import { WaButton } from './wa-button'

// Onboarding is done with the team (closed pilot), so the steps say so. Also a
// real sequence, but it deliberately looks different from "Cara kerja": that
// one is what the product does, this one is what the customer does.
const steps = [
    {
        title: 'Chat tim kami',
        body: 'Ceritakan usaha Anda dan bagaimana pesanan biasanya masuk. Kami jawab terus terang apakah Qissah cocok.',
    },
    {
        title: 'Nomor WhatsApp usaha disambungkan',
        body: 'Tim kami menyiapkan sambungan ke WhatsApp Business Platform. Akun bisnis Meta dan nomornya tetap milik Anda.',
    },
    {
        title: 'Isi info usaha, lalu coba',
        body: 'Unggah daftar harga dan panduan, atur gaya bahasa asisten, lalu uji jawabannya di dashboard sebelum pelanggan yang mencoba.',
    },
] as const

const caveats = [
    'Nomor yang disambungkan tidak lagi dipakai lewat aplikasi WhatsApp Business di ponsel. Semua chat dibalas dari dashboard Qissah.',
    'Biaya pesan WhatsApp ditagih Meta langsung kepada Anda, terpisah dari langganan Qissah.',
    'Kami masih menerima usaha secara terbatas, jadi setiap pemasangan didampingi tim, bukan daftar sendiri.',
] as const

export function GettingStarted() {
    return (
        <Section id="mulai" className="scroll-mt-16">
            <div className={`${container} grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16`}>
                <div>
                    <h2 className={cn(heading, 'text-left')}>Pemasangan kami bantu sampai jalan</h2>
                    <ol className="mt-10">
                        {steps.map((step, i) => (
                            <li key={step.title} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-4 border-t border-border/10 py-6">
                                <span
                                    aria-hidden="true"
                                    className="grid size-8 place-items-center rounded-full border border-q-kunyit/40 text-sm font-semibold text-q-kunyit"
                                >
                                    {i + 1}
                                </span>
                                <div>
                                    <h3 className="text-lg leading-tight font-semibold">{step.title}</h3>
                                    <p className="mt-1.5 leading-relaxed text-muted-foreground">{step.body}</p>
                                </div>
                            </li>
                        ))}
                    </ol>
                    <WaButton source="mulai" className="mt-4">
                        Mulai dengan chat
                    </WaButton>
                </div>

                <aside aria-labelledby="perlu-tahu" className={`${glass.raised} self-start rounded-2xl p-6 sm:p-8 lg:mt-28`}>
                    <h3 id="perlu-tahu" className="flex items-center gap-2.5 text-lg leading-tight font-semibold">
                        <Info aria-hidden="true" className="size-5 shrink-0 stroke-[1.5] text-q-kunyit" />
                        Yang perlu Anda tahu sejak awal
                    </h3>
                    <ul className="mt-5 space-y-4 leading-relaxed text-muted-foreground">
                        {caveats.map((caveat) => (
                            <li key={caveat} className="border-l border-q-kunyit/40 pl-4">
                                {caveat}
                            </li>
                        ))}
                    </ul>
                </aside>
            </div>
        </Section>
    )
}
