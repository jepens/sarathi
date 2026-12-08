// Only capabilities that exist in the product today. Not listed on purpose:
// broadcasts, team roles, shipping integrations, clash warnings (none of them
// is built).
const groups = [
    {
        title: 'Di WhatsApp',
        items: [
            {
                name: 'Inbox WhatsApp',
                body: 'Semua chat pelanggan di satu layar, dengan label, balasan cepat, dan kiriman foto atau dokumen.',
            },
            {
                name: 'Jawaban dari info usaha Anda',
                body: 'Unggah daftar harga dan panduan sebagai PDF atau teks. Qissah menjawab berdasarkan itu dan katalog paket Anda.',
            },
            {
                name: 'Oper ke manusia',
                body: 'Qissah menyerahkan chat saat perlu Anda, dan Anda bisa mematikan AI di chat mana pun kapan saja.',
            },
            {
                name: 'Notifikasi di ponsel',
                body: 'Chat baru muncul sebagai notifikasi, dan dashboard bisa dipasang di ponsel seperti aplikasi.',
            },
        ],
    },
    {
        title: 'Di dashboard',
        items: [
            {
                name: 'Pipeline calon pesanan',
                body: 'Setiap calon pelanggan punya tahap yang jelas, dari baru masuk, penawaran, sampai jadi.',
            },
            {
                name: 'Daftar follow-up',
                body: 'Calon pelanggan yang diam tiga hari atau lebih muncul di daftar yang perlu disapa lagi.',
            },
            {
                name: 'Pesanan dan kalender',
                body: 'Pesanan yang sudah jadi tercatat dengan status pembayarannya dan tampil di satu kalender.',
            },
            {
                name: 'Laporan',
                body: 'Pendapatan, piutang, konversi, dan asal calon pelanggan, bisa diunduh sebagai PDF.',
            },
        ],
    },
] as const

export function Features() {
    return (
        <section id="fitur" className="scroll-mt-16 border-t">
            <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
                <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
                    <h2 className="q-display text-[length:clamp(2rem,4.6vw,3.25rem)] font-bold leading-[1.04]">
                        Dari chat pertama sampai pesanan jadi
                    </h2>
                    <p className="q-note border-l-2 border-q-nila pl-4 text-[1.3rem] leading-snug text-q-nila">
                        Ini yang sudah ada dan dipakai hari ini, bukan daftar rencana.
                    </p>
                </div>

                <div className="mt-12 grid gap-x-12 gap-y-12 lg:grid-cols-2">
                    {groups.map((group) => (
                        <div key={group.title}>
                            <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-q-ink-soft">
                                {group.title}
                            </h3>
                            <dl className="mt-4">
                                {group.items.map((item) => (
                                    <div key={item.name} className="border-t py-5">
                                        <dt className="q-display text-xl font-bold leading-tight">{item.name}</dt>
                                        <dd className="mt-1.5 leading-relaxed text-q-ink-soft">{item.body}</dd>
                                    </div>
                                ))}
                            </dl>
                        </div>
                    ))}
                </div>

                <p className="mt-10 max-w-3xl border-t pt-6 leading-relaxed text-q-ink-soft">
                    <span className="font-semibold text-q-ink">Fitur tambahan, diaktifkan tim kami sesuai kebutuhan:</span>{' '}
                    meeting online yang dijadwalkan langsung dari chat, ringkasan pagi lewat WhatsApp, dan proposal
                    yang dikirim lewat email.
                </p>
            </div>
        </section>
    )
}
