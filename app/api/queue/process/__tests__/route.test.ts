import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// GET /api/queue/process (audit 2026-12-11, KUA-102): a queue that cannot be
// claimed answers 503 and is not counted as a healthy tick, while the digest,
// follow-ups and alerts still run; without the service role key the endpoint
// refuses instead of running every call as anon.

const h = vi.hoisted(() => ({
    processQueue: vi.fn(),
    digest: vi.fn(async () => undefined),
    followups: vi.fn(async () => undefined),
    alerts: vi.fn(async () => ({ sent: false, kinds: [] })),
    daily: vi.fn(async () => ({ sent: false })),
    createClient: vi.fn(() => ({ rpc: vi.fn(async () => ({ data: 0, error: null })) })),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient: h.createClient }));
vi.mock('@/lib/whatsapp/queue-db', async () => {
    const { QueueClaimError } = await vi.importActual<typeof import('@/lib/whatsapp/queue-db')>('@/lib/whatsapp/queue-db');
    return { processQueue: h.processQueue, QueueClaimError };
});
vi.mock('@/lib/followup/digest', () => ({ maybeSendFollowupDigest: h.digest }));
vi.mock('@/lib/followup/ai-followup', () => ({ maybeSendAiFollowups: h.followups }));
vi.mock('@/lib/ops/alerts', () => ({ maybeSendOpsAlerts: h.alerts, maybeSendOpsDailySummary: h.daily }));
vi.mock('@/lib/utils/logger', () => ({ whatsappLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET } from '../route';
import { QueueClaimError } from '@/lib/whatsapp/queue-db';
import { lastQueueTickOkAt, resetQueueTick } from '@/lib/ops/heartbeat';

const SECRET = 'test-cron-secret';
const call = () => GET(new Request('http://localhost/api/queue/process', { headers: { authorization: `Bearer ${SECRET}` } }));

describe('GET /api/queue/process', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetQueueTick();
        vi.stubEnv('CRON_SECRET', SECRET);
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://placeholder.supabase.co');
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-placeholder');
        h.processQueue.mockResolvedValue(undefined);
    });
    afterEach(() => vi.unstubAllEnvs());

    it('a healthy tick answers 200 and is remembered for /api/ready', async () => {
        const res = await call();
        expect(res.status).toBe(200);
        expect(lastQueueTickOkAt()).not.toBeNull();
        expect(h.digest).toHaveBeenCalledTimes(1);
    });

    it('a failed claim answers 503, is not a healthy tick, and the digest, follow-ups and alerts still run', async () => {
        h.processQueue.mockRejectedValue(new QueueClaimError({ code: '57P01' }));
        const res = await call();
        expect(res.status).toBe(503);
        expect(lastQueueTickOkAt()).toBeNull();
        expect(h.digest).toHaveBeenCalledTimes(1);
        expect(h.followups).toHaveBeenCalledTimes(1);
        expect(h.alerts).toHaveBeenCalledTimes(1);
    });

    it('without the service role key it refuses (503) instead of falling back to the anon key', async () => {
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
        const res = await call();
        expect(res.status).toBe(503);
        expect(h.createClient).not.toHaveBeenCalled();
        expect(h.processQueue).not.toHaveBeenCalled();
    });

    it('a wrong bearer is still refused before anything runs', async () => {
        const res = await GET(new Request('http://localhost/api/queue/process', { headers: { authorization: 'Bearer wrong' } }));
        expect(res.status).toBe(401);
        expect(h.processQueue).not.toHaveBeenCalled();
    });
});
