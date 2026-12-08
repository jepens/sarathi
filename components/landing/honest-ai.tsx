import { Bot, Handshake, SearchX, ShieldCheck, UserCheck } from 'lucide-react'
import { Section, container, glass, heading } from './launch-ui/section'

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
            <div className={`${container} flex flex-col items-center gap-10 sm:gap-16`}>
                <div className="flex max-w-2xl flex-col items-center gap-4 text-center">
                    <h2 className={heading}>AI yang tahu batasnya</h2>
                    <p className="text-muted-foreground sm:text-lg">
                        Qissah diatur dengan batas yang sama di semua usaha, apa pun gaya bahasa yang Anda pilih
                        untuk asisten Anda.
                    </p>
                </div>

                <ul className="grid w-full gap-4 sm:grid-cols-2">
                    {rules.map(({ icon: Icon, title, body }) => (
                        <li key={title} className={`${glass.card} flex gap-5 rounded-2xl p-6 sm:p-8`}>
                            <span
                                aria-hidden="true"
                                className={`${glass.raised} grid size-11 shrink-0 place-items-center rounded-xl text-q-kunyit`}
                            >
                                <Icon className="size-5 stroke-[1.25]" />
                            </span>
                            <div>
                                <h3 className="text-lg leading-tight font-semibold">{title}</h3>
                                <p className="mt-2 leading-relaxed text-muted-foreground">{body}</p>
                            </div>
                        </li>
                    ))}
                </ul>

                <p className="flex items-center gap-3 rounded-2xl border border-q-kunyit/30 bg-q-kunyit/10 px-5 py-3 text-sm font-medium text-q-kunyit sm:rounded-full sm:text-base">
                    <ShieldCheck aria-hidden="true" className="size-5 shrink-0 stroke-[1.5]" />
                    Data pelanggan Anda tidak kami pakai untuk melatih model AI.
                </p>
            </div>
        </Section>
    )
}
