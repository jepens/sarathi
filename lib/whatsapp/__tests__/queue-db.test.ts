import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeFakeSupabase, type FakeCall, type Resolver } from './fakeSupabase';

// ---- Module mocks (the external boundaries of the queue pipeline) ----------
vi.mock('@/lib/ai/rag', () => ({ generateRAGResponse: vi.fn() }));
vi.mock('@/lib/whatsapp/client', () => ({ sendWhatsAppMessage: vi.fn() }));
// The resolver is mocked; its error class is the real one (no dependencies).
vi.mock('@/lib/whatsapp/credentials', async () => {
    const { WhatsAppNotConfiguredError } = await import('@/lib/whatsapp/wa-creds');
    return { getOrgWhatsAppCreds: vi.fn(), WhatsAppNotConfiguredError };
});
vi.mock('@/lib/whatsapp/history', () => ({ logSystemMessage: vi.fn() }));
vi.mock('@/lib/utils/logger', () => ({
    whatsappLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    // recordOpsEvent redacts its detail (fake data only: passed through).
    redactPII: (s: string) => s,
}));
// queue-db imports createClient from here at module load; never used when a
// client is injected, but mock it so next/headers isn't pulled into the test.
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/quota/org-quota', () => ({ consumeOrgQuota: vi.fn() }));

import {
    processQueue,
    getDebounceSeconds,
    HANDOFF_MANUAL_MODE_NOTICE,
    WHATSAPP_NOT_CONFIGURED_NOTICE,
    aiQuotaReachedNotice,
    teamQuestionNotice,
    offTopicStreak,
    NOT_A_PROSPECT_NOTICE,
    BACK_TO_LEAD_NOTICE,
    QueueClaimError,
} from '@/lib/whatsapp/queue-db';
import { MAX_OFF_TOPIC_REPLIES } from '@/lib/ai/guardrails';
import { generateRAGResponse } from '@/lib/ai/rag';
import { sendWhatsAppMessage } from '@/lib/whatsapp/client';
import { getOrgWhatsAppCreds, WhatsAppNotConfiguredError } from '@/lib/whatsapp/credentials';
import { logSystemMessage } from '@/lib/whatsapp/history';
import { consumeOrgQuota } from '@/lib/quota/org-quota';
import { whatsappLogger } from '@/lib/utils/logger';
import { resetOpsEventThrottle } from '@/lib/ops/events';

const ragMock = vi.mocked(generateRAGResponse);
const sendMock = vi.mocked(sendWhatsAppMessage);
const credsMock = vi.mocked(getOrgWhatsAppCreds);
const logSystemMock = vi.mocked(logSystemMessage);
const quotaMock = vi.mocked(consumeOrgQuota);

const ORG = 'org-1';
const PHONE = '628111';
// The org's own number (fake), as getOrgWhatsAppCreds resolves it.
const CREDS = {
    orgId: ORG,
    integrationId: null,
    phoneNumberId: 'pn',
    wabaId: null,
    accessToken: 'tok',
    graphVersion: 'v25.0',
};

interface JobOpts { retries?: number; max_retries?: number; wamid?: string; counted?: boolean; }
function job(id: string, text: string, createdAt: string, o: JobOpts = {}) {
    return {
        id,
        org_id: ORG,
        phone_number: PHONE,
        message_text: text,
        status: 'processing' as const,
        retries: o.retries ?? 0,
        max_retries: o.max_retries ?? 3,
        created_at: createdAt,
        ...(o.wamid ? { wa_message_id: o.wamid } : {}),
        ...(o.counted ? { ai_quota_counted: true } : {}),
    };
}

type HistRow = { role: 'user' | 'assistant' | 'system'; content: string; wa_message_id?: string; metadata?: unknown };

interface Scenario {
    jobs: ReturnType<typeof job>[];
    aiEnabled?: boolean;
    history?: HistRow[];
    failMarkCompleted?: boolean;
    /** The completion update answers with an error (supabase-js does not throw). */
    markCompletedError?: boolean;
    failHistoryWrite?: boolean;
    /** The reply's history insert answers with an error. */
    historyWriteError?: boolean;
    /** The chat summary upsert after the reply answers with an error. */
    chatWriteError?: boolean;
    /** More columns of the chat row (contact_type, contact_type_locked, lead_stage). */
    chat?: Record<string, unknown>;
    /** The contact-type update of the off-topic rule matches the row (default: no row). */
    typeChanged?: boolean;
}

// Build a fake client whose resolver answers each table/op the pipeline touches.
function clientFor(s: Scenario) {
    const resolve: Resolver = (call: FakeCall) => {
        const { table, op, payload, single } = call;
        const p = (payload ?? {}) as Record<string, unknown>;

        if (table === 'whatsapp_chats' && op === 'select' && single === 'maybe') {
            return { data: { ai_enabled: s.aiEnabled ?? true, ...(s.chat ?? {}) } };
        }
        if (table === 'whatsapp_chats' && op === 'update' && 'contact_type' in p) {
            return { data: s.typeChanged ? [{ phone_number: PHONE }] : [], error: null };
        }
        if (table === 'whatsapp_messages' && op === 'select') {
            // The query requests order('created_at', { ascending: false }), so a
            // faithful fake returns rows newest-first. Test data is authored
            // chronologically (readable), so reverse it here.
            return { data: [...(s.history ?? [])].reverse() };
        }
        if (table === 'message_queue' && op === 'update' && p.status === 'completed') {
            if (s.failMarkCompleted) throw new Error('DB down: mark completed failed');
            if (s.markCompletedError) return { data: null, error: { message: 'statement timeout', code: '57014' } };
            return { data: [{ id: 'x' }] };
        }
        if (table === 'whatsapp_messages' && op === 'insert') {
            // assistant reply history write
            if (s.failHistoryWrite) throw new Error('DB down: history insert failed');
            if (s.historyWriteError) return { data: null, error: { message: 'statement timeout', code: '57014' } };
            return { data: null, error: null };
        }
        if (table === 'whatsapp_chats' && op === 'upsert' && s.chatWriteError) {
            return { data: null, error: { message: 'statement timeout', code: '57014' } };
        }
        // chat upsert, queue update (pending/failed), anything else
        return { data: null, error: null };
    };
    return makeFakeSupabase({ resolve, rpc: () => ({ data: s.jobs, error: null }) });
}

beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.WHATSAPP_DEBOUNCE_SECONDS;
    credsMock.mockResolvedValue(CREDS);
    ragMock.mockResolvedValue({ message: 'AI reply', sources: [] });
    sendMock.mockResolvedValue({ waMessageId: 'wamid.out', raw: {} });
    quotaMock.mockResolvedValue({ allowed: true, used: 1, refused: 0, limit: 300, firstRefusal: false });
});

// Helper: count message_queue update calls whose payload.status === target.
function queueUpdates(calls: FakeCall[], status: string) {
    return calls.filter(
        (c) => c.table === 'message_queue' && c.op === 'update' && (c.payload as Record<string, unknown>)?.status === status
    );
}

describe('getDebounceSeconds', () => {
    it('defaults to 60 when unset or non-numeric', () => {
        delete process.env.WHATSAPP_DEBOUNCE_SECONDS;
        expect(getDebounceSeconds()).toBe(60);
        process.env.WHATSAPP_DEBOUNCE_SECONDS = 'abc';
        expect(getDebounceSeconds()).toBe(60);
    });
    it('reads a valid value and clamps to [0, 300]', () => {
        process.env.WHATSAPP_DEBOUNCE_SECONDS = '20';
        expect(getDebounceSeconds()).toBe(20);
        process.env.WHATSAPP_DEBOUNCE_SECONDS = '-5';
        expect(getDebounceSeconds()).toBe(0);
        process.env.WHATSAPP_DEBOUNCE_SECONDS = '99999';
        expect(getDebounceSeconds()).toBe(300);
    });
});

describe('processQueue — V1 burst coalescing', () => {
    it('answers a 3-message burst with ONE reply over the combined text', async () => {
        const fake = clientFor({
            jobs: [
                job('j1', 'Rencananya buat team building', '2026-06-20T10:00:00.000Z'),
                job('j2', 'Sekitar 30 pax', '2026-06-20T10:00:03.000Z'),
                job('j3', 'di Dufan atau Bogor', '2026-06-20T10:00:06.000Z'),
            ],
        });
        await processQueue(fake.client);

        // ONE AI turn, ONE outbound message.
        expect(ragMock).toHaveBeenCalledTimes(1);
        expect(sendMock).toHaveBeenCalledTimes(1);
        // Combined, in chronological order.
        expect(ragMock.mock.calls[0][0]).toBe(
            'Rencananya buat team building\nSekitar 30 pax\ndi Dufan atau Bogor'
        );
        // All three jobs marked completed in one update.
        const completed = queueUpdates(fake.calls, 'completed');
        expect(completed).toHaveLength(1);
        expect(completed[0].filters).toContainEqual(['in', 'id', ['j1', 'j2', 'j3']]);
    });

    it("stores the reply as an assistant row marked metadata.source = 'ai'", async () => {
        const fake = clientFor({ jobs: [job('j1', 'halo', '2026-06-20T10:00:00.000Z')] });
        await processQueue(fake.client);
        const inserts = fake.calls.filter((c) => c.table === 'whatsapp_messages' && c.op === 'insert');
        expect(inserts.map((c) => c.payload)).toEqual([
            {
                org_id: ORG,
                phone_number: PHONE,
                role: 'assistant',
                content: 'AI reply',
                wa_message_id: 'wamid.out',
                status: 'sent',
                status_updated_at: expect.any(String),
                metadata: { source: 'ai' },
            },
        ]);
    });

    it('keeps two different conversations separate (one reply each)', async () => {
        const jobs = [
            { ...job('a1', 'hai', '2026-06-20T10:00:00.000Z'), phone_number: '628AAA' },
            { ...job('b1', 'halo', '2026-06-20T10:00:01.000Z'), phone_number: '628BBB' },
        ];
        const fake = makeFakeSupabase({
            resolve: (c) => {
                if (c.table === 'whatsapp_chats' && c.op === 'select') return { data: { ai_enabled: true } };
                if (c.table === 'whatsapp_messages' && c.op === 'select') return { data: [] };
                return { data: null, error: null };
            },
            rpc: () => ({ data: jobs, error: null }),
        });
        await processQueue(fake.client);
        expect(sendMock).toHaveBeenCalledTimes(2);
        const recipients = sendMock.mock.calls.map((c) => c[1]).sort();
        expect(recipients).toEqual(['628AAA', '628BBB']);
    });

    it('passes the configured debounce window to claim_queue_jobs', async () => {
        process.env.WHATSAPP_DEBOUNCE_SECONDS = '30';
        const fake = clientFor({ jobs: [] });
        await processQueue(fake.client);
        expect(fake.rpcCalls[0].name).toBe('claim_queue_jobs');
        expect((fake.rpcCalls[0].args as Record<string, number>).p_debounce_seconds).toBe(30);
        // stale window stays well above worst-case job latency
        expect((fake.rpcCalls[0].args as Record<string, number>).p_stale_seconds).toBe(600);
    });

    it('does nothing when no conversation has settled', async () => {
        const fake = clientFor({ jobs: [] });
        await processQueue(fake.client);
        expect(sendMock).not.toHaveBeenCalled();
        expect(ragMock).not.toHaveBeenCalled();
    });

    it('a claim the database refuses is thrown as QueueClaimError, not swallowed (KUA-102)', async () => {
        const fake = makeFakeSupabase({
            resolve: () => ({ data: null, error: null }),
            rpc: () => ({ data: null, error: { code: '42883', message: 'function claim_queue_jobs does not exist' } }),
        });
        await expect(processQueue(fake.client)).rejects.toBeInstanceOf(QueueClaimError);
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });
});

describe('processQueue — history trim (do not double-feed the burst; drop system rows)', () => {
    it('removes the trailing unanswered user run so the burst is not fed twice', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z'), job('j2', 'm2', '2026-06-20T10:00:02.000Z')],
            history: [
                { role: 'user', content: 'pertanyaan lama' },
                { role: 'assistant', content: 'jawaban lama' },
                { role: 'user', content: 'm1' },
                { role: 'user', content: 'm2' },
            ],
        });
        await processQueue(fake.client);
        const [message, history] = ragMock.mock.calls[0];
        expect(message).toBe('m1\nm2');
        expect(history).toEqual([
            { role: 'user', content: 'pertanyaan lama' },
            { role: 'assistant', content: 'jawaban lama' },
        ]);
    });

    it('a trailing system row (e.g. rate-limit warning) does not block the trim', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z'), job('j2', 'm2', '2026-06-20T10:00:02.000Z')],
            history: [
                { role: 'assistant', content: 'jawaban lama' },
                { role: 'user', content: 'm1' },
                { role: 'user', content: 'm2' },
                { role: 'system', content: 'Rate limit exceeded. User warned.' },
            ],
        });
        await processQueue(fake.client);
        const [, history] = ragMock.mock.calls[0];
        // burst stripped AND no system row leaks in
        expect(history).toEqual([{ role: 'assistant', content: 'jawaban lama' }]);
    });

    it('never forwards system/audit rows into the model context', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')],
            history: [
                { role: 'user', content: 'a' },
                { role: 'system', content: 'Customer shared contact info' },
                { role: 'assistant', content: 'b' },
                { role: 'user', content: 'm1' },
            ],
        });
        await processQueue(fake.client);
        const history = ragMock.mock.calls[0][1] as HistRow[];
        expect(history.some((m) => m.role === 'system')).toBe(false);
        expect(history).toEqual([
            { role: 'user', content: 'a' },
            { role: 'assistant', content: 'b' },
        ]);
    });
});

describe('processQueue — V3 resend safety', () => {
    it('does NOT resend when the history write fails after a successful send', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')],
            failHistoryWrite: true,
        });
        await processQueue(fake.client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        // jobs were marked completed before the history write — not re-queued
        expect(queueUpdates(fake.calls, 'completed')).toHaveLength(1);
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(0);
        expect(queueUpdates(fake.calls, 'failed')).toHaveLength(0);
    });

    it('does NOT resend or re-queue when mark-completed fails right after a successful send', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')],
            failMarkCompleted: true,
        });
        await processQueue(fake.client);
        // exactly one send; the post-send DB hiccup must not route into retry/resend
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(0);
        expect(queueUpdates(fake.calls, 'failed')).toHaveLength(0);
    });

    it('logs a completion the database refused after a successful send, and still does not resend', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')],
            markCompletedError: true,
        });
        await processQueue(fake.client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(vi.mocked(whatsappLogger.error)).toHaveBeenCalledWith(
            expect.stringContaining('answers this burst again, or fails it if this was its last attempt'),
            expect.objectContaining({ code: '57014' }),
        );
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(0);
        expect(queueUpdates(fake.calls, 'failed')).toHaveLength(0);
    });

    it('logs a chat summary write the database refused after the send, without resending', async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')], chatWriteError: true });
        await processQueue(fake.client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(vi.mocked(whatsappLogger.error)).toHaveBeenCalledWith(
            expect.stringContaining('Chat summary write failed'),
            expect.objectContaining({ code: '57014' }),
        );
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(0);
    });

    it('logs a reply history write the database refused, without resending', async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')], historyWriteError: true });
        await processQueue(fake.client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(vi.mocked(whatsappLogger.error)).toHaveBeenCalledWith(
            expect.stringContaining('Reply history write failed'),
            expect.objectContaining({ code: '57014' }),
        );
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(0);
    });
});

describe('processQueue — retry & exhaustion on send failure', () => {
    it('re-queues (pending) without a fallback when retries remain', async () => {
        sendMock.mockRejectedValueOnce(new Error('Meta 500'));
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z', { retries: 0, max_retries: 3 })],
        });
        await processQueue(fake.client);
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(1);
        expect(queueUpdates(fake.calls, 'completed')).toHaveLength(0);
        // the only send was the failed attempt — no fallback yet
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('a burst kept alive by new messages fails once its oldest job is out of retries', async () => {
        sendMock.mockRejectedValueOnce(new Error('Meta 500')); // the real attempt
        sendMock.mockResolvedValueOnce({ waMessageId: null, raw: {} }); // the fallback
        const fake = clientFor({
            jobs: [
                job('j1', 'm1', '2026-06-20T10:00:00.000Z', { retries: 2, max_retries: 3, counted: true }),
                job('j2', 'm2', '2026-06-20T10:05:00.000Z'), // joined after the failures
            ],
        });
        await processQueue(fake.client);
        expect(queueUpdates(fake.calls, 'failed')).toHaveLength(1);
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(0);
        expect(sendMock).toHaveBeenCalledTimes(2);
    });

    it('marks failed and sends ONE fallback when retries are exhausted', async () => {
        sendMock.mockRejectedValueOnce(new Error('Meta 500')); // the real attempt
        sendMock.mockResolvedValueOnce({ waMessageId: null, raw: {} }); // the fallback
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z', { retries: 2, max_retries: 3 })],
        });
        await processQueue(fake.client);
        expect(queueUpdates(fake.calls, 'failed')).toHaveLength(1);
        expect(logSystemMock).toHaveBeenCalledTimes(1);
        // The customer still needs a human: the note keeps the chat unanswered.
        expect(logSystemMock).toHaveBeenCalledWith(ORG, PHONE, expect.stringContaining('gagal memproses pesan'), { touchChat: false });
        // failed attempt + one fallback message
        expect(sendMock).toHaveBeenCalledTimes(2);
        expect(sendMock.mock.calls[1][2]).toMatch(/Maaf, terjadi kesalahan/);
        // The fallback goes out from the same number as the reply.
        expect(sendMock.mock.calls[1][0]).toBe(CREDS);
    });
});

describe("processQueue — the org's own WhatsApp number (Fase 2 task 2.2b)", () => {
    // The team alert is throttled per kind and org; earlier tests used the window.
    beforeEach(() => resetOpsEventThrottle());

    it("the reply is sent with the credentials of the conversation's org", async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')] });
        await processQueue(fake.client);
        expect(credsMock).toHaveBeenCalledTimes(1);
        expect(credsMock).toHaveBeenCalledWith(ORG, fake.client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(sendMock.mock.calls[0][0]).toBe(CREDS);
        expect(sendMock.mock.calls[0][1]).toBe(PHONE);
        expect(sendMock.mock.calls[0][2]).toBe('AI reply');
    });

    it('two orgs in one claim: each conversation gets its own org\'s credentials', async () => {
        const jobs = [
            { ...job('a1', 'hai', '2026-06-20T10:00:00.000Z'), org_id: 'org-a', phone_number: '628AAA' },
            { ...job('b1', 'halo', '2026-06-20T10:00:01.000Z'), org_id: 'org-b', phone_number: '628BBB' },
        ];
        credsMock.mockImplementation(async (orgId: string) => ({ ...CREDS, orgId, phoneNumberId: `pn-${orgId}` }));
        const fake = makeFakeSupabase({
            resolve: (c) => {
                if (c.table === 'whatsapp_chats' && c.op === 'select') return { data: { ai_enabled: true } };
                if (c.table === 'whatsapp_messages' && c.op === 'select') return { data: [] };
                return { data: null, error: null };
            },
            rpc: () => ({ data: jobs, error: null }),
        });
        await processQueue(fake.client);
        const sent = sendMock.mock.calls.map((c) => [c[1], (c[0] as typeof CREDS).phoneNumberId]).sort();
        expect(sent).toEqual([
            ['628AAA', 'pn-org-a'],
            ['628BBB', 'pn-org-b'],
        ]);
    });

    it('an org without a number: the jobs fail at once, no quota, no AI, no send, a note and a team alert', async () => {
        credsMock.mockRejectedValueOnce(new WhatsAppNotConfiguredError());
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z'), job('j2', 'm2', '2026-06-20T10:00:02.000Z')] });
        await processQueue(fake.client);
        expect(quotaMock).not.toHaveBeenCalled();
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
        const failed = queueUpdates(fake.calls, 'failed');
        expect(failed).toHaveLength(1);
        expect(failed[0].filters).toContainEqual(['in', 'id', ['j1', 'j2']]);
        expect((failed[0].payload as Record<string, unknown>).error_message).toBe('whatsapp_not_configured');
        // No retry: they cannot succeed.
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(0);
        expect(logSystemMock).toHaveBeenCalledWith(ORG, PHONE, WHATSAPP_NOT_CONFIGURED_NOTICE, { touchChat: false });
        const alert = fake.rpcCalls.find((c) => c.name === 'record_ops_event');
        // Its own kind: no attempt was made, so not 'queue_job_failed'.
        expect(alert?.args).toMatchObject({ p_kind: 'whatsapp_not_configured', p_org: ORG });
    });

    it('a chat in manual mode is closed without reading the credentials', async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')], aiEnabled: false });
        await processQueue(fake.client);
        expect(credsMock).not.toHaveBeenCalled();
        expect(queueUpdates(fake.calls, 'completed')).toHaveLength(1);
    });

    it('credentials that cannot be read are retried like any failure (no AI call yet)', async () => {
        credsMock.mockRejectedValueOnce(Object.assign(new Error('platform setting default_org_id could not be read (HTTP 503)'), { name: 'PlatformSettingReadError' }));
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z', { retries: 0, max_retries: 3 })] });
        await processQueue(fake.client);
        expect(ragMock).not.toHaveBeenCalled();
        expect(quotaMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(1);
        expect(queueUpdates(fake.calls, 'failed')).toHaveLength(0);
    });

    it('out of retries without readable credentials: failed, with no fallback from any number', async () => {
        credsMock.mockRejectedValueOnce(Object.assign(new Error('platform setting default_org_id could not be read (HTTP 503)'), { name: 'PlatformSettingReadError' }));
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z', { retries: 2, max_retries: 3 })] });
        await processQueue(fake.client);
        expect(queueUpdates(fake.calls, 'failed')).toHaveLength(1);
        expect(sendMock).not.toHaveBeenCalled();
        expect(logSystemMock).toHaveBeenCalledWith(ORG, PHONE, expect.stringContaining('gagal memproses pesan'), { touchChat: false });
    });
});

describe('processQueue — admin takeover', () => {
    it('sends nothing and completes the jobs when ai_enabled is false', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')],
            aiEnabled: false,
        });
        await processQueue(fake.client);
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
        expect(queueUpdates(fake.calls, 'completed')).toHaveLength(1);
    });

    it('logs a close the database refused in manual mode', async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')], aiEnabled: false, markCompletedError: true });
        await processQueue(fake.client);
        expect(vi.mocked(whatsappLogger.error)).toHaveBeenCalledWith(
            expect.stringContaining('in manual mode failed'),
            expect.objectContaining({ code: '57014' }),
        );
    });
});

describe('processQueue — daily AI quota of the org (tracker 3.4)', () => {
    it('counts one AI reply per conversation, not per message', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z'), job('j2', 'm2', '2026-06-20T10:00:02.000Z')],
        });
        await processQueue(fake.client);
        expect(quotaMock).toHaveBeenCalledTimes(1);
        expect(quotaMock).toHaveBeenCalledWith(fake.client, ORG, 'ai_reply_day');
        expect(sendMock).toHaveBeenCalledTimes(1);
        const completed = queueUpdates(fake.calls, 'completed');
        expect((completed[0].payload as Record<string, unknown>).error_message).toBeUndefined();
    });

    it('over the quota: no AI call and no send, the jobs are closed with the reason and the operators get a note', async () => {
        quotaMock.mockResolvedValueOnce({ allowed: false, used: 300, refused: 1, limit: 300, firstRefusal: true });
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')] });
        await processQueue(fake.client);
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
        const completed = queueUpdates(fake.calls, 'completed');
        expect(completed).toHaveLength(1);
        expect(completed[0].filters).toContainEqual(['in', 'id', ['j1']]);
        expect((completed[0].payload as Record<string, unknown>).error_message).toBe('quota: ai_reply_day');
        // touchChat: false: the chat stays "Belum dibalas" for the operators.
        expect(logSystemMock).toHaveBeenCalledWith(ORG, PHONE, aiQuotaReachedNotice(300), { touchChat: false });
        // a stop, not a failure: nothing is retried and no fallback is sent
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(0);
        expect(queueUpdates(fake.calls, 'failed')).toHaveLength(0);
        // the refused jobs stay uncounted: should the close fail, a reclaim
        // checks the quota again instead of answering them unchecked
        expect(
            fake.calls.some(
                (c) => c.table === 'message_queue' && c.op === 'update' && 'ai_quota_counted' in ((c.payload as Record<string, unknown>) ?? {}),
            ),
        ).toBe(false);
    });

    it('over the quota, a close the database refused is logged (the note still comes)', async () => {
        quotaMock.mockResolvedValueOnce({ allowed: false, used: 300, refused: 1, limit: 300, firstRefusal: false });
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')], markCompletedError: true });
        await processQueue(fake.client);
        expect(vi.mocked(whatsappLogger.error)).toHaveBeenCalledWith(
            expect.stringContaining('over the daily AI quota failed'),
            expect.objectContaining({ code: '57014' }),
        );
        expect(logSystemMock).toHaveBeenCalledTimes(1);
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('a chat in manual mode is not counted', async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z')], aiEnabled: false });
        await processQueue(fake.client);
        expect(quotaMock).not.toHaveBeenCalled();
    });

    it('marks the counted jobs, so a retry does not count them again', async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z'), job('j2', 'm2', '2026-06-20T10:00:02.000Z')] });
        await processQueue(fake.client);
        const marked = fake.calls.filter(
            (c) => c.table === 'message_queue' && c.op === 'update' && (c.payload as Record<string, unknown>).ai_quota_counted === true,
        );
        expect(marked).toHaveLength(1);
        expect(marked[0].filters).toContainEqual(['in', 'id', ['j1', 'j2']]);
    });

    it('a plain retry of a counted burst is not counted again (an outage must not use up the day)', async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z', { retries: 1, counted: true })] });
        await processQueue(fake.client);
        expect(quotaMock).not.toHaveBeenCalled();
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('a message that joined a failing burst is counted, and only it is marked', async () => {
        const fake = clientFor({
            jobs: [
                job('j1', 'm1', '2026-06-20T10:00:00.000Z', { retries: 1, counted: true }),
                job('j2', 'm2', '2026-06-20T10:00:02.000Z'),
            ],
        });
        await processQueue(fake.client);
        expect(quotaMock).toHaveBeenCalledTimes(1);
        const marked = fake.calls.find(
            (c) => c.table === 'message_queue' && c.op === 'update' && (c.payload as Record<string, unknown>).ai_quota_counted === true,
        );
        expect(marked!.filters).toContainEqual(['in', 'id', ['j2']]);
    });

    it('a burst a crashed worker claimed but never counted is counted when it is reclaimed', async () => {
        const fake = clientFor({ jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z', { retries: 1 })] });
        await processQueue(fake.client);
        expect(quotaMock).toHaveBeenCalledTimes(1);
    });
});

describe('processQueue — history around the burst (tracker 3.4)', () => {
    it("drops exactly the burst's own messages, so an earlier unanswered one (refused by the minute quota) stays as context", async () => {
        const fake = clientFor({
            jobs: [job('j1', 'jadi berapa harganya?', '2026-06-20T10:01:00.000Z', { wamid: 'wamid.b1' })],
            history: [
                { role: 'assistant', content: 'jawaban lama', wa_message_id: 'wamid.o1' },
                { role: 'user', content: 'saya mau paket B', wa_message_id: 'wamid.r1' }, // refused, never queued
                { role: 'system', content: 'Pesan pelanggan di atas tidak dibalas AI', wa_message_id: undefined },
                { role: 'user', content: 'jadi berapa harganya?', wa_message_id: 'wamid.b1' },
            ],
        });
        await processQueue(fake.client);
        const [message, history] = ragMock.mock.calls[0];
        expect(message).toBe('jadi berapa harganya?');
        expect(history).toEqual([
            { role: 'assistant', content: 'jawaban lama' },
            { role: 'user', content: 'saya mau paket B' },
        ]);
    });

    it('cuts off rows newer than the burst (a later turn), so they are not answered twice', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'pertanyaan pertama', '2026-06-20T10:00:00.000Z', { wamid: 'wamid.b1' })],
            history: [
                { role: 'assistant', content: 'jawaban lama', wa_message_id: 'wamid.o1' },
                { role: 'user', content: 'pertanyaan pertama', wa_message_id: 'wamid.b1' },
                { role: 'user', content: 'pesan berikutnya, burst lain', wa_message_id: 'wamid.n2' },
            ],
        });
        await processQueue(fake.client);
        const [, history] = ragMock.mock.calls[0];
        expect(history).toEqual([{ role: 'assistant', content: 'jawaban lama' }]);
    });

    it('keeps a reply stored after the burst (an operator answering from the dashboard meanwhile), but not a later customer message', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'berapa harga paket B?', '2026-06-20T10:00:00.000Z', { wamid: 'wamid.b1' })],
            history: [
                { role: 'assistant', content: 'jawaban lama', wa_message_id: 'wamid.o1' },
                { role: 'user', content: 'berapa harga paket B?', wa_message_id: 'wamid.b1' },
                { role: 'assistant', content: 'Paket B Rp5 juta (dari operator)', wa_message_id: 'wamid.op' },
                { role: 'user', content: 'pesan berikutnya, burst lain', wa_message_id: 'wamid.n2' },
            ],
        });
        await processQueue(fake.client);
        const [message, history] = ragMock.mock.calls[0];
        expect(message).toBe('berapa harga paket B?');
        expect(history).toEqual([
            { role: 'assistant', content: 'jawaban lama' },
            { role: 'assistant', content: 'Paket B Rp5 juta (dari operator)' },
        ]);
    });

    it('cuts at the next customer turn, so a reply to that later turn is not kept without its question', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'pertanyaan A', '2026-06-20T10:00:00.000Z', { wamid: 'wamid.a1', retries: 1 })], // reclaimed later
            history: [
                { role: 'assistant', content: 'jawaban lama', wa_message_id: 'wamid.o1' },
                { role: 'user', content: 'pertanyaan A', wa_message_id: 'wamid.a1' },
                { role: 'user', content: 'pertanyaan B', wa_message_id: 'wamid.b1' },
                { role: 'assistant', content: 'jawaban untuk B', wa_message_id: 'wamid.o2' },
            ],
        });
        await processQueue(fake.client);
        const [message, history] = ragMock.mock.calls[0];
        expect(message).toBe('pertanyaan A');
        expect(history).toEqual([{ role: 'assistant', content: 'jawaban lama' }]);
    });

    it('leaves out what the customer sent to another number of the WABA (stored by process mode)', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'halo, ini ke nomor utama', '2026-06-20T10:05:00.000Z', { wamid: 'wamid.b1' })],
            history: [
                { role: 'assistant', content: 'jawaban lama', wa_message_id: 'wamid.o1' },
                { role: 'user', content: 'pesan ke nomor lain', wa_message_id: 'wamid.x1', metadata: { other_number: 'h0123456789' } },
                { role: 'user', content: 'halo, ini ke nomor utama', wa_message_id: 'wamid.b1', metadata: null },
            ],
        });
        await processQueue(fake.client);
        const [message, history] = ragMock.mock.calls[0];
        expect(message).toBe('halo, ini ke nomor utama');
        expect(history).toEqual([{ role: 'assistant', content: 'jawaban lama' }]);
        const select = fake.calls.find((c) => c.table === 'whatsapp_messages' && c.op === 'select')!;
        expect(select.select).toContain('metadata');
        // Left out in the query too, so they do not take the 30 places.
        expect(select.filters).toContainEqual(['is', 'metadata->>other_number', null]);
    });

    it('leaves out the placeholder of a message the webhook could not process (metadata.unprocessable)', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'jadi bisa?', '2026-06-20T10:05:00.000Z', { wamid: 'wamid.b1' })],
            history: [
                { role: 'assistant', content: 'jawaban lama', wa_message_id: 'wamid.o1' },
                {
                    role: 'user',
                    content: 'Pesan jenis "text" tidak bisa diproses otomatis (isinya tidak ditampilkan di Qissah)',
                    wa_message_id: 'wamid.x1',
                    metadata: { unprocessable: 'text' },
                },
                { role: 'user', content: 'jadi bisa?', wa_message_id: 'wamid.b1', metadata: {} },
            ],
        });
        await processQueue(fake.client);
        const [message, history] = ragMock.mock.calls[0];
        expect(message).toBe('jadi bisa?');
        expect(history).toEqual([{ role: 'assistant', content: 'jawaban lama' }]);
        // Left out in the query too, so they do not take the 30 places.
        const select = fake.calls.find((c) => c.table === 'whatsapp_messages' && c.op === 'select')!;
        expect(select.filters).toContainEqual(['is', 'metadata->>unprocessable', null]);
        expect(select.filters).toContainEqual(['is', 'metadata->>other_number', null]);
    });

    it('skips a photo without a caption instead of sending an empty turn', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'ini fotonya, berapa harganya?', '2026-06-20T10:00:00.000Z', { wamid: 'wamid.b1' })],
            history: [
                { role: 'assistant', content: 'jawaban lama', wa_message_id: 'wamid.o1' },
                { role: 'user', content: '', wa_message_id: 'wamid.foto' },
                { role: 'user', content: 'ini fotonya, berapa harganya?', wa_message_id: 'wamid.b1' },
            ],
        });
        await processQueue(fake.client);
        const [, history] = ragMock.mock.calls[0];
        expect(history).toEqual([{ role: 'assistant', content: 'jawaban lama' }]);
    });

    it('a job without a wamid falls back to dropping the trailing run of unanswered user messages', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'm1', '2026-06-20T10:00:00.000Z', { wamid: 'wamid.b1' }), job('j2', 'm2', '2026-06-20T10:00:02.000Z')],
            history: [
                { role: 'assistant', content: 'jawaban lama' },
                { role: 'user', content: 'sebelumnya' },
                { role: 'user', content: 'm1', wa_message_id: 'wamid.b1' },
                { role: 'user', content: 'm2' },
            ],
        });
        await processQueue(fake.client);
        const [, history] = ragMock.mock.calls[0];
        expect(history).toEqual([{ role: 'assistant', content: 'jawaban lama' }]);
    });
});

describe('processQueue — a question for the team is noted in the chat after the reply is sent', () => {
    const QUESTION = 'Berapa biaya sewa helikopter untuk dokumentasi udara?';
    const aiOff = (calls: FakeCall[]) =>
        calls.some((c) => c.table === 'whatsapp_chats' && c.op === 'update' && (c.payload as Record<string, unknown>)?.ai_enabled === false);

    it('sends the reply, logs a note with the question, and leaves the AI on', async () => {
        ragMock.mockResolvedValueOnce({ message: 'Saya tanyakan ke tim dulu ya kak', sources: [], teamQuestions: [QUESTION] });
        const fake = clientFor({ jobs: [job('j1', 'sewa helikopter berapa?', '2026-06-20T10:00:00.000Z')] });
        await processQueue(fake.client);

        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(queueUpdates(fake.calls, 'completed')).toHaveLength(1);
        expect(teamQuestionNotice(QUESTION)).toContain(`"${QUESTION}"`);
        expect(logSystemMock).toHaveBeenCalledTimes(1);
        // The mark in metadata is what the Knowledge Base page lists the question by.
        expect(logSystemMock).toHaveBeenCalledWith(ORG, PHONE, teamQuestionNotice(QUESTION), {
            metadata: { team_question: { question: QUESTION, status: 'new' } },
        });
        expect(aiOff(fake.calls)).toBe(false);
    });

    it('a failed send re-queues the turn without a note', async () => {
        ragMock.mockResolvedValueOnce({ message: 'Saya tanyakan ke tim dulu ya kak', sources: [], teamQuestions: [QUESTION] });
        sendMock.mockRejectedValueOnce(new Error('Meta 500'));
        const fake = clientFor({ jobs: [job('j1', 'sewa helikopter berapa?', '2026-06-20T10:00:00.000Z')] });
        await processQueue(fake.client);

        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(1);
        expect(logSystemMock).not.toHaveBeenCalled();
    });
});

describe('processQueue — messages that are not about the business (off-topic rule)', () => {
    const SHORT = 'Maaf ya kak, di sini kami bantu soal layanan.';
    const flagged = (content: string): HistRow => ({ role: 'assistant', content, metadata: { source: 'ai', off_topic: true } });
    const typeUpdates = (calls: FakeCall[]) =>
        calls.filter((c) => c.table === 'whatsapp_chats' && c.op === 'update' && 'contact_type' in ((c.payload ?? {}) as Record<string, unknown>));
    const messageReads = (calls: FakeCall[]) => calls.filter((c) => c.table === 'whatsapp_messages' && c.op === 'select');
    const replyRows = (calls: FakeCall[]) => calls.filter((c) => c.table === 'whatsapp_messages' && c.op === 'insert');

    it("counts the short answers in a row, from the AI's newest reply back", () => {
        const ai = (offTopic?: boolean) => ({ role: 'assistant', metadata: { source: 'ai', ...(offTopic ? { off_topic: true } : {}) } });
        expect(offTopicStreak([])).toBe(0);
        expect(offTopicStreak([ai(true), ai(true), ai()])).toBe(2);
        expect(offTopicStreak([ai(), ai(true)])).toBe(0);
        // Only the AI's own replies count: a customer message, an operator's
        // message or a follow-up in between changes nothing.
        expect(
            offTopicStreak([
                { role: 'assistant', metadata: null },
                ai(true),
                { role: 'user' },
                { role: 'assistant', metadata: { source: 'ai_followup' } },
                ai(true),
            ]),
        ).toBe(2);
    });

    it("passes the count to the AI, read from the AI's own latest replies", async () => {
        const fake = clientFor({
            jobs: [job('j1', 'temenin ngobrol dong', '2026-06-20T10:00:00.000Z')],
            history: [{ role: 'user', content: 'minta uang dong' }, flagged(SHORT)],
        });
        await processQueue(fake.client);

        expect(ragMock.mock.calls[0][3]).toEqual({ orgId: ORG, offTopicReplies: 1 });
        const reads = messageReads(fake.calls);
        expect(reads).toHaveLength(2);
        expect(reads[1].filters).toEqual([
            ['eq', 'org_id', ORG],
            ['eq', 'phone_number', PHONE],
            ['eq', 'role', 'assistant'],
            ['eq', 'metadata->>source', 'ai'],
        ]);
        expect(reads[1].limitN).toBe(MAX_OFF_TOPIC_REPLIES);
    });

    it('does not cover a contact that moved in the pipeline, a vendor, or a type set by a person', async () => {
        for (const chat of [{ lead_stage: 'qualifying' }, { contact_type: 'vendor' }, { contact_type: 'other', contact_type_locked: true }]) {
            ragMock.mockClear();
            const fake = clientFor({
                jobs: [job('j1', 'halo lagi', '2026-06-20T10:00:00.000Z')],
                chat,
                history: [flagged(SHORT), flagged(SHORT)],
                typeChanged: true,
            });
            await processQueue(fake.client);

            // No count: the AI gets no off_topic tool for this contact.
            expect(ragMock.mock.calls[0][3]).toEqual({ orgId: ORG });
            expect(messageReads(fake.calls)).toHaveLength(1);
            expect(typeUpdates(fake.calls)).toHaveLength(0);
        }
        expect(logSystemMock).not.toHaveBeenCalled();
    });

    it('covers a lead whose stage is still "new"', async () => {
        const fake = clientFor({ jobs: [job('j1', 'halo', '2026-06-20T10:00:00.000Z')], chat: { contact_type: 'lead', lead_stage: 'new' } });
        await processQueue(fake.client);
        expect(ragMock.mock.calls[0][3]).toEqual({ orgId: ORG, offTopicReplies: 0 });
    });

    it('silent: nothing is sent or stored, and the jobs are closed with the reason', async () => {
        ragMock.mockResolvedValueOnce({ message: '', sources: [], offTopic: 'silent' });
        const fake = clientFor({
            jobs: [job('j1', 'kirim foto dong', '2026-06-20T10:00:00.000Z')],
            history: [flagged(SHORT), flagged(SHORT)],
        });
        await processQueue(fake.client);

        expect(ragMock.mock.calls[0][3]).toEqual({ orgId: ORG, offTopicReplies: 2 });
        expect(sendMock).not.toHaveBeenCalled();
        const completed = queueUpdates(fake.calls, 'completed');
        expect(completed).toHaveLength(1);
        expect((completed[0].payload as Record<string, unknown>).error_message).toBe('off_topic: no reply');
        expect(replyRows(fake.calls)).toHaveLength(0);
        expect(fake.calls.some((c) => c.table === 'whatsapp_chats' && (c.op === 'upsert' || c.op === 'update'))).toBe(false);
        expect(logSystemMock).not.toHaveBeenCalled();
    });

    it('the first short answer is stored as one, and the contact keeps its type', async () => {
        ragMock.mockResolvedValueOnce({ message: SHORT, sources: [], offTopic: 'reply' });
        const fake = clientFor({ jobs: [job('j1', 'minta uang dong', '2026-06-20T10:00:00.000Z')], typeChanged: true });
        await processQueue(fake.client);

        expect(sendMock.mock.calls[0][2]).toBe(SHORT);
        expect((replyRows(fake.calls)[0].payload as Record<string, unknown>).metadata).toEqual({ source: 'ai', off_topic: true });
        expect(typeUpdates(fake.calls)).toHaveLength(0);
        expect(logSystemMock).not.toHaveBeenCalled();
    });

    it('the last short answer makes the contact "other" (only an unlocked lead without a stage) and notes it', async () => {
        ragMock.mockResolvedValueOnce({ message: SHORT, sources: [], offTopic: 'reply' });
        const fake = clientFor({
            jobs: [job('j1', 'temenin ngobrol dong', '2026-06-20T10:00:00.000Z')],
            history: [{ role: 'user', content: 'minta uang dong' }, flagged(SHORT)],
            typeChanged: true,
        });
        await processQueue(fake.client);

        expect((replyRows(fake.calls)[0].payload as Record<string, unknown>).metadata).toEqual({ source: 'ai', off_topic: true });
        const updates = typeUpdates(fake.calls);
        expect(updates).toHaveLength(1);
        expect(updates[0].payload).toEqual({ contact_type: 'other', updated_at: expect.any(String) });
        expect(updates[0].filters).toEqual([
            ['eq', 'org_id', ORG],
            ['eq', 'phone_number', PHONE],
            ['eq', 'contact_type', 'lead'],
            ['eq', 'contact_type_locked', false],
            ['or', 'lead_stage.is.null,lead_stage.eq.new', undefined],
        ]);
        // Only after the reply was sent.
        const completedIdx = fake.calls.findIndex(
            (c) => c.table === 'message_queue' && (c.payload as Record<string, unknown>)?.status === 'completed'
        );
        expect(fake.calls.indexOf(updates[0])).toBeGreaterThan(completedIdx);
        expect(NOT_A_PROSPECT_NOTICE).toContain(MAX_OFF_TOPIC_REPLIES + ' pesan berturut-turut');
        expect(logSystemMock).toHaveBeenCalledTimes(1);
        expect(logSystemMock).toHaveBeenCalledWith(ORG, PHONE, NOT_A_PROSPECT_NOTICE, { touchChat: false });
    });

    it('no note when the type did not change (already "other", or the row no longer qualifies)', async () => {
        ragMock.mockResolvedValueOnce({ message: SHORT, sources: [], offTopic: 'reply' });
        const fake = clientFor({ jobs: [job('j1', 'temenin ngobrol dong', '2026-06-20T10:00:00.000Z')], history: [flagged(SHORT)] });
        await processQueue(fake.client);

        expect(typeUpdates(fake.calls)).toHaveLength(1);
        expect(logSystemMock).not.toHaveBeenCalled();
    });

    it('a normal reply after short answers makes the contact a lead again and notes it', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'team building 40 orang berapa?', '2026-06-20T10:00:00.000Z')],
            chat: { contact_type: 'other' },
            history: [flagged(SHORT), flagged(SHORT)],
            typeChanged: true,
        });
        await processQueue(fake.client);

        expect(ragMock.mock.calls[0][3]).toEqual({ orgId: ORG, offTopicReplies: 2 });
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect((replyRows(fake.calls)[0].payload as Record<string, unknown>).metadata).toEqual({ source: 'ai' });
        const updates = typeUpdates(fake.calls);
        expect(updates).toHaveLength(1);
        expect(updates[0].payload).toEqual({ contact_type: 'lead', updated_at: expect.any(String) });
        expect(updates[0].filters).toEqual([
            ['eq', 'org_id', ORG],
            ['eq', 'phone_number', PHONE],
            ['eq', 'contact_type', 'other'],
            ['eq', 'contact_type_locked', false],
        ]);
        expect(logSystemMock).toHaveBeenCalledTimes(1);
        expect(logSystemMock).toHaveBeenCalledWith(ORG, PHONE, BACK_TO_LEAD_NOTICE, { touchChat: false });
    });

    it('a normal reply without earlier short answers never touches the contact type', async () => {
        const fake = clientFor({ jobs: [job('j1', 'halo', '2026-06-20T10:00:00.000Z')], typeChanged: true });
        await processQueue(fake.client);

        expect(typeUpdates(fake.calls)).toHaveLength(0);
        expect(logSystemMock).not.toHaveBeenCalled();
    });

    it('a normal reply after fewer short answers than the limit leaves an "other" alone: this rule did not set it', async () => {
        const fake = clientFor({
            jobs: [job('j1', 'oke makasih kak', '2026-06-20T10:00:00.000Z')],
            chat: { contact_type: 'other' },
            history: [flagged(SHORT)],
            typeChanged: true,
        });
        await processQueue(fake.client);

        expect(ragMock.mock.calls[0][3]).toEqual({ orgId: ORG, offTopicReplies: 1 });
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(typeUpdates(fake.calls)).toHaveLength(0);
        expect(logSystemMock).not.toHaveBeenCalled();
    });

    it('a failed send of a short answer re-queues the turn and changes nothing', async () => {
        ragMock.mockResolvedValueOnce({ message: SHORT, sources: [], offTopic: 'reply' });
        sendMock.mockRejectedValueOnce(new Error('Meta 500'));
        const fake = clientFor({
            jobs: [job('j1', 'temenin ngobrol dong', '2026-06-20T10:00:00.000Z')],
            history: [flagged(SHORT)],
            typeChanged: true,
        });
        await processQueue(fake.client);

        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(1);
        expect(replyRows(fake.calls)).toHaveLength(0);
        expect(typeUpdates(fake.calls)).toHaveLength(0);
        expect(logSystemMock).not.toHaveBeenCalled();
    });
});

describe('processQueue — handoff switches the AI off only after the reply is sent', () => {
    const aiOffUpdates = (calls: FakeCall[]) =>
        calls.filter(
            (c) => c.table === 'whatsapp_chats' && c.op === 'update' && (c.payload as Record<string, unknown>)?.ai_enabled === false
        );

    it('sends the handoff reply, then sets ai_enabled=false (org-scoped) and logs a manual-mode note', async () => {
        ragMock.mockResolvedValueOnce({ message: 'Tim kami akan menghubungi kakak', sources: [], disableAi: true });
        const fake = clientFor({ jobs: [job('j1', 'mau bicara dengan orang', '2026-06-20T10:00:00.000Z')] });
        await processQueue(fake.client);

        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(sendMock.mock.calls[0][2]).toBe('Tim kami akan menghubungi kakak');
        const off = aiOffUpdates(fake.calls);
        expect(off).toHaveLength(1);
        expect(off[0].filters).toContainEqual(['eq', 'org_id', ORG]);
        expect(off[0].filters).toContainEqual(['eq', 'phone_number', PHONE]);
        expect(logSystemMock).toHaveBeenCalledWith(ORG, PHONE, HANDOFF_MANUAL_MODE_NOTICE);
        // switched off AFTER the jobs were completed (i.e. after the send)
        const completedIdx = fake.calls.findIndex(
            (c) => c.table === 'message_queue' && (c.payload as Record<string, unknown>)?.status === 'completed'
        );
        expect(fake.calls.indexOf(off[0])).toBeGreaterThan(completedIdx);
    });

    it('a normal reply never touches ai_enabled', async () => {
        const fake = clientFor({ jobs: [job('j1', 'halo', '2026-06-20T10:00:00.000Z')] });
        await processQueue(fake.client);
        expect(aiOffUpdates(fake.calls)).toHaveLength(0);
        expect(logSystemMock).not.toHaveBeenCalled();
    });

    it('handoff turn whose second AI call fails is retried and still answered', async () => {
        // Attempt 1: the handoff tool ran, then the second OpenAI call threw —
        // generateRAGResponse rejects. Nothing switched the AI off.
        ragMock.mockRejectedValueOnce(new Error('OpenAI 500 on the second call'));
        const first = clientFor({ jobs: [job('j1', 'saya kesal, mau bicara dengan orang', '2026-06-20T10:00:00.000Z')] });
        await processQueue(first.client);
        expect(sendMock).not.toHaveBeenCalled();
        expect(queueUpdates(first.calls, 'pending')).toHaveLength(1);
        expect(aiOffUpdates(first.calls)).toHaveLength(0);

        // Attempt 2 (re-claimed with retries=1): ai_enabled is still true, so
        // the turn is regenerated and the customer DOES get the handoff reply.
        ragMock.mockResolvedValueOnce({ message: 'Baik kak, tim kami segera menghubungi', sources: [], disableAi: true });
        const retry = clientFor({
            jobs: [job('j1', 'saya kesal, mau bicara dengan orang', '2026-06-20T10:00:00.000Z', { retries: 1 })],
            aiEnabled: true,
        });
        await processQueue(retry.client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(sendMock.mock.calls[0][2]).toBe('Baik kak, tim kami segera menghubungi');
        expect(queueUpdates(retry.calls, 'completed')).toHaveLength(1);
        expect(aiOffUpdates(retry.calls)).toHaveLength(1);
    });

    it('a failed send of the handoff reply re-queues without switching the AI off', async () => {
        ragMock.mockResolvedValueOnce({ message: 'Tim kami akan menghubungi kakak', sources: [], disableAi: true });
        sendMock.mockRejectedValueOnce(new Error('Meta 500'));
        const fake = clientFor({ jobs: [job('j1', 'mau bicara dengan orang', '2026-06-20T10:00:00.000Z')] });
        await processQueue(fake.client);
        expect(queueUpdates(fake.calls, 'pending')).toHaveLength(1);
        expect(aiOffUpdates(fake.calls)).toHaveLength(0);
        expect(logSystemMock).not.toHaveBeenCalled();
    });
});
