// The clock of the reply prompt (lib/ai/rag.ts).
//
// Left to itself the model does not reliably turn "besok" or "lusa" into a
// date. It also has an idea of today's date of its own (the provider supplies
// one), which is not always the WIB date; in the model eval of 2026-12-10,
// where the two differed by a day, it used its own date in most runs although
// the prompt stated the time. So the prompt lists the coming days ready-made
// and says that this list is the only reference.
//
// The days are grouped by calendar week (Monday to Sunday) and each weekday
// name starts its line: with a flat list of 14 days, where the first Friday
// read "lusa: Jumat, …", the model took "Jumat ini" for the Friday a week later.

const WIB_OFFSET_MS = 7 * 60 * 60_000; // WIB is UTC+7 all year.
const DAY_MS = 24 * 60 * 60_000;
const RELATIVE_NAMES = ['hari ini', 'besok', 'lusa'];

// Only the names come from Intl; the layout is put together here, because the
// date styles of id-ID differ between ICU versions ("9 Desember" / "09 Desember").
const NAMES = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', weekday: 'long', month: 'long' });

/** "Rabu, 9 Desember 2026" for an instant whose UTC fields hold a WIB calendar date. */
function dayLabel(day: Date): string {
    const parts = NAMES.formatToParts(day);
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${part('weekday')}, ${day.getUTCDate()} ${part('month')} ${day.getUTCFullYear()}`;
}

const two = (n: number) => String(n).padStart(2, '0');

/**
 * The current WIB time plus the days from today to the Sunday of next week,
 * each as "weekday, date = YYYY-MM-DD", for the system prompt.
 */
export function buildDateContext(now: Date = new Date()): string {
    // Shifted by the offset, the UTC fields of `wib` are the WIB wall clock.
    const wib = new Date(now.getTime() + WIB_OFFSET_MS);
    const today = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate());
    const weekday = new Date(today).getUTCDay(); // 0 = Sunday
    const daysThisWeek = weekday === 0 ? 1 : 8 - weekday; // today up to and including Sunday

    const line = (offset: number) => {
        const day = new Date(today + offset * DAY_MS);
        const relative = RELATIVE_NAMES[offset] ? ` (${RELATIVE_NAMES[offset]})` : '';
        return `- ${dayLabel(day)} = ${day.toISOString().slice(0, 10)}${relative}`;
    };
    const offsets = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

    const clock = `${two(wib.getUTCHours())}.${two(wib.getUTCMinutes())}`;
    return [
        `Waktu saat ini: **${dayLabel(wib)} pukul ${clock} WIB**. Ini satu-satunya acuan waktu: abaikan anggapan lain tentang tanggal hari ini.`,
        'Untuk tanggal relatif ("besok", "lusa", "Jumat ini", "Senin depan", "minggu depan"), ambil tanggalnya dari daftar ini dan jangan menghitung sendiri. Nama hari dengan "ini" atau tanpa keterangan berarti hari itu yang paling dekat di daftar.',
        'Pekan ini:',
        ...offsets(0, daysThisWeek).map(line),
        'Pekan depan:',
        ...offsets(daysThisWeek, 7).map(line),
    ].join('\n');
}
