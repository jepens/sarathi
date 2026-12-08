// A real sequence, so it is numbered: this is the order things happen in.
const steps = [
    {
        title: 'Pelanggan mengirim chat',
        body: 'Ke nomor WhatsApp usaha Anda, seperti biasa. Siang, malam, atau saat Anda sedang di lokasi acara.',
    },
    {
        title: 'Qissah menjawab',
        body: 'Dari daftar harga, paket, dan panduan yang Anda berikan, dengan gaya bahasa yang Anda atur.',
    },
    {
        title: 'Calon pesanan tercatat',
        body: 'Nama, kebutuhan, dan tanggalnya masuk ke pipeline, jadi tidak ada yang hanya tersimpan di ingatan.',
    },
    {
        title: 'Anda mengambil alih',
        body: 'Saat pelanggan menawar, minta bicara dengan orang, atau siap memesan, percakapan sampai ke Anda.',
    },
] as const

export function HowItWorks() {
    return (
        <section id="cara-kerja" className="scroll-mt-16 border-t">
            <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
                <h2 className="q-display max-w-2xl text-[length:clamp(2rem,4.6vw,3.25rem)] font-bold leading-[1.04]">
                    Yang terjadi saat chat masuk
                </h2>
                <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
                    {steps.map((step, i) => (
                        <li key={step.title} className="border-t-2 border-q-ink pt-5">
                            <span aria-hidden="true" className="q-note block text-5xl leading-none text-q-nila">
                                {i + 1}
                            </span>
                            <h3 className="q-display mt-4 text-xl font-bold leading-tight">{step.title}</h3>
                            <p className="mt-2 leading-relaxed text-q-ink-soft">{step.body}</p>
                        </li>
                    ))}
                </ol>
            </div>
        </section>
    )
}
