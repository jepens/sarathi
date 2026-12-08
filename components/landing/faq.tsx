// The objections a business owner raises before trying an AI assistant on
// their WhatsApp number. Native <details>: no script, works with the keyboard.
const questions = [
    {
        q: 'Apakah nomor WhatsApp saya harus ganti?',
        a: 'Tidak harus. Nomor usaha yang sekarang bisa dipakai, dengan syarat nomor itu dipindahkan dari aplikasi WhatsApp Business ke WhatsApp Business Platform. Setelah itu chat dibalas dari dashboard Qissah, bukan lagi dari aplikasi di ponsel. Tim kami menjelaskan langkahnya sebelum ada yang dipindah.',
    },
    {
        q: 'Bagaimana kalau AI tidak tahu jawabannya?',
        a: 'Qissah diatur untuk tidak menebak. Ia mengatakan terus terang bahwa informasinya belum ada, meneruskan pertanyaan itu ke tim Anda, lalu tetap membantu hal lain yang bisa dijawabnya.',
    },
    {
        q: 'Apakah pelanggan tahu mereka dibalas AI?',
        a: 'Bila pelanggan bertanya langsung, Qissah mengaku sebagai asisten virtual. Kami juga meminta setiap usaha memberi tahu pelanggannya bahwa sebagian chat dijawab asisten AI.',
    },
    {
        q: 'Bisakah saya mengambil alih chat kapan saja?',
        a: 'Bisa. Matikan AI di chat itu dan balas sendiri dari inbox. AI tidak membalas lagi di chat tersebut sampai Anda menyalakannya kembali.',
    },
    {
        q: 'Berapa biayanya?',
        a: 'Langganan dibayar per bulan, dan besarnya kami sampaikan lewat chat sesuai kebutuhan usaha Anda. Di luar langganan ada biaya pesan WhatsApp yang ditagih Meta langsung kepada Anda.',
    },
    {
        q: 'Usaha seperti apa yang cocok?',
        a: 'Usaha jasa yang menerima pertanyaan dan menutup pesanan lewat WhatsApp: event organizer, wedding organizer, katering, dekorasi, studio foto, travel, dan sejenisnya.',
    },
    {
        q: 'Di mana data saya disimpan?',
        a: 'Server aplikasi berada di Jakarta, basis data di Singapura, dan model AI dijalankan oleh OpenAI di Amerika Serikat. Data tiap usaha dipisah di tingkat basis data, dan seluruh koneksi memakai HTTPS.',
    },
] as const

export function Faq() {
    return (
        <section id="tanya-jawab" className="scroll-mt-16 border-t">
            <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-8 px-5 py-16 sm:px-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-24">
                <h2 className="q-display text-[length:clamp(2rem,4.6vw,3.25rem)] font-bold leading-[1.04]">Tanya jawab</h2>
                <div className="q-faq border-b">
                    {questions.map((item) => (
                        <details key={item.q} className="group border-t">
                            <summary className="flex items-start justify-between gap-6 py-5">
                                <span className="q-display text-xl font-bold leading-snug">{item.q}</span>
                                <span
                                    aria-hidden="true"
                                    className="q-faq-sign mt-0.5 text-2xl leading-none text-q-nila"
                                >
                                    +
                                </span>
                            </summary>
                            <p className="max-w-2xl pb-6 leading-relaxed text-q-ink-soft">{item.a}</p>
                        </details>
                    ))}
                </div>
            </div>
        </section>
    )
}
