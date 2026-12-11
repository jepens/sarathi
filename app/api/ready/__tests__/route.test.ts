import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// GET /api/ready and /api/health (audit 2026-12-11, KUA-102). The readiness
// rules themselves are covered in lib/ops/__tests__/heartbeat.test.ts; here:
// the database read, the status code, and that nothing but booleans comes out.

const h = vi.hoisted(() => ({
    result: { data: [] as Array<{ created_at: string }>, error: null as null | { code: string } },
    throws: false,
    createClient: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient: h.createClient }));
vi.mock('@/lib/utils/logger', () => ({ whatsappLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET as ready } from '../route';
import { GET as health } from '../../health/route';
import { markQueueTickOk, resetQueueTick } from '@/lib/ops/heartbeat';

function fakeClient() {
    const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: async () => {
            if (h.throws) throw new Error('fetch failed');
            return h.result;
        },
    };
    return { from: (table: string) => { expect(table).toBe('message_queue'); return query; } };
}

describe('GET /api/ready', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        h.result = { data: [], error: null };
        h.throws = false;
        h.createClient.mockImplementation(fakeClient);
        resetQueueTick();
        markQueueTickOk();
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://placeholder.supabase.co');
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-placeholder');
    });
    afterEach(() => vi.unstubAllEnvs());

    it('200 with only booleans when the database answers and the cron is ticking', async () => {
        const res = await ready();
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(await res.json()).toEqual({ ok: true, checks: { db: true, queue: true, cron: true } });
    });

    it('503 when a pending job has waited too long', async () => {
        h.result = { data: [{ created_at: new Date(Date.now() - 60 * 60_000).toISOString() }], error: null };
        const res = await ready();
        expect(res.status).toBe(503);
        expect((await res.json()).checks).toEqual({ db: true, queue: false, cron: true });
    });

    it('503 when the database refuses or cannot be reached', async () => {
        h.result = { data: [], error: { code: 'PGRST000' } };
        expect((await ready()).status).toBe(503);
        h.throws = true;
        expect((await ready()).status).toBe(503);
    });

    it('503 without the service role key, and no client is made', async () => {
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
        expect((await ready()).status).toBe(503);
        expect(h.createClient).not.toHaveBeenCalled();
    });
});

describe('GET /api/health', () => {
    it('200 without touching the database', async () => {
        const res = health();
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true });
        expect(h.createClient).not.toHaveBeenCalled();
    });
});
