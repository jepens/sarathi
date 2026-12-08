import { Bot, Handshake, SearchX, ShieldCheck, UserCheck } from 'lucide-react'
import { Section, SectionHeader, card, cardBody, cardTitle, container, iconTile, sectionBody } from './launch-ui/section'

// Each statement mirrors a rule the assistant runs under (lib/ai/guardrails.ts,
// lib/ai/rag.ts) or a commitment in the draft terms (docs/legal). Worded as
// "diatur untuk": these are rules given to a language model, not guarantees.
const rules = [
    {
        icon: Bot,
        title: 'Mengaku AI bila ditanya',
        body: 'Kalau pelanggan bertanya apakah ia sedang berbicara dengan bot atau manusia, Qissah menjawab jujur bahwa ia asisten virtual.',
    },
    {
        icon: SearchX,
        title: 'Tidak menebak',
        body: 'Bila jawabannya tidak ada di info yang Anda berikan, Qissah mengatakannya terus terang dan meneruskan pertanyaan itu ke tim Anda.',
    },
    {
        icon: Handshake,
        title: 'Tahu kapan menyerahkan',
        body: 'Saat pelanggan minta bicara dengan orang, menawar di luar wewenang, atau mulai kesal, chat diserahkan ke Anda dan AI berhenti membalas di chat itu.',
    },
    {
        icon: UserCheck,
        title: 'Keputusan tetap di Anda',
        body: 'Qissah mencatat dan memajukan calon pesanan, tetapi pesanan jadi, batal, dan konfirmasi pembayaran hanya Anda yang menetapkan.',
    },
] as const

export function HonestAi() {
    return (
        <Section>
            <div className={container}>
                <SectionHeader title="AI yang tahu batasnya">
                    Qissah diatur dengan batas yang sama di semua usaha, apa pun gaya bahasa yang Anda pilih untuk
                    asisten Anda.
                </SectionHeader>

                <ul className={`${sectionBody} grid gap-4 sm:grid-cols-2 lg:gap-5`}>
                    {rules.map(({ icon: Icon, title, body }) => (
                        <li key={title} className={`${card} flex gap-4 sm:gap-5`}>
                            <span aria-hidden="true" className={iconTile}>
                                <Icon />
                            </span>
                            <div>
                                <h3 className={cardTitle}>{title}</h3>
                                <p className={`${cardBody} mt-2`}>{body}</p>
                            </div>
                        </li>
                    ))}
                </ul>

                <p className="mx-auto mt-8 flex w-fit items-center gap-3 rounded-2xl border border-q-kunyit/30 bg-q-kunyit/10 px-5 py-3 text-[0.9375rem] font-medium text-q-kunyit sm:rounded-full">
                    <ShieldCheck aria-hidden="true" className="size-5 shrink-0 stroke-[1.5]" />
                    Data pelanggan Anda tidak kami pakai untuk melatih model AI.
                </p>
            </div>
        </Section>
    )
}
