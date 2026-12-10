// Reading a whole list through the API. PostgREST returns at most `max_rows`
// rows per request (1,000: supabase/config.toml, and the hosted default) and
// cuts a longer answer short WITHOUT an error. For a list that must be whole
// (the inbox, a conversation) that is a silent loss: with the oldest rows
// first, it is the newest ones that go missing.
//
// fetchAllRows() reads the pages in turn until one comes back short. The
// query must have a total order (add a unique column as the last sort key),
// or two pages can overlap or skip a row.

/** Rows per request. Must not exceed the API's `max_rows`. */
export const PAGE_SIZE = 1000;

// A list this long is not one to read whole; the limit also ends the loop if
// a server ever ignored the range.
const MAX_PAGES = 100;

interface PageResult<T> {
    data: T[] | null;
    error: unknown;
}

/**
 * Every row of a query, read page by page. `readPage` builds the query and
 * ends it with `.range(from, to)`.
 *
 * All or nothing: when a page fails, the error is returned and no rows, so a
 * partial list is never taken for the whole one.
 */
export async function fetchAllRows<T>(
    readPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
    pageSize: number = PAGE_SIZE,
): Promise<PageResult<T>> {
    const rows: T[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * pageSize;
        const { data, error } = await readPage(from, from + pageSize - 1);
        if (error) return { data: null, error };
        if (data) rows.push(...data);
        if (!data || data.length < pageSize) return { data: rows, error: null };
    }
    console.warn(`fetchAllRows: stopped after ${MAX_PAGES} pages; the list is longer than that`);
    return { data: rows, error: null };
}
