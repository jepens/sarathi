// Deleting several chats from the inbox in one go. There is no bulk endpoint:
// each chat goes through DELETE /api/leads/[phone], the same permanent delete
// as "Hapus kontak" (the contact, its chat, media, proposals and AI memory),
// which refuses a contact that has bookings. One at a time, in order, so each
// outcome is known and a failure in the middle leaves the rest untouched.

export type DeleteOutcome =
    | 'deleted'
    // Already gone (deleted from another tab): the row just has to leave the list.
    | 'gone'
    // Refused: the contact has bookings, and those records are kept.
    | 'has_bookings'
    | 'failed';

export interface DeleteResult {
    phone: string;
    outcome: DeleteOutcome;
}

/** The most chats one confirmation deletes: each is permanent. */
export const MAX_DELETE_AT_ONCE = 50;

type DeleteRequest = (phone: string) => Promise<{ status: number; ok: boolean }>;

const callApi: DeleteRequest = (phone) => fetch(`/api/leads/${encodeURIComponent(phone)}`, { method: 'DELETE' });

/**
 * Deletes the chats one after another and reports what happened to each.
 * `onProgress(done)` is called before each request with how many are behind.
 * When the server says the session or the access is gone (401, 403), the rest
 * are not attempted: they would be refused the same way.
 */
export async function deleteChats(
    phones: readonly string[],
    onProgress: (done: number) => void = () => {},
    request: DeleteRequest = callApi,
): Promise<DeleteResult[]> {
    const results: DeleteResult[] = [];
    let stopped = false;
    for (const [index, phone] of phones.entries()) {
        if (stopped) {
            results.push({ phone, outcome: 'failed' });
            continue;
        }
        onProgress(index);
        let outcome: DeleteOutcome = 'failed';
        try {
            const res = await request(phone);
            if (res.ok) outcome = 'deleted';
            else if (res.status === 404) outcome = 'gone';
            else if (res.status === 409) outcome = 'has_bookings';
            else if (res.status === 401 || res.status === 403) stopped = true;
        } catch {
            // The network failed for this one; the next may still go through.
        }
        results.push({ phone, outcome });
    }
    return results;
}

/** Which chats left the inbox (deleted now, or found already gone). */
export function removedPhones(results: readonly DeleteResult[]): string[] {
    return results.filter((r) => r.outcome === 'deleted' || r.outcome === 'gone').map((r) => r.phone);
}

/**
 * What to tell the user afterwards: one line for what was deleted, one for
 * each kind of thing that was not. `nameOf` turns a number into the name shown
 * in the list.
 */
export function deleteSummary(
    results: readonly DeleteResult[],
    nameOf: (phone: string) => string,
): { done: string | null; problems: string[] } {
    const removed = removedPhones(results).length;
    const kept = results.filter((r) => r.outcome === 'has_bookings').map((r) => nameOf(r.phone));
    const failed = results.filter((r) => r.outcome === 'failed').length;

    const done = removed === 0 ? null : removed === 1 ? 'Chat dihapus permanen' : `${removed} chat dihapus permanen`;
    const problems: string[] = [];
    if (kept.length > 0) {
        const names = kept.length > 3 ? `${kept.slice(0, 3).join(', ')}, dan ${kept.length - 3} lainnya` : kept.join(', ');
        problems.push(
            `Tidak dihapus karena punya booking: ${names}. Hapus atau selesaikan booking-nya dulu di menu Bookings.`,
        );
    }
    if (failed > 0) {
        problems.push(failed === 1 ? '1 chat gagal dihapus. Coba lagi.' : `${failed} chat gagal dihapus. Coba lagi.`);
    }
    return { done, problems };
}
