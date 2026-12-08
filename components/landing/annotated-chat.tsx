import type { CSSProperties } from 'react'

// The page's signature: one customer conversation, told with margin notes
// that say what the assistant is doing. Every note describes behaviour the
// product really has (lib/ai/rag.ts): answers come from the uploaded knowledge
// base and catalogue, lead details are saved, and a negotiation beyond the
// assistant's authority is handed to the team, after which automatic replies
// stop for that chat.
//
// Bubbles use the Qissah palette on purpose; this is an illustration, not a
// copy of the WhatsApp interface.

type Who = 'customer' | 'qissah' | 'team'

type Item =
    | { kind: 'stamp'; label: string }
    | { kind: 'msg'; who: Who; name: string; time: string; text: string; note?: string }

const thread: Item[] = [
    { kind: 'stamp', label: 'Selasa malam' },
    {
        kind: 'msg',
        who: 'customer',
        name: 'Dinda',
        time: '21.47',
        text: 'Halo, mau tanya. Paket dekorasi lamaran untuk 50 tamu berapa ya?',
    },
    {
        kind: 'msg',
        who: 'qissah',
        name: 'Qissah, asisten AI',
        time: '21.47',
        text: 'Halo Kak Dinda! Untuk 50 tamu ada Paket Melati, Rp6.500.000, sudah termasuk backdrop, bunga segar, dan kursi tamu. Acaranya tanggal berapa, Kak?',
        note: 'Dijawab dari daftar harga yang Anda unggah.',
    },
    {
        kind: 'msg',
        who: 'customer',
        name: 'Dinda',
        time: '21.49',
        text: '14 Februari di Bekasi. Kalau sekalian ambil paket foto, bisa dapat diskon?',
        note: 'Nama, tanggal, dan kebutuhannya tercatat sebagai calon pesanan.',
    },
    {
        kind: 'msg',
        who: 'qissah',
        name: 'Qissah, asisten AI',
        time: '21.49',
        text: 'Tanggal 14 Februari sudah saya catat, Kak. Soal harga khusus, saya sambungkan ke Rina dari tim kami supaya dijawab langsung ya.',
        note: 'Tawar-menawar di luar wewenangnya, jadi chat diserahkan ke tim. AI berhenti membalas di sini.',
    },
    { kind: 'stamp', label: 'Rabu pagi' },
    {
        kind: 'msg',
        who: 'team',
        name: 'Rina, tim Sekar Dekorasi',
        time: '07.58',
        text: 'Pagi Kak Dinda, saya Rina. Untuk dekorasi plus foto di 14 Februari, saya siapkan penawarannya sekarang ya.',
        note: 'Anda melanjutkan di inbox yang sama, dengan seluruh riwayat chat.',
    },
]

const bubble: Record<Who, string> = {
    customer: 'rounded-bl-md border bg-q-sheet',
    qissah: 'rounded-br-md bg-q-nila-wash',
    team: 'rounded-br-md bg-q-kunyit-wash',
}

// Two columns from lg up: the chat, then the margin. The margin cell is always
// rendered so its left border reads as one continuous margin rule.
const row = 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_14rem]'
const marginCell = 'lg:border-l lg:pl-5'

export function AnnotatedChat() {
    return (
        <figure aria-label="Contoh percakapan pelanggan dengan Qissah, dengan catatan tentang apa yang dikerjakan AI">
            <div className={row}>
                <p className="flex items-baseline gap-2 pb-3 lg:pr-6">
                    <span className="text-sm font-bold">Sekar Dekorasi</span>
                    <span className="text-sm text-q-ink-soft">nomor WhatsApp usaha</span>
                </p>
                <p className={`q-note hidden pb-3 text-base text-q-ink-soft lg:block ${marginCell}`}>catatan</p>
            </div>

            <ol>
                {thread.map((item, i) => {
                    const delay = { '--q-i': i } as CSSProperties
                    if (item.kind === 'stamp') {
                        return (
                            <li key={item.label} className={`q-reveal ${row}`} style={delay}>
                                <p className="py-3 text-center text-xs font-semibold uppercase tracking-[0.14em] text-q-ink-soft lg:pr-6">
                                    {item.label}
                                </p>
                                <div aria-hidden="true" className={`hidden lg:block ${marginCell}`} />
                            </li>
                        )
                    }
                    const mine = item.who !== 'customer'
                    return (
                        <li key={`${item.time}-${item.who}`} className={`q-reveal ${row}`} style={delay}>
                            <div className={`flex flex-col py-2 lg:pr-6 ${mine ? 'items-end' : 'items-start'}`}>
                                <p className="mb-1 px-1 text-xs font-medium text-q-ink-soft">
                                    {item.name} · <time>{item.time}</time>
                                </p>
                                <p className={`max-w-[88%] rounded-2xl px-4 py-3 text-[0.95rem] leading-relaxed ${bubble[item.who]}`}>
                                    {item.text}
                                </p>
                            </div>
                            <div className={`${marginCell} ${item.note ? 'pb-3 lg:py-2' : 'hidden lg:block'}`}>
                                {item.note && (
                                    <p className="q-note relative ml-2 border-l-2 border-q-nila pl-3 text-[1.15rem] leading-snug text-q-nila lg:ml-0 lg:mt-6 lg:border-l-0 lg:pl-0 lg:before:absolute lg:before:-left-5 lg:before:top-[0.62em] lg:before:h-px lg:before:w-3.5 lg:before:bg-q-nila">
                                        {item.note}
                                    </p>
                                )}
                            </div>
                        </li>
                    )
                })}
            </ol>

            <figcaption className="mt-4 text-xs text-q-ink-soft">
                Contoh percakapan. Nama usaha, nama orang, dan harga hanya ilustrasi.
            </figcaption>
        </figure>
    )
}
