import { describe, expect, it, vi } from 'vitest';
import { deleteChats, deleteSummary, removedPhones, type DeleteResult } from '../inbox-delete';

// A server that answers each number with a fixed status (or fails to answer).
function server(statuses: Record<string, number | 'offline'>) {
    return vi.fn(async (phone: string) => {
        const status = statuses[phone] ?? 200;
        if (status === 'offline') throw new TypeError('Failed to fetch');
        return { status, ok: status >= 200 && status < 300 };
    });
}

describe('deleteChats', () => {
    it('deletes one at a time, in the order given', async () => {
        const request = server({});
        const progress: number[] = [];
        const results = await deleteChats(['a', 'b', 'c'], (done) => progress.push(done), request);
        expect(request.mock.calls.map(([phone]) => phone)).toEqual(['a', 'b', 'c']);
        expect(progress).toEqual([0, 1, 2]);
        expect(results.map((r) => r.outcome)).toEqual(['deleted', 'deleted', 'deleted']);
    });

    it('tells apart deleted, already gone, kept for its bookings, and failed', async () => {
        const results = await deleteChats(
            ['ok', 'gone', 'booked', 'broken', 'offline'],
            undefined,
            server({ gone: 404, booked: 409, broken: 500, offline: 'offline' }),
        );
        expect(results).toEqual([
            { phone: 'ok', outcome: 'deleted' },
            { phone: 'gone', outcome: 'gone' },
            { phone: 'booked', outcome: 'has_bookings' },
            { phone: 'broken', outcome: 'failed' },
            { phone: 'offline', outcome: 'failed' },
        ]);
    });

    it('goes on after a failure', async () => {
        const request = server({ b: 500 });
        const results = await deleteChats(['a', 'b', 'c'], undefined, request);
        expect(request).toHaveBeenCalledTimes(3);
        expect(results.map((r) => r.outcome)).toEqual(['deleted', 'failed', 'deleted']);
    });

    it('stops asking once the session or the access is gone', async () => {
        for (const status of [401, 403]) {
            const request = server({ b: status });
            const results = await deleteChats(['a', 'b', 'c', 'd'], undefined, request);
            expect(request).toHaveBeenCalledTimes(2);
            expect(results.map((r) => r.outcome)).toEqual(['deleted', 'failed', 'failed', 'failed']);
        }
    });

    it('calls the delete endpoint of that number by default', async () => {
        const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        try {
            const results = await deleteChats(['62812 000/1']);
            expect(fetchMock).toHaveBeenCalledWith('/api/leads/62812%20000%2F1', { method: 'DELETE' });
            expect(results).toEqual([{ phone: '62812 000/1', outcome: 'deleted' }]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('removedPhones', () => {
    it('lists what left the inbox: deleted now or already gone', () => {
        const results: DeleteResult[] = [
            { phone: 'a', outcome: 'deleted' },
            { phone: 'b', outcome: 'has_bookings' },
            { phone: 'c', outcome: 'gone' },
            { phone: 'd', outcome: 'failed' },
        ];
        expect(removedPhones(results)).toEqual(['a', 'c']);
    });
});

describe('deleteSummary', () => {
    const nameOf = (phone: string) => `Kontak ${phone}`;

    it('says one chat was deleted', () => {
        expect(deleteSummary([{ phone: 'a', outcome: 'deleted' }], nameOf)).toEqual({
            done: 'Chat dihapus permanen',
            problems: [],
        });
    });

    it('counts several, the already gone ones included', () => {
        const results: DeleteResult[] = [
            { phone: 'a', outcome: 'deleted' },
            { phone: 'b', outcome: 'gone' },
            { phone: 'c', outcome: 'deleted' },
        ];
        expect(deleteSummary(results, nameOf).done).toBe('3 chat dihapus permanen');
    });

    it('names the chats kept for their bookings and says what to do', () => {
        const { done, problems } = deleteSummary(
            [
                { phone: 'a', outcome: 'deleted' },
                { phone: 'b', outcome: 'has_bookings' },
            ],
            nameOf,
        );
        expect(done).toBe('Chat dihapus permanen');
        expect(problems).toEqual([
            'Tidak dihapus karena punya booking: Kontak b. Hapus atau selesaikan booking-nya dulu di menu Bookings.',
        ]);
    });

    it('shortens a long list of kept chats', () => {
        const results: DeleteResult[] = ['a', 'b', 'c', 'd', 'e'].map((phone) => ({ phone, outcome: 'has_bookings' }));
        expect(deleteSummary(results, nameOf).problems[0]).toContain('Kontak a, Kontak b, Kontak c, dan 2 lainnya.');
    });

    it('reports failures, and no success line when nothing was deleted', () => {
        const results: DeleteResult[] = [
            { phone: 'a', outcome: 'failed' },
            { phone: 'b', outcome: 'failed' },
        ];
        expect(deleteSummary(results, nameOf)).toEqual({
            done: null,
            problems: ['2 chat gagal dihapus. Coba lagi.'],
        });
    });
});
