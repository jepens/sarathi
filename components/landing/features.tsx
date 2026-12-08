import { BellRing, BookOpenText, CalendarCheck, ChartColumn, Headset, Inbox, Kanban, ListTodo } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Item, ItemDescription, ItemIcon, ItemTitle } from './launch-ui/item'
import { Section, container, glass, heading } from './launch-ui/section'

// Only capabilities that exist in the product today. Not listed on purpose:
// broadcasts, team roles, shipping integrations, clash warnings (none of them
// is built). First four: what happens on WhatsApp. Last four: the dashboard.
const items = [
    {
        icon: Inbox,
        name: 'Inbox WhatsApp',
        body: 'Semua chat pelanggan di satu layar, dengan label, balasan cepat, dan kiriman foto atau dokumen.',
    },
    {
        icon: BookOpenText,
        name: 'Jawaban dari info usaha Anda',
        body: 'Unggah daftar harga dan panduan sebagai PDF atau teks. Qissah menjawab berdasarkan itu dan katalog paket Anda.',
    },
    {
        icon: Headset,
        name: 'Oper ke manusia',
        body: 'Qissah menyerahkan chat saat perlu Anda, dan Anda bisa mematikan AI di chat mana pun kapan saja.',
    },
    {
        icon: BellRing,
        name: 'Notifikasi di ponsel',
        body: 'Chat baru muncul sebagai notifikasi, dan dashboard bisa dipasang di ponsel seperti aplikasi.',
    },
    {
        icon: Kanban,
        name: 'Pipeline calon pesanan',
        body: 'Setiap calon pelanggan punya tahap yang jelas, dari baru masuk, penawaran, sampai jadi.',
    },
    {
        icon: ListTodo,
        name: 'Daftar follow-up',
        body: 'Calon pelanggan yang diam tiga hari atau lebih muncul di daftar yang perlu disapa lagi.',
    },
    {
        icon: CalendarCheck,
        name: 'Pesanan dan kalender',
        body: 'Pesanan yang sudah jadi tercatat dengan status pembayarannya dan tampil di satu kalender.',
    },
    {
        icon: ChartColumn,
        name: 'Laporan',
        body: 'Pendapatan, piutang, konversi, dan asal calon pelanggan, bisa diunduh sebagai PDF.',
    },
] as const

// Adapted from Launch UI's "items" section (MIT, see launch-ui/LICENSE.md).
export function Features() {
    return (
        <Section id="fitur" className="scroll-mt-16">
            <div className={`${container} flex flex-col items-center gap-8 sm:gap-16`}>
                <div className="flex flex-col items-center gap-4 text-center">
                    <h2 className={cn(heading, 'max-w-[640px]')}>Dari chat pertama sampai pesanan jadi</h2>
                    <p className="max-w-xl text-muted-foreground sm:text-lg">
                        Ini yang sudah ada dan dipakai hari ini, bukan daftar rencana.
                    </p>
                </div>

                <div className="grid w-full gap-x-4 gap-y-2 sm:grid-cols-2 sm:gap-y-6 lg:grid-cols-4">
                    {items.map(({ icon: Icon, name, body }) => (
                        <Item key={name}>
                            <ItemTitle>
                                <ItemIcon>
                                    <Icon />
                                </ItemIcon>
                                {name}
                            </ItemTitle>
                            <ItemDescription>{body}</ItemDescription>
                        </Item>
                    ))}
                </div>

                <p className={`${glass.card} max-w-3xl rounded-xl px-5 py-4 text-center text-sm leading-relaxed text-muted-foreground`}>
                    <span className="font-semibold text-foreground">
                        Fitur tambahan, diaktifkan tim kami sesuai kebutuhan:
                    </span>{' '}
                    meeting online yang dijadwalkan langsung dari chat, ringkasan pagi lewat WhatsApp, dan proposal
                    yang dikirim lewat email.
                </p>
            </div>
        </Section>
    )
}
