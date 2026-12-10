// Times in the inbox, written the way WhatsApp writes them and always in
// Indonesian, whatever language the browser is set to. Days are counted on the
// device's own calendar, so "Kemarin" follows the clock of whoever is reading.

const LOCALE = 'id-ID';
const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(d: Date): number {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// Whole calendar days from `date` back from `now`: 0 today, 1 yesterday.
// Rounded, because a day is 23 or 25 hours long where clocks change.
function daysAgo(date: Date, now: Date): number {
    return Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
}

/** Clock time of one message: "10.34". */
export function formatClock(date: Date): string {
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
}

/**
 * Time of the last message in a chat list row: today "10.34", yesterday
 * "Kemarin", the six days before that the day's name ("Senin"), older
 * "30/11/26".
 */
export function formatChatListTime(date: Date, now: Date = new Date()): string {
    if (Number.isNaN(date.getTime())) return '';
    const days = daysAgo(date, now);
    if (days <= 0) return formatClock(date);
    if (days === 1) return 'Kemarin';
    if (days < 7) return date.toLocaleDateString(LOCALE, { weekday: 'long' });
    return date.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: '2-digit' });
}

/**
 * The date chip between messages: "Hari ini", "Kemarin", the day's name for
 * the six days before that, older "30 November 2026".
 */
export function formatDayLabel(date: Date, now: Date = new Date()): string {
    if (Number.isNaN(date.getTime())) return '';
    const days = daysAgo(date, now);
    if (days === 0) return 'Hari ini';
    if (days === 1) return 'Kemarin';
    if (days > 1 && days < 7) return date.toLocaleDateString(LOCALE, { weekday: 'long' });
    return date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
}
