import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase, type FakeSupabase } from '@/lib/whatsapp/__tests__/fakeSupabase';

// GET /api/system-message for a member whose org has no saved persona
// (PGRST116) answers the fallback persona built from the business profile. It
// offers online meetings only while the org's meetings feature is on (D40), the
// same rule as the AI's own fallback. Fake ids only.

const ORG = 'bbbbbbbb-0000-4000-8000-00000000000b';

const h = vi.hoisted(() => ({
    fake: null as unknown as { client: unknown },
    getOrgFeature: vi.fn(),
}));

vi.mock('@/lib/settings/org-context', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/org-context')>();
    return {
        accessDeniedResponse: actual.accessDeniedResponse,
        requireOrgContext: async () => ({ ok: true, supabase: h.fake.client, userId: 'user-1', orgId: ORG, role: 'owner' }),
    };
});
vi.mock('@/lib/settings/org-features', () => ({ getOrgFeature: h.getOrgFeature }));

import { GET } from '@/app/api/system-message/route';

let fake: FakeSupabase;

beforeEach(() => {
    vi.clearAllMocks();
    fake = makeFakeSupabase({
        resolve: (call) =>
            call.table === 'system_message'
                ? { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } }
                : { data: null, error: null },
    });
    h.fake = fake;
});

async function fallbackPersona(meetings: boolean): Promise<string> {
    h.getOrgFeature.mockResolvedValue({ enabled: meetings, config: meetings ? {} : null });
    const res = await GET(new Request('http://localhost/api/system-message'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ id: 'default', is_active: true });
    expect(h.getOrgFeature).toHaveBeenCalledWith(ORG, 'meetings');
    return body.content;
}

describe('GET /api/system-message without a saved persona', () => {
    it('offers online meetings while the meetings feature is on', async () => {
        const content = await fallbackPersona(true);
        expect(content).toContain('online meeting');
        expect(content).toContain('SCHEDULING');
    });

    it('offers no meeting while the meetings feature is off', async () => {
        const content = await fallbackPersona(false);
        expect(content).not.toContain('online meeting');
        expect(content).not.toContain('SCHEDULING');
    });
});
