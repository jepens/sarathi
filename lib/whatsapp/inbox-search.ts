// Pure helpers for the search field above the chat list: matching a number the
// way people type one, the pattern for the message search, and the one-line
// excerpt of a found message. No React, no I/O.

/** Shortest term the message search runs for: one letter is in nearly every message. */
export const MIN_MESSAGE_TERM = 2;

/**
 * Whether a stored number (digits with the country code, "62812…") matches
 * what was typed. People type a number as they dial or read it ("0812-3456",
 * "+62 812 3456"): spaces, dashes, brackets and the plus are dropped, and a
 * leading 0, which the stored form replaces with the country code, is not
 * required.
 */
export function phoneMatches(phone: string, term: string): boolean {
    if (phone.includes(term)) return true;
    if (!/^[\d\s()+.-]+$/.test(term)) return false; // not a number
    const digits = term.replace(/\D/g, '');
    if (!digits) return false;
    if (phone.includes(digits)) return true;
    return digits.length > 1 && digits.startsWith('0') && phone.includes(digits.slice(1));
}

/**
 * The ILIKE pattern for "contains this text", with LIKE's own wildcards
 * escaped. One limit that cannot be escaped: PostgREST reads `*` as `%`, so a
 * typed asterisk matches anything (more results, never fewer).
 */
export function likeContains(term: string): string {
    return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const SNIPPET_LEAD = 24;
const SNIPPET_LENGTH = 200;

/**
 * One line of a found message for the result list. It starts a little before
 * the match, so the match is in view however long the message is; the list
 * cuts off the end.
 */
export function snippetAround(content: string, term: string): string {
    const flat = content.replace(/\s+/g, ' ').trim();
    const at = flat.toLowerCase().indexOf(term.toLowerCase());
    if (at <= SNIPPET_LEAD) return flat.slice(0, SNIPPET_LENGTH);
    let start = at - SNIPPET_LEAD;
    // Start at a word where one begins before the match.
    const space = flat.indexOf(' ', start);
    if (space !== -1 && space < at) start = space + 1;
    return `…${flat.slice(start, start + SNIPPET_LENGTH)}`;
}
