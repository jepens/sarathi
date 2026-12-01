import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

// getBusinessName (D42): the org's own Profil Bisnis name for the dashboard
// nav. No generic fallback: empty or unreadable is null, so the nav shows
// nothing instead of "Event Organizer kami".

import { getBusinessName } from '@/lib/settings/business-profile';

const ORG = 'org-1';

type Answer = { data: unknown; error: unknown };

function fakeClient(answer: Answer) {
    const calls: Array<{ table: string; columns?: string; filters: Array<[string, unknown]> }> = [];
    const client = {
        from(table: string) {
            const call: (typeof calls)[number] = { table, filters: [] };
            calls.push(call);
            const q: Record<string, unknown> = {};
            q.select = (columns: string) => {
                call.columns = columns;
                return q;
            };
            q.eq = (col: string, val: unknown) => {
                call.filters.push([col, val]);
                return q;
            };
            q.maybeSingle = async () => answer;
            return q;
        },
    };
    return { client: client as unknown as SupabaseClient, calls };
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('getBusinessName', () => {
    it("returns the org's own name, trimmed, read from its business_profiles row", async () => {
        const { client, calls } = fakeClient({ data: { business_name: '  Toko Contoh  ' }, error: null });
        expect(await getBusinessName(client, ORG)).toBe('Toko Contoh');
        expect(calls).toEqual([{ table: 'business_profiles', columns: 'business_name', filters: [['org_id', ORG]] }]);
    });

    it('returns null for an empty or whitespace name, or no row (never the generic default)', async () => {
        expect(await getBusinessName(fakeClient({ data: { business_name: '' }, error: null }).client, ORG)).toBeNull();
        expect(await getBusinessName(fakeClient({ data: { business_name: '   ' }, error: null }).client, ORG)).toBeNull();
        expect(await getBusinessName(fakeClient({ data: { business_name: null }, error: null }).client, ORG)).toBeNull();
        expect(await getBusinessName(fakeClient({ data: null, error: null }).client, ORG)).toBeNull();
    });

    it('returns null and logs when the read fails', async () => {
        const { client } = fakeClient({ data: null, error: { code: '57014', message: 'canceling statement' } });
        expect(await getBusinessName(client, ORG)).toBeNull();
        expect(console.error).toHaveBeenCalledTimes(1);
    });
});
