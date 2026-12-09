import { ChevronDown } from 'lucide-react'
import { Section, SectionHeader, cardBody, container, sectionBody } from './launch-ui/section'

// The objections a business owner raises before trying an AI assistant on
// their WhatsApp number. Laid out after Launch UI's FAQ (MIT, see
// launch-ui/LICENSE.md) but with native <details>: no script, works with the
// keyboard.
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
        <Section id="tanya-jawab" className="scroll-mt-16">
            <div className={container}>
                <SectionHeader title="Tanya jawab" />
                <div className={`${sectionBody} mx-auto max-w-3xl border-t border-border/15`}>
                    {questions.map((item) => (
                        <details key={item.q} className="group border-b border-border/15">
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-base leading-snug font-semibold hover:underline sm:text-lg sm:leading-snug [&::-webkit-details-marker]:hidden">
                                {item.q}
                                <ChevronDown
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                                />
                            </summary>
                            <p className={`${cardBody} max-w-2xl pb-6`}>{item.a}</p>
                        </details>
                    ))}
                </div>
            </div>
        </Section>
    )
}
