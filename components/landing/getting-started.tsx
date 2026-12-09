import { ReceiptText, Smartphone, UsersRound } from 'lucide-react'
import { Section, SectionHeader, card, cardBody, cardTitle, container, eyebrow, sectionBody, stepChip } from './launch-ui/section'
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
    {
        icon: Smartphone,
        title: 'Chat dibalas dari dashboard',
        body: 'Nomor yang disambungkan tidak lagi dipakai lewat aplikasi WhatsApp Business di ponsel.',
    },
    {
        icon: ReceiptText,
        title: 'Biaya pesan dari Meta terpisah',
        body: 'Biaya pesan WhatsApp ditagih Meta langsung kepada Anda, di luar langganan Qissah.',
    },
    {
        icon: UsersRound,
        title: 'Belum bisa daftar sendiri',
        body: 'Kami masih menerima usaha secara terbatas, jadi setiap pemasangan didampingi tim.',
    },
] as const

// Two cards of the same build, side by side: what happens, and what to know.
const row = 'flex gap-4 py-5 first:pt-0 last:pb-0'

export function GettingStarted() {
    return (
        <Section id="mulai" className="scroll-mt-16">
            <div className={container}>
                <SectionHeader title="Pemasangan kami bantu sampai jalan" />

                <div className={`${sectionBody} grid gap-4 lg:grid-cols-2 lg:gap-5`}>
                    <div className={card}>
                        <h3 className={eyebrow}>Tiga langkah</h3>
                        <ol className="mt-6 divide-y divide-border/10">
                            {steps.map((step, i) => (
                                <li key={step.title} className={row}>
                                    <span aria-hidden="true" className={`${stepChip} border-q-kunyit/40 text-q-kunyit`}>
                                        {i + 1}
                                    </span>
                                    <div>
                                        <h4 className={cardTitle}>{step.title}</h4>
                                        <p className={`${cardBody} mt-1.5`}>{step.body}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </div>

                    <aside aria-labelledby="perlu-tahu" className={card}>
                        <h3 id="perlu-tahu" className={eyebrow}>
                            Yang perlu Anda tahu sejak awal
                        </h3>
                        <ul className="mt-6 divide-y divide-border/10">
                            {caveats.map(({ icon: Icon, title, body }) => (
                                <li key={title} className={row}>
                                    <span aria-hidden="true" className={`${stepChip} border-border/20 text-muted-foreground`}>
                                        <Icon />
                                    </span>
                                    <div>
                                        <h4 className={cardTitle}>{title}</h4>
                                        <p className={`${cardBody} mt-1.5`}>{body}</p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </aside>
                </div>

                <div className="mt-10 flex justify-center">
                    <WaButton source="mulai">Mulai dengan chat</WaButton>
                </div>
            </div>
        </Section>
    )
}
