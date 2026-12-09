import { ClipboardList, MessageCircle, Sparkles, UserCheck } from 'lucide-react'
import { Section, SectionHeader, cardBody, container, glass, sectionBody, stepChip } from './launch-ui/section'

// A real sequence, so it is numbered: this is the order things happen in.
// Each card is a subgrid over three shared rows (number, title, text), so the
// titles and the texts sit on the same lines across cards even when one title
// wraps.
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
            <div className={container}>
                <SectionHeader title="Yang terjadi saat chat masuk" />
                <ol className={`${sectionBody} grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5`}>
                    {steps.map(({ icon: Icon, title, body }, i) => (
                        <li key={title} className={`${glass.card} row-span-3 grid grid-rows-subgrid gap-0 rounded-2xl p-6`}>
                            <div className="flex items-center justify-between">
                                <span aria-hidden="true" className={`${stepChip} border-q-kunyit/40 text-q-kunyit`}>
                                    {i + 1}
                                </span>
                                <Icon aria-hidden="true" className="size-5 stroke-[1.5] text-muted-foreground" />
                            </div>
                            <h3 className="mt-5 text-[1.0625rem] leading-snug font-semibold">{title}</h3>
                            <p className={`${cardBody} mt-2`}>{body}</p>
                        </li>
                    ))}
                </ol>
            </div>
        </Section>
    )
}
