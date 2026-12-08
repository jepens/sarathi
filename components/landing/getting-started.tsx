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

export function GettingStarted() {
    return (
        <section id="mulai" className="scroll-mt-16">
            <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-12 px-5 py-16 sm:px-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:py-24">
                <div>
                    <h2 className="q-display text-[length:clamp(2rem,4.6vw,3.25rem)] font-bold leading-[1.04]">
                        Pemasangan kami bantu sampai jalan
                    </h2>
                    <ol className="mt-10">
                        {steps.map((step, i) => (
                            <li key={step.title} className="grid grid-cols-[2.75rem_minmax(0,1fr)] border-t py-6">
                                <span aria-hidden="true" className="q-note text-4xl leading-none text-q-nila">
                                    {i + 1}
                                </span>
                                <div>
                                    <h3 className="q-display text-xl font-bold leading-tight">{step.title}</h3>
                                    <p className="mt-1.5 leading-relaxed text-q-ink-soft">{step.body}</p>
                                </div>
                            </li>
                        ))}
                    </ol>
                    <WaButton source="mulai" className="mt-4">
                        Mulai dengan chat
                    </WaButton>
                </div>

                <aside aria-labelledby="perlu-tahu" className="lg:pt-24">
                    <div className="border-l-2 border-q-nila pl-5">
                        <h3 id="perlu-tahu" className="q-note text-[1.5rem] leading-tight text-q-nila">
                            Yang perlu Anda tahu sejak awal
                        </h3>
                        <ul className="mt-4 space-y-4 leading-relaxed">
                            <li>
                                Nomor yang disambungkan tidak lagi dipakai lewat aplikasi WhatsApp Business di ponsel.
                                Semua chat dibalas dari dashboard Qissah.
                            </li>
                            <li>
                                Biaya pesan WhatsApp ditagih Meta langsung kepada Anda, terpisah dari langganan Qissah.
                            </li>
                            <li>
                                Kami masih menerima usaha secara terbatas, jadi setiap pemasangan didampingi tim, bukan
                                daftar sendiri.
                            </li>
                        </ul>
                    </div>
                </aside>
            </div>
        </section>
    )
}
