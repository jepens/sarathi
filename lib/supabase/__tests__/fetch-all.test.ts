import { describe, expect, it, vi } from 'vitest';
import { fetchAllRows } from '../fetch-all';

// A table of `total` numbered rows behind an API that never returns more
// than `cap` rows per request, as PostgREST does.
function table(total: number, cap: number) {
    const all = Array.from({ length: total }, (_, i) => ({ id: i }));
    return vi.fn(async (from: number, to: number) => ({
        data: all.slice(from, Math.min(to + 1, from + cap)),
        error: null,
    }));
}

describe('fetchAllRows', () => {
    it('reads a short list in one request', async () => {
        const readPage = table(358, 1000);
        const { data, error } = await fetchAllRows(readPage);
        expect(error).toBeNull();
        expect(data).toHaveLength(358);
        expect(readPage).toHaveBeenCalledTimes(1);
        expect(readPage).toHaveBeenCalledWith(0, 999);
    });

    it('reads past the row cap, in order and without gaps', async () => {
        const readPage = table(2350, 1000);
        const { data } = await fetchAllRows(readPage);
        expect(data?.map((r) => r.id)).toEqual(Array.from({ length: 2350 }, (_, i) => i));
        expect(readPage.mock.calls).toEqual([
            [0, 999],
            [1000, 1999],
            [2000, 2999],
        ]);
    });

    it('asks once more when the last page is exactly full', async () => {
        const readPage = table(2000, 1000);
        const { data } = await fetchAllRows(readPage);
        expect(data).toHaveLength(2000);
        expect(readPage).toHaveBeenCalledTimes(3);
    });

    it('returns an empty list for an empty table', async () => {
        const { data, error } = await fetchAllRows(table(0, 1000));
        expect(error).toBeNull();
        expect(data).toEqual([]);
    });

    it('returns the error and no rows when a later page fails', async () => {
        const failure = { message: 'timeout' };
        const readPage = vi.fn(async (from: number) =>
            from === 0
                ? { data: Array.from({ length: 1000 }, (_, i) => ({ id: i })), error: null }
                : { data: null, error: failure },
        );
        const { data, error } = await fetchAllRows(readPage);
        expect(data).toBeNull();
        expect(error).toBe(failure);
    });

    it('stops instead of looping forever when the range is ignored', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        // Always the same full page, whatever range is asked for.
        const readPage = vi.fn(async () => ({ data: [{ id: 0 }, { id: 1 }], error: null }));
        const { data } = await fetchAllRows(readPage, 2);
        expect(readPage).toHaveBeenCalledTimes(100);
        expect(data).toHaveLength(200);
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });
});
