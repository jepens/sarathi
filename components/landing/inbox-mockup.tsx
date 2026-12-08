import { SendHorizontal, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'

// The hero's product illustration: the Qissah inbox with one customer
// conversation. Every label describes behaviour the product really has
// (lib/ai/rag.ts): answers come from the uploaded knowledge base and catalogue,
// lead details are saved, and a negotiation beyond the assistant's authority is
// handed to the team, after which automatic replies stop for that chat.
//
// Drawn in the page's own palette on purpose; it is an illustration, not a
// screenshot and not a copy of the WhatsApp interface.

type Who = 'customer' | 'qissah' | 'team'

type ThreadItem =
    | { kind: 'stamp'; label: string }
    | { kind: 'msg'; who: Who; name: string; time: string; text: string; note?: string }

const thread: ThreadItem[] = [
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
        note: 'Dijawab dari daftar harga yang Anda unggah',
    },
    {
        kind: 'msg',
        who: 'customer',
        name: 'Dinda',
        time: '21.49',
        text: '14 Februari di Bekasi. Kalau sekalian ambil paket foto, bisa dapat diskon?',
    },
    {
        kind: 'msg',
        who: 'qissah',
        name: 'Qissah, asisten AI',
        time: '21.49',
        text: 'Tanggal 14 Februari sudah saya catat, Kak. Soal harga khusus, saya sambungkan ke Rina dari tim kami supaya dijawab langsung ya.',
        note: 'Tawar-menawar di luar wewenangnya: diserahkan ke tim, AI berhenti membalas',
    },
    { kind: 'stamp', label: 'Rabu pagi' },
    {
        kind: 'msg',
        who: 'team',
        name: 'Rina, tim Sekar Dekorasi',
        time: '07.58',
        text: 'Pagi Kak Dinda, saya Rina. Untuk dekorasi plus foto di 14 Februari, saya siapkan penawarannya sekarang ya.',
    },
]

const bubble: Record<Who, string> = {
    customer: 'rounded-bl-md border border-border/10 bg-foreground/[0.06]',
    qissah: 'rounded-br-md border border-q-nila/25 bg-q-nila/20',
    team: 'rounded-br-md border border-q-kunyit/25 bg-q-kunyit/15',
}

// Other conversations in the list. `by` says who is answering that chat.
const chats = [
    { name: 'Dinda', time: '07.58', snippet: 'Pagi Kak Dinda, saya Rina. Untuk dekorasi…', by: 'Tim', active: true },
    { name: 'Bu Ratna', time: '07.12', snippet: 'Kalau backdrop saja tanpa bunga, bisa?', by: 'AI', active: false },
    { name: 'Fajar', time: 'Kemarin', snippet: 'Baik, saya tunggu penawarannya ya', by: 'Tim', active: false },
    { name: 'Mbak Sari', time: 'Kemarin', snippet: 'Untuk akad di rumah, minimal berapa tamu?', by: 'AI', active: false },
    { name: 'Pak Hendra', time: 'Senin', snippet: 'Terima kasih, sampai ketemu hari Sabtu', by: 'Tim', active: false },
    { name: 'Kak Tania', time: 'Senin', snippet: 'Boleh lihat contoh dekorasi akad?', by: 'AI', active: false },
    { name: 'Yoga', time: 'Minggu', snippet: 'Oke Kak, saya kabari lagi besok ya', by: 'AI', active: false },
] as const

// What the assistant saved from this conversation. The fields and the stage
// names are the ones the dashboard uses (ChatWindow, lib/ai/tools.ts).
const lead = [
    { label: 'Acara', value: 'Dekorasi lamaran' },
    { label: 'Jumlah tamu', value: '50' },
    { label: 'Lokasi', value: 'Bekasi' },
    { label: 'Tanggal', value: '14 Februari' },
] as const

const stages = ['Baru', 'Kualifikasi', 'Penawaran'] as const

function ByTag({ by }: { by: 'AI' | 'Tim' }) {
    return (
        <span
            className={cn(
                'rounded-full px-1.5 py-px text-[0.65rem] leading-4 font-semibold',
                by === 'AI' ? 'bg-q-nila/20 text-q-nila' : 'bg-q-kunyit/15 text-q-kunyit',
            )}
        >
            {by}
        </span>
    )
}

export function InboxMockup() {
    return (
        <figure
            aria-label="Ilustrasi inbox Qissah: percakapan pelanggan yang dijawab asisten AI, dicatat sebagai calon pesanan, lalu diserahkan ke tim"
            className="w-full text-left text-sm"
        >
            {/* Window bar */}
            <div className="flex items-center justify-between gap-3 border-b border-border/10 px-4 py-2.5">
                <p className="flex items-center gap-3">
                    <span aria-hidden="true" className="flex gap-1.5">
                        <span className="size-2.5 rounded-full bg-foreground/15" />
                        <span className="size-2.5 rounded-full bg-foreground/15" />
                        <span className="size-2.5 rounded-full bg-foreground/15" />
                    </span>
                    <span className="font-semibold">Inbox</span>
                    <span className="hidden text-muted-foreground sm:inline">Sekar Dekorasi</span>
                </p>
                <p className="text-xs text-muted-foreground">
                    Ilustrasi<span className="hidden sm:inline">. Nama dan harga hanya contoh.</span>
                </p>
            </div>

            <div className="grid md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[16rem_minmax(0,1fr)_16rem]">
                {/* Conversation list */}
                <ul className="hidden border-r border-border/10 p-2 md:block">
                    {chats.map((chat) => (
                        <li
                            key={chat.name}
                            className={cn('flex gap-3 rounded-lg px-3 py-2.5', chat.active && 'bg-foreground/[0.06]')}
                        >
                            <span
                                aria-hidden="true"
                                className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground/10 text-xs font-semibold"
                            >
                                {chat.name.replace(/^(Bu|Pak|Mbak|Kak) /, '').charAt(0)}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="flex items-baseline justify-between gap-2">
                                    <span className="truncate font-semibold">{chat.name}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground">{chat.time}</span>
                                </span>
                                <span className="mt-0.5 flex items-center gap-2">
                                    <span className="truncate text-xs text-muted-foreground">{chat.snippet}</span>
                                    <ByTag by={chat.by} />
                                </span>
                            </span>
                        </li>
                    ))}
                </ul>

                {/* The conversation */}
                <div className="flex min-w-0 flex-col">
                    <div className="flex items-center justify-between gap-3 border-b border-border/10 px-4 py-3">
                        <p className="font-semibold">Dinda</p>
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                            AI mati di chat ini
                            <span aria-hidden="true" className="flex h-4 w-7 items-center rounded-full bg-foreground/15 px-0.5">
                                <span className="size-3 rounded-full bg-foreground/60" />
                            </span>
                        </p>
                    </div>

                    <ol className="flex flex-col gap-3 p-4">
                        {thread.map((item) => {
                            if (item.kind === 'stamp') {
                                return (
                                    <li
                                        key={item.label}
                                        className="py-1 text-center text-[0.7rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase"
                                    >
                                        {item.label}
                                    </li>
                                )
                            }
                            const mine = item.who !== 'customer'
                            return (
                                <li
                                    key={`${item.time}-${item.who}`}
                                    className={cn('flex flex-col', mine ? 'items-end' : 'items-start')}
                                >
                                    <p className="mb-1 px-1 text-xs text-muted-foreground">
                                        {item.name} · <time>{item.time}</time>
                                    </p>
                                    <p className={cn('max-w-[82%] rounded-2xl px-3.5 py-2.5 leading-relaxed', bubble[item.who])}>
                                        {item.text}
                                    </p>
                                    {item.note && (
                                        <p className="mt-1.5 flex max-w-[82%] items-start gap-1.5 px-1 text-xs text-q-kunyit">
                                            <Sparkles aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                                            {item.note}
                                        </p>
                                    )}
                                </li>
                            )
                        })}
                    </ol>

                    <div aria-hidden="true" className="mt-auto border-t border-border/10 p-4">
                        <div className="flex items-center justify-between rounded-lg border border-border/10 px-3.5 py-2.5 text-muted-foreground">
                            Tulis balasan…
                            <SendHorizontal className="size-4" />
                        </div>
                        {/* Room for the hero's fade: nothing to read down here. */}
                        <div className="h-20" />
                    </div>
                </div>

                {/* The lead the assistant saved from this conversation */}
                <div className="hidden border-l border-border/10 p-4 lg:block">
                    <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">Calon pesanan</p>
                    <p className="mt-3 text-base font-semibold">Dinda</p>
                    <dl className="mt-4 space-y-2.5">
                        {lead.map((row) => (
                            <div key={row.label} className="flex items-baseline justify-between gap-3">
                                <dt className="shrink-0 text-xs text-muted-foreground">{row.label}</dt>
                                <dd className="text-right">{row.value}</dd>
                            </div>
                        ))}
                    </dl>
                    <p className="mt-5 border-t border-border/10 pt-4 text-xs text-muted-foreground">Tahap</p>
                    <p className="mt-2 flex flex-wrap gap-1.5">
                        {stages.map((stage, i) => (
                            <span
                                key={stage}
                                className={cn(
                                    'rounded-full border px-2 py-0.5 text-[0.7rem] leading-4',
                                    i === 0
                                        ? 'border-q-kunyit/40 bg-q-kunyit/15 font-semibold text-q-kunyit'
                                        : 'border-border/15 text-muted-foreground',
                                )}
                            >
                                {stage}
                            </span>
                        ))}
                    </p>
                    <p className="mt-5 flex items-start gap-1.5 border-t border-border/10 pt-4 text-xs text-q-kunyit">
                        <Sparkles aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                        Dicatat otomatis dari percakapan
                    </p>
                </div>
            </div>
        </figure>
    )
}
