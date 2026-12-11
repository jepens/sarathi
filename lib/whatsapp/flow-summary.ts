// Readable summaries of messages that are stored for the operators without
// being handled, used for messages to another number of the WABA
// (lib/whatsapp/other-number.ts), and for a Flow other than Brief Acara on
// the main number (isBriefAcaraSubmission): a WhatsApp Flow submission (interactive
// nfm_reply) whose form this app does not know, as "field: value" lines,
// without the Brief Acara handling of flow-response.ts; a contact card, as
// "name: phones" lines, without taking verified_phone from it; and any other
// message type (a template's quick-reply button, a list or button choice, a
// location, a reaction, a type Qissah does not show) as one line.

const MAX_LINES = 12;
const MAX_VALUE = 200;

// Cut by code points, never inside a surrogate pair: a half emoji is not
// valid UTF-8 and the database would refuse the whole row.
function cut(text: string): string {
    const chars = Array.from(text);
    return chars.length > MAX_VALUE ? `${chars.slice(0, MAX_VALUE).join('')}…` : text;
}

function valueText(value: unknown): string {
    if (Array.isArray(value)) return value.map(valueText).join(', ');
    if (value !== null && typeof value === 'object') return JSON.stringify(value);
    return String(value);
}

function record(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
    return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

// The two event fields every version of the Brief Acara Flow requires
// (docs/flow-brief-acara.json, handled in flow-response.ts). Its other fields
// (nama_pic, nama_perusahaan, lokasi, catatan, budget, the dates) are left out
// on purpose: a B2B lead form of another provider can have them too.
const BRIEF_ACARA_MARKERS = ['jenis_acara', 'jumlah_peserta'] as const;

/**
 * Whether a Flow submission is a Brief Acara. Only those get the Brief
 * handling (lead, stage new → qualifying, "Brief acara ... sudah kami terima").
 * Any other Flow on the main number, e.g. a form the previous provider (Cekat)
 * sent before the number moved, is stored as its own answers instead (audit
 * 2026-12-11, KUA-108). Answers that are not a JSON object stay on the Brief
 * path, which stores a placeholder and alerts the team, as before.
 */
export function isBriefAcaraSubmission(responseJson: unknown): boolean {
    if (typeof responseJson !== 'string') return true;
    let data: unknown;
    try {
        data = JSON.parse(responseJson);
    } catch {
        return true;
    }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return true;
    const answers = data as Record<string, unknown>;
    return BRIEF_ACARA_MARKERS.some((key) => {
        const v = answers[key];
        return (typeof v === 'string' && v.trim().length > 0) || (typeof v === 'number' && Number.isFinite(v));
    });
}

export function flowSubmissionSummary(responseJson: unknown): string {
    let data: unknown = responseJson;
    if (typeof responseJson === 'string') {
        try {
            data = JSON.parse(responseJson);
        } catch {
            data = null;
        }
    }
    const lines: string[] = [];
    if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
        for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
            // flow_token is Meta's correlation id, not an answer.
            if (key === 'flow_token' || value === null || value === undefined || value === '') continue;
            lines.push(`${key}: ${cut(valueText(value))}`);
            if (lines.length >= MAX_LINES) break;
        }
    }
    return lines.length > 0
        ? `📋 Form WhatsApp dikirim\n${lines.join('\n')}`
        : '📋 Form WhatsApp dikirim (isian tidak terbaca)';
}

/** A contact card (messages[].contacts of a 'contacts' message). */
export function contactCardSummary(contacts: unknown): string {
    const lines: string[] = [];
    if (Array.isArray(contacts)) {
        for (const entry of contacts) {
            if (entry === null || typeof entry !== 'object') continue;
            const card = entry as Record<string, unknown>;
            const formatted = text(record(card.name).formatted_name);
            const phones = (Array.isArray(card.phones) ? card.phones : [])
                .map(record)
                .map((p) => text(p.phone) || text(p.wa_id))
                .filter(Boolean);
            lines.push(cut(`${formatted || 'tanpa nama'}: ${phones.length > 0 ? phones.join(', ') : 'tanpa nomor'}`));
            if (lines.length >= MAX_LINES) break;
        }
    }
    return lines.length > 0
        ? `👤 Kartu kontak dibagikan\n${lines.join('\n')}`
        : '👤 Kartu kontak dibagikan (isi tidak terbaca)';
}

// Types where the customer wrote nothing: a number change ('system'), opening
// the chat ('request_welcome'), a reaction to a message. Not stored for
// another number (they would show as an unanswered message with a push), only
// acknowledged, as on the main number.
const NOT_STORED_TYPES = new Set(['system', 'request_welcome', 'reaction']);

/** Whether a message of this type sent to another number is kept in the inbox. */
export function isStoredOtherMessageType(type: unknown): boolean {
    return !NOT_STORED_TYPES.has(text(type));
}

function oneLine(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
}

/** Any other message type (one webhook messages[] entry) as one line. */
export function otherMessageSummary(message: unknown): string {
    const m = record(message);
    const type = text(m.type) || 'tidak dikenal';
    switch (type) {
        case 'button': {
            // A template's quick-reply button.
            const button = record(m.button);
            return `🔘 Tombol: ${cut(oneLine(text(button.text) || text(button.payload) || '-'))}`;
        }
        case 'interactive': {
            const interactive = record(m.interactive);
            const reply = interactive.button_reply ?? interactive.list_reply;
            if (reply === undefined || reply === null) {
                return `Pesan interaktif "${cut(oneLine(text(interactive.type) || 'tidak dikenal'))}" (isinya tidak ditampilkan di Qissah)`;
            }
            return `🔘 Pilihan: ${cut(oneLine(text(record(reply).title) || text(record(reply).id) || '-'))}`;
        }
        case 'location': {
            const location = record(m.location);
            const place = [text(location.name), text(location.address)].filter(Boolean).join(', ');
            const coordinates = [text(location.latitude), text(location.longitude)].filter(Boolean).join(', ');
            return `📍 Lokasi: ${cut(oneLine(place || coordinates || '-'))}`;
        }
        case 'reaction':
            return `Reaksi: ${cut(oneLine(text(record(m.reaction).emoji) || '(dihapus)'))}`;
        default:
            return `Pesan jenis "${cut(oneLine(type))}" (isinya tidak ditampilkan di Qissah)`;
    }
}

/**
 * The chat-list preview and push body of such a message: the summary, except
 * for a location, whose address or coordinates stay in the message only (a
 * push shows on the lock screen of every admin device).
 */
export function otherMessagePreview(message: unknown): string {
    return text(record(message).type) === 'location' ? '📍 Lokasi' : otherMessageSummary(message);
}
