import {
    BellRing,
    BookOpenText,
    CalendarCheck,
    ChartColumn,
    FileText,
    Headset,
    Inbox,
    Kanban,
    ListTodo,
    Sunrise,
    Video,
} from 'lucide-react'
import { Item, ItemDescription, ItemIcon, ItemTitle } from './launch-ui/item'
import { Section, SectionHeader, container, eyebrow, sectionBody } from './launch-ui/section'

// Only capabilities that exist in the product today. Not listed on purpose:
// broadcasts, team roles, shipping integrations, clash warnings (none of them
// is built). Grouped by where the owner meets them.
const groups = [
    {
        label: 'Di WhatsApp',
        items: [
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
        ],
    },
    {
        label: 'Di dashboard',
        items: [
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
        ],
    },
] as const

// Switched on per business by the Qissah team (org_features), so they are
// listed apart from what every business gets.
const extras = [
    { icon: Video, name: 'Meeting online yang dijadwalkan langsung dari chat' },
    { icon: Sunrise, name: 'Ringkasan pagi lewat WhatsApp' },
    { icon: FileText, name: 'Proposal yang dikirim lewat email' },
] as const

// A group label with a hairline running to the right edge.
const groupLabel = `${eyebrow} flex items-center gap-4 after:h-px after:flex-1 after:bg-border/10`

// Adapted from Launch UI's "items" section (MIT, see launch-ui/LICENSE.md).
export function Features() {
    return (
        <Section id="fitur" className="scroll-mt-16">
            <div className={container}>
                <SectionHeader title="Dari chat pertama sampai pesanan jadi">
                    Ini yang sudah ada dan dipakai hari ini, bukan daftar rencana.
                </SectionHeader>

                <div className={`${sectionBody} flex flex-col gap-12 lg:gap-14`}>
                    {groups.map((group) => (
                        <div key={group.label}>
                            <h3 className={groupLabel}>{group.label}</h3>
                            <div className="mt-7 grid gap-x-8 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
                                {group.items.map(({ icon: Icon, name, body }) => (
                                    <Item key={name}>
                                        <ItemIcon>
                                            <Icon />
                                        </ItemIcon>
                                        <ItemTitle>{name}</ItemTitle>
                                        <ItemDescription>{body}</ItemDescription>
                                    </Item>
                                ))}
                            </div>
                        </div>
                    ))}

                    <div>
                        <h3 className={groupLabel}>Tambahan, diaktifkan tim kami sesuai kebutuhan</h3>
                        <ul className="mt-7 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                            {extras.map(({ icon: Icon, name }) => (
                                <li key={name} className="flex items-start gap-3 text-[0.9375rem] leading-snug font-medium">
                                    <Icon aria-hidden="true" className="mt-px size-5 shrink-0 stroke-[1.5] text-q-kunyit" />
                                    {name}
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            </div>
        </Section>
    )
}
