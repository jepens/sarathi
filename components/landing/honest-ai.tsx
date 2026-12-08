// Each statement mirrors a rule the assistant runs under (lib/ai/guardrails.ts,
// lib/ai/rag.ts) or a commitment in the draft terms (docs/legal). Worded as
// "diatur untuk": these are rules given to a language model, not guarantees.
const rules = [
    {
        title: 'Mengaku AI bila ditanya',
        body: 'Kalau pelanggan bertanya apakah ia sedang berbicara dengan bot atau manusia, Qissah menjawab jujur bahwa ia asisten virtual.',
    },
    {
        title: 'Tidak menebak',
        body: 'Bila jawabannya tidak ada di info yang Anda berikan, Qissah mengatakannya terus terang dan meneruskan pertanyaan itu ke tim Anda.',
    },
    {
        title: 'Tahu kapan menyerahkan',
        body: 'Saat pelanggan minta bicara dengan orang, menawar di luar wewenang, atau mulai kesal, chat diserahkan ke Anda dan AI berhenti membalas di chat itu.',
    },
    {
        title: 'Keputusan tetap di Anda',
        body: 'Qissah mencatat dan memajukan calon pesanan, tetapi pesanan jadi, batal, dan konfirmasi pembayaran hanya Anda yang menetapkan.',
    },
] as const

export function HonestAi() {
    return (
        <section className="bg-q-ink text-q-paper">
            <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
                <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                    <h2 className="q-display text-[length:clamp(2rem,4.6vw,3.25rem)] font-bold leading-[1.04]">
                        AI yang tahu batasnya
                    </h2>
                    <p className="max-w-xl text-lg leading-relaxed text-q-paper/75 lg:pt-3">
                        Qissah diatur dengan batas yang sama di semua usaha, apa pun gaya bahasa yang Anda pilih
                        untuk asisten Anda.
                    </p>
                </div>

                <ul className="mt-12 grid gap-x-12 sm:grid-cols-2">
                    {rules.map((rule) => (
                        <li key={rule.title} className="border-t border-q-paper/20 py-6">
                            <h3 className="q-display text-xl font-bold leading-tight">{rule.title}</h3>
                            <p className="mt-2 leading-relaxed text-q-paper/75">{rule.body}</p>
                        </li>
                    ))}
                </ul>

                <p className="q-note mt-6 border-t border-q-paper/20 pt-7 text-[1.5rem] leading-snug text-q-kunyit">
                    Dan data pelanggan Anda tidak kami pakai untuk melatih model AI.
                </p>
            </div>
        </section>
    )
}
