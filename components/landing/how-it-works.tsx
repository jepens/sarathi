import { ClipboardList, MessageCircle, Sparkles, UserCheck } from 'lucide-react'
import { Section, container, glass, heading } from './launch-ui/section'

// A real sequence, so it is numbered: this is the order things happen in.
const steps = [
    {
        icon: MessageCircle,
        title: 'Pelanggan mengirim chat',
        body: 'Ke nomor WhatsApp usaha Anda, seperti biasa. Siang, malam, atau saat Anda sedang di lokasi acara.',
    },
    {
        icon: Sparkles,
        title: 'Qissah menjawab',
        body: 'Dari daftar harga, paket, dan panduan yang Anda berikan, dengan gaya bahasa yang Anda atur.',
    },
    {
        icon: ClipboardList,
        title: 'Calon pesanan tercatat',
        body: 'Nama, kebutuhan, dan tanggalnya masuk ke pipeline, jadi tidak ada yang hanya tersimpan di ingatan.',
    },
    {
        icon: UserCheck,
        title: 'Anda mengambil alih',
        body: 'Saat pelanggan menawar, minta bicara dengan orang, atau siap memesan, percakapan sampai ke Anda.',
    },
] as const

export function HowItWorks() {
    return (
        <Section id="cara-kerja" className="scroll-mt-16">
            <div className={`${container} flex flex-col items-center gap-10 sm:gap-16`}>
                <h2 className={heading}>Yang terjadi saat chat masuk</h2>
                <ol className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {steps.map(({ icon: Icon, title, body }, i) => (
                        <li key={title} className={`${glass.card} flex flex-col gap-4 rounded-2xl p-6`}>
                            <div className="flex items-center justify-between">
                                <span
                                    aria-hidden="true"
                                    className="grid size-8 place-items-center rounded-full border border-q-kunyit/40 text-sm font-semibold text-q-kunyit"
                                >
                                    {i + 1}
                                </span>
                                <Icon aria-hidden="true" className="size-5 stroke-[1.25] text-muted-foreground" />
                            </div>
                            <h3 className="text-lg leading-tight font-semibold">{title}</h3>
                            <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
                        </li>
                    ))}
                </ol>
            </div>
        </Section>
    )
}
