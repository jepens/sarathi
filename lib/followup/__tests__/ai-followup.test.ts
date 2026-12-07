import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeFakeSupabase, type FakeCall } from '@/lib/whatsapp/__tests__/fakeSupabase';

// AI follow-ups (D41, org_features 'ai_followups', design appendix F): per org
// with the feature on, up to 2 steps after the AI's last reply, claimed once
// through a system note under a synthetic wamid, inside Meta's 24-hour window
// and the org's WIB send hours. The database is a small in-memory store
// behind the fake client; fake ids and numbers only.

vi.mock('@/lib/ai/rag', () => ({ generateRAGResponse: vi.fn() }));
vi.mock('@/lib/whatsapp/client', () => ({ sendWhatsAppMessage: vi.fn() }));
vi.mock('@/lib/whatsapp/credentials', async () => {
    const { WhatsAppNotConfiguredError } = await import('@/lib/whatsapp/wa-creds');
    return { getOrgWhatsAppCreds: vi.fn(), WhatsAppNotConfiguredError };
});
vi.mock('@/lib/whatsapp/history', () => ({ logSystemMessage: vi.fn() }));
vi.mock('@/lib/whatsapp/recipient', () => ({ resolveSendTarget: vi.fn(async (_c: unknown, _o: string, phone: string) => phone) }));
vi.mock('@/lib/utils/logger', () => ({
    whatsappLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    redactPII: (s: string) => s,
}));
// queue-db (HANDOFF_MANUAL_MODE_NOTICE) imports createClient at module load.
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/quota/org-quota', () => ({ consumeOrgQuota: vi.fn() }));
vi.mock('@/lib/settings/org-features', () => ({ listOrgsWithFeature: vi.fn() }));
vi.mock('@/lib/ops/events', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/ops/events')>()),
    recordOpsEvent: vi.fn(),
}));

import { maybeSendAiFollowups } from '@/lib/followup/ai-followup';
import { generateRAGResponse } from '@/lib/ai/rag';
import { sendWhatsAppMessage } from '@/lib/whatsapp/client';
import { getOrgWhatsAppCreds } from '@/lib/whatsapp/credentials';
import { logSystemMessage } from '@/lib/whatsapp/history';
import { consumeOrgQuota } from '@/lib/quota/org-quota';
import { listOrgsWithFeature } from '@/lib/settings/org-features';
import { recordOpsEvent } from '@/lib/ops/events';
import { HANDOFF_MANUAL_MODE_NOTICE } from '@/lib/whatsapp/queue-db';

const ragMock = vi.mocked(generateRAGResponse);
const sendMock = vi.mocked(sendWhatsAppMessage);
const noteMock = vi.mocked(logSystemMessage);
const quotaMock = vi.mocked(consumeOrgQuota);

const ORG_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const ORG_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const DEFAULT_ORG = 'dddddddd-0000-4000-8000-00000000000d';
const PHONE = '620000000101';
const PHONE_2 = '620000000102';
const FAKE_ACCESS = 'palsu';

const PROMPT_1 = 'Tanyakan apakah kakak masih tertarik dan ada yang bisa dibantu.';
const PROMPT_2 = 'Tawarkan bantuan terakhir sebelum tim mengambil alih.';

type Config = {
    steps?: Array<{ delay_min: number; prompt: string }>;
    handoff_after_last?: boolean;
    send_hours?: { start: number; end: number } | null;
};
const CONFIG: Config = {
    steps: [
        { delay_min: 180, prompt: PROMPT_1 },
        { delay_min: 580, prompt: PROMPT_2 },
    ],
    handoff_after_last: true,
    send_hours: { start: 8, end: 20 },
};

function credsOf(orgId: string) {
    return { orgId, integrationId: null, phoneNumberId: `pn-${orgId.slice(0, 4)}`, wabaId: null, accessToken: FAKE_ACCESS, graphVersion: 'v25.0' };
}

// ---- The in-memory database -------------------------------------------------
interface ChatRow {
    org_id: string;
    phone_number: string;
    ai_enabled: boolean;
    contact_type: string;
    lead_stage: string | null;
    last_inbound_at: string;
}
interface MsgRow {
    id: string;
    org_id: string;
    phone_number: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    wa_message_id: string | null;
    metadata: Record<string, unknown> | null;
    created_at: string;
}
interface JobRow {
    org_id: string;
    phone_number: string;
    status: string;
}

let chats: ChatRow[];
let messages: MsgRow[];
let jobs: JobRow[];
let orgs: Record<string, Config>;
let nextId: number;
/** Holds the anchor reads until this many ticks have read (concurrency test). */
let readBarrier: { size: number; waiting: Array<() => void> } | null;

const iso = (wib: string) => new Date(`${wib}+07:00`).toISOString();
const at = (wib: string) => vi.setSystemTime(new Date(`${wib}+07:00`));
const addMinutes = (isoTime: string, min: number) => new Date(Date.parse(isoTime) + min * 60_000).toISOString();

function addMessage(m: Omit<MsgRow, 'id'>): MsgRow {
    const row = { id: `row-${nextId++}`, ...m };
    messages.push(row);
    return row;
}

/** A lead whose last message (at `inboundWib`) the AI answered at `anchorWib`. */
function seedChat(orgId: string, phone: string, inboundWib: string, anchorWib: string, o: { anchorWamid?: string | null } = {}) {
    const inbound = iso(inboundWib);
    chats.push({ org_id: orgId, phone_number: phone, ai_enabled: true, contact_type: 'lead', lead_stage: 'qualifying', last_inbound_at: inbound });
    // Stored a moment after Meta's time (wa_ingest_inbound stamps last_inbound_at with Meta's).
    addMessage({ org_id: orgId, phone_number: phone, role: 'user', content: 'Halo, mau tanya paket outbound 50 orang', wa_message_id: `wamid.in-${phone}`, metadata: null, created_at: addMinutes(inbound, 0.05) });
    addMessage({
        org_id: orgId,
        phone_number: phone,
        role: 'assistant',
        content: 'Siap kak, untuk 50 orang ada beberapa pilihan paket.',
        wa_message_id: o.anchorWamid === undefined ? `wamid.ai-${phone}` : o.anchorWamid,
        metadata: { source: 'ai' },
        created_at: iso(anchorWib),
    });
}

const filterOf = (call: FakeCall, op: string, col: string) => call.filters.find((f) => f[0] === op && f[1] === col)?.[2];
const ofChat = (call: FakeCall) => (r: { org_id: string; phone_number: string }) =>
    r.org_id === filterOf(call, 'eq', 'org_id') && r.phone_number === filterOf(call, 'eq', 'phone_number');

async function resolve(call: FakeCall) {
    const p = (call.payload ?? {}) as Record<string, unknown>;
    if (call.table === 'whatsapp_chats' && call.op === 'select' && call.single === 'maybe') {
        const chat = chats.find(ofChat(call));
        return { data: chat ? { ai_enabled: chat.ai_enabled, last_inbound_at: chat.last_inbound_at } : null, error: null };
    }
    if (call.table === 'whatsapp_chats' && call.op === 'select') {
        // The candidates: the filters of the query, applied like Postgres would.
        const since = Date.parse(filterOf(call, 'gt', 'last_inbound_at') as string);
        const rows = chats
            .filter(
                (c) =>
                    c.org_id === filterOf(call, 'eq', 'org_id') &&
                    c.ai_enabled === filterOf(call, 'eq', 'ai_enabled') &&
                    c.contact_type === filterOf(call, 'eq', 'contact_type') &&
                    (c.lead_stage === null || ['new', 'qualifying', 'quoted', 'scheduled'].includes(c.lead_stage)) &&
                    Date.parse(c.last_inbound_at) > since,
            )
            .sort((a, b) => a.last_inbound_at.localeCompare(b.last_inbound_at))
            .slice(0, call.limitN)
            .map((c) => ({ phone_number: c.phone_number, last_inbound_at: c.last_inbound_at }));
        return { data: rows, error: null };
    }
    if (call.table === 'whatsapp_messages' && call.op === 'select') {
        const after = filterOf(call, 'gt', 'created_at') as string | undefined;
        if (after && readBarrier) {
            const barrier = readBarrier;
            await new Promise<void>((release) => {
                barrier.waiting.push(release);
                if (barrier.waiting.length === barrier.size) barrier.waiting.forEach((r) => r());
            });
        }
        const rows = messages
            .filter(ofChat(call))
            .filter((m) => !after || Date.parse(m.created_at) > Date.parse(after))
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .slice(0, call.limitN);
        return { data: rows.map((r) => ({ ...r })), error: null };
    }
    if (call.table === 'message_queue' && call.op === 'select') {
        const statuses = filterOf(call, 'in', 'status') as string[];
        return { data: jobs.filter(ofChat(call)).filter((j) => statuses.includes(j.status)).map(() => ({ id: 'job' })), error: null };
    }
    if (call.table === 'whatsapp_messages' && call.op === 'insert') {
        addMessage({ ...(p as Omit<MsgRow, 'id' | 'created_at'>), created_at: new Date().toISOString() });
        return { data: null, error: null };
    }
    if (call.table === 'whatsapp_chats' && call.op === 'upsert') {
        const chat = chats.find((c) => c.org_id === p.org_id && c.phone_number === p.phone_number);
        if (chat) Object.assign(chat, p);
        return { data: null, error: null };
    }
    if (call.table === 'whatsapp_chats' && call.op === 'update') {
        for (const chat of chats.filter(ofChat(call))) Object.assign(chat, p);
        return { data: null, error: null };
    }
    return { data: null, error: null };
}

function client() {
    return makeFakeSupabase({ resolve });
}

// ---- Helpers over the recorded calls ----------------------------------------
const notesOf = (phone = PHONE) =>
    messages.filter((m) => m.role === 'system' && m.phone_number === phone).map((m) => m.content);
const followupsOf = (phone = PHONE) =>
    messages.filter((m) => m.role === 'assistant' && m.phone_number === phone && m.metadata?.source === 'ai_followup');
const CLAIM_RE = /^syn\.aifu\.[0-9a-f]{24}\.(\d)$/;

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    chats = [];
    messages = [];
    jobs = [];
    nextId = 1;
    readBarrier = null;
    orgs = { [ORG_A]: CONFIG };
    vi.mocked(listOrgsWithFeature).mockImplementation(
        async () => Object.entries(orgs).map(([orgId, config]) => ({ orgId, config })) as never,
    );
    vi.mocked(getOrgWhatsAppCreds).mockImplementation(async (orgId: string) => credsOf(orgId));
    // logSystemMessage writes a system row; a second note under the same
    // wamid hits the unique index (org_id, wa_message_id, role): 'duplicate'.
    noteMock.mockImplementation(async (orgId, phone, content, opts = {}) => {
        if (opts.waMessageId && messages.some((m) => m.org_id === orgId && m.role === 'system' && m.wa_message_id === opts.waMessageId)) {
            return { status: 'duplicate' };
        }
        addMessage({ org_id: orgId, phone_number: phone, role: 'system', content, wa_message_id: opts.waMessageId ?? null, metadata: null, created_at: new Date().toISOString() });
        return { status: 'stored' };
    });
    quotaMock.mockResolvedValue({ allowed: true, used: 1, refused: 0, limit: 300, firstRefusal: false });
    ragMock.mockResolvedValue({ message: 'Halo kak, masih tertarik dengan paket outbound-nya?', sources: [] });
    sendMock.mockImplementation(async () => ({ waMessageId: `wamid.fu-${nextId++}`, raw: {} }));
});
afterEach(() => {
    vi.useRealTimers();
});

describe('which orgs and chats', () => {
    it('flag off: no org listed, nothing is read, written or sent', async () => {
        orgs = {};
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:30:00');
        const fake = client();
        await maybeSendAiFollowups(fake.client);
        expect(listOrgsWithFeature).toHaveBeenCalledWith('ai_followups');
        expect(fake.calls).toHaveLength(0);
        expect(getOrgWhatsAppCreds).not.toHaveBeenCalled();
        expect(noteMock).not.toHaveBeenCalled();
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('an org with no steps reads nothing', async () => {
        orgs = { [ORG_A]: { handoff_after_last: true } };
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:30:00');
        const fake = client();
        await maybeSendAiFollowups(fake.client);
        expect(fake.calls).toHaveLength(0);
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('asks only for open leads with AI on and a customer message in the last 24 hours', async () => {
        at('2030-06-03T13:30:00');
        const fake = client();
        await maybeSendAiFollowups(fake.client);
        const candidates = fake.calls.find((c) => c.table === 'whatsapp_chats' && c.op === 'select');
        expect(candidates?.filters).toEqual(
            expect.arrayContaining([
                ['eq', 'org_id', ORG_A],
                ['eq', 'ai_enabled', true],
                ['eq', 'contact_type', 'lead'],
                ['or', 'lead_stage.is.null,lead_stage.in.(new,qualifying,quoted,scheduled)', undefined],
                ['gt', 'last_inbound_at', iso('2030-06-02T13:30:00')],
            ]),
        );
        expect(candidates?.limitN).toBe(200);
        // No candidate: the org's number is not even read.
        expect(getOrgWhatsAppCreds).not.toHaveBeenCalled();
    });
});

describe('step 1', () => {
    it('due: claimed once, written by the AI from the team prompt, sent from the org number and stored as an ai_followup row', async () => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        const fake = client();
        await maybeSendAiFollowups(fake.client);

        // The claim: a note that does not mark the chat answered, under the synthetic wamid of step 1.
        expect(noteMock).toHaveBeenCalledWith(ORG_A, PHONE, 'Follow-up AI ke-1 diproses.', {
            touchChat: false,
            waMessageId: expect.stringMatching(CLAIM_RE),
        });
        expect(noteMock.mock.calls[0][3]?.waMessageId).toMatch(/\.1$/);
        expect(quotaMock).toHaveBeenCalledWith(fake.client, ORG_A, 'ai_reply_day');
        // The conversation as the queue gives it, searched by the customer's last message.
        expect(ragMock).toHaveBeenCalledWith(
            'Halo, mau tanya paket outbound 50 orang',
            [
                { role: 'user', content: 'Halo, mau tanya paket outbound 50 orang' },
                { role: 'assistant', content: 'Siap kak, untuk 50 orang ada beberapa pilihan paket.' },
            ],
            PHONE,
            { orgId: ORG_A, followupInstruction: PROMPT_1 },
        );
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(sendMock).toHaveBeenCalledWith(credsOf(ORG_A), PHONE, 'Halo kak, masih tertarik dengan paket outbound-nya?');
        const [row] = followupsOf();
        expect(row).toMatchObject({
            org_id: ORG_A,
            role: 'assistant',
            content: 'Halo kak, masih tertarik dengan paket outbound-nya?',
            wa_message_id: expect.stringMatching(/^wamid\.fu-/),
            metadata: { source: 'ai_followup', step: 1 },
        });
        expect(chats[0]).toMatchObject({ last_message: 'Halo kak, masih tertarik dengan paket outbound-nya?', ai_enabled: true });
        // The anchor read and the model's history leave out other-number rows
        // and unprocessable placeholders, as the queue does.
        for (const s of fake.calls.filter((c) => c.table === 'whatsapp_messages' && c.op === 'select')) {
            expect(s.filters).toContainEqual(['is', 'metadata->>other_number', null]);
            expect(s.filters).toContainEqual(['is', 'metadata->>unprocessable', null]);
        }

        // The next tick finds step 1 decided and step 2 not due: nothing more.
        vi.clearAllMocks();
        at('2030-06-03T13:02:00');
        await maybeSendAiFollowups(client().client);
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('not yet due: nothing is claimed', async () => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:00:59');
        await maybeSendAiFollowups(client().client);
        expect(noteMock).not.toHaveBeenCalled();
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
        // Nothing due: the org's number is not read either.
        expect(getOrgWhatsAppCreds).not.toHaveBeenCalled();
    });

    it('the AI never answered the last customer message: no anchor, nothing', async () => {
        chats.push({ org_id: ORG_A, phone_number: PHONE, ai_enabled: true, contact_type: 'lead', lead_stage: null, last_inbound_at: iso('2030-06-03T10:00:00') });
        addMessage({ org_id: ORG_A, phone_number: PHONE, role: 'user', content: 'halo', wa_message_id: 'wamid.in', metadata: null, created_at: iso('2030-06-03T10:00:03') });
        at('2030-06-03T16:00:00');
        await maybeSendAiFollowups(client().client);
        expect(noteMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it.each([
        ['an operator reply', { role: 'assistant' as const, metadata: null }],
        ['a template or the Flow confirmation (assistant rows without a source)', { role: 'assistant' as const, metadata: { template: 'brief_acara' } }],
        ['a newer customer message', { role: 'user' as const, metadata: null }],
    ])('%s after the AI reply stops the sequence', async (_label, row) => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        addMessage({ org_id: ORG_A, phone_number: PHONE, content: 'Halo kak', wa_message_id: 'wamid.x', created_at: iso('2030-06-03T11:00:00'), ...row });
        at('2030-06-03T13:30:00');
        await maybeSendAiFollowups(client().client);
        expect(noteMock).not.toHaveBeenCalled();
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('an operator reply after step 1 stops step 2', async () => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        addMessage({ org_id: ORG_A, phone_number: PHONE, role: 'assistant', content: 'Halo, saya dari tim.', wa_message_id: 'wamid.op', metadata: null, created_at: iso('2030-06-03T14:00:00') });
        at('2030-06-03T19:41:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(followupsOf()).toHaveLength(1);
    });

    it('an anchor stored without a wamid gets claims keyed by its row id', async () => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00', { anchorWamid: null });
        seedChat(ORG_A, PHONE_2, '2030-06-03T10:00:00', '2030-06-03T10:01:00', { anchorWamid: null });
        at('2030-06-03T13:01:00');
        await maybeSendAiFollowups(client().client);
        const claims = noteMock.mock.calls.map((c) => c[3]?.waMessageId);
        expect(claims).toHaveLength(2);
        for (const claim of claims) expect(claim).toMatch(CLAIM_RE);
        expect(claims[0]).not.toBe(claims[1]);
        expect(sendMock).toHaveBeenCalledTimes(2);
    });
});

describe('at most once', () => {
    it('two overlapping ticks send exactly one message: the second claim is a duplicate', async () => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        readBarrier = { size: 2, waiting: [] }; // both ticks read before either claims
        await Promise.all([maybeSendAiFollowups(client().client), maybeSendAiFollowups(client().client)]);
        expect(noteMock).toHaveBeenCalledTimes(2);
        expect(noteMock.mock.calls[0][3]?.waMessageId).toBe(noteMock.mock.calls[1][3]?.waMessageId);
        expect(await noteMock.mock.results[1].value).toEqual({ status: 'duplicate' });
        expect(quotaMock).toHaveBeenCalledTimes(1);
        expect(ragMock).toHaveBeenCalledTimes(1);
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('a claim that could not be stored generates and sends nothing; the next tick claims again', async () => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        noteMock.mockResolvedValueOnce({ status: 'failed', error: new Error('db down') });
        await maybeSendAiFollowups(client().client);
        expect(quotaMock).not.toHaveBeenCalled();
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
        at('2030-06-03T13:02:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('at most 5 steps reach the model per tick, the rest go next tick', async () => {
        const phones = Array.from({ length: 7 }, (_, i) => `62000000020${i}`);
        for (const phone of phones) seedChat(ORG_A, phone, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        await maybeSendAiFollowups(client().client);
        expect(ragMock).toHaveBeenCalledTimes(5);
        expect(sendMock).toHaveBeenCalledTimes(5);
        at('2030-06-03T13:02:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(7);
        expect(new Set(sendMock.mock.calls.map((c) => c[1]))).toEqual(new Set(phones));
    });
});

describe('a claimed step that is not sent (never retried)', () => {
    beforeEach(() => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
    });

    it('quota refused: a note, no model call, no send', async () => {
        quotaMock.mockResolvedValue({ allowed: false, used: 300, refused: 1, limit: 300, firstRefusal: true });
        await maybeSendAiFollowups(client().client);
        expect(notesOf()).toEqual([
            'Follow-up AI ke-1 diproses.',
            'Follow-up AI ke-1 tidak dikirim: batas 300 balasan AI per hari untuk organisasi ini sudah tercapai.',
        ]);
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
        // Decided: the next tick does not try step 1 again.
        quotaMock.mockClear();
        at('2030-06-03T13:02:00');
        await maybeSendAiFollowups(client().client);
        expect(quotaMock).not.toHaveBeenCalled();
    });

    it.each(['SKIP', ' skip ', 'Skip.', '', '"SKIP"', '**SKIP**', 'SKIP - percakapan sudah selesai'])('the model answers %j: a note, nothing sent, no fallback text', async (answer) => {
        ragMock.mockResolvedValue({ message: answer, sources: [] });
        await maybeSendAiFollowups(client().client);
        expect(sendMock).not.toHaveBeenCalled();
        expect(notesOf()).toEqual([
            'Follow-up AI ke-1 diproses.',
            'Follow-up AI ke-1 tidak dikirim: AI menilai follow-up tidak cocok untuk percakapan ini.',
        ]);
        expect(handoffDone()).toBe(false);
    });

    it('the model call fails: a note, nothing sent, no retry', async () => {
        ragMock.mockRejectedValue(new Error('OpenAI 500'));
        await maybeSendAiFollowups(client().client);
        expect(sendMock).not.toHaveBeenCalled();
        expect(notesOf()).toContain('Follow-up AI ke-1 tidak dikirim: AI gagal membuat pesannya.');
        ragMock.mockClear();
        at('2030-06-03T13:02:00');
        await maybeSendAiFollowups(client().client);
        expect(ragMock).not.toHaveBeenCalled();
    });

    it.each([
        ['the customer wrote meanwhile', () => { chats[0].last_inbound_at = iso('2030-06-03T13:01:00'); }, 'pelanggan mengirim pesan baru'],
        ['an operator switched the AI off', () => { chats[0].ai_enabled = false; }, 'AI dimatikan untuk chat ini'],
        ['a queue job is waiting for this chat', () => { jobs.push({ org_id: ORG_A, phone_number: PHONE, status: 'pending' }); }, 'pesan pelanggan sedang diproses AI'],
        ['a queue job is being answered', () => { jobs.push({ org_id: ORG_A, phone_number: PHONE, status: 'processing' }); }, 'pesan pelanggan sedang diproses AI'],
    ])('re-check before sending, %s: aborted with a note', async (_label, change, reason) => {
        ragMock.mockImplementation(async () => {
            change();
            return { message: 'Halo kak?', sources: [] };
        });
        await maybeSendAiFollowups(client().client);
        expect(sendMock).not.toHaveBeenCalled();
        expect(notesOf()).toContain(`Follow-up AI ke-1 dibatalkan: ${reason}.`);
        expect(followupsOf()).toHaveLength(0);
    });

    it('a send error: a note, no history row, no retry, no ops event', async () => {
        sendMock.mockRejectedValue(Object.assign(new Error('Meta refused'), { code: 131047, title: 'Re-engagement message' }));
        await maybeSendAiFollowups(client().client);
        expect(notesOf()).toContain('Follow-up AI ke-1 gagal dikirim (Meta 131047 (Re-engagement message)).');
        expect(followupsOf()).toHaveLength(0);
        expect(recordOpsEvent).not.toHaveBeenCalled();
        sendMock.mockClear();
        at('2030-06-03T13:02:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('an invalid token: the team is alerted', async () => {
        sendMock.mockRejectedValue(Object.assign(new Error('Invalid OAuth access token'), { code: 190 }));
        const fake = client();
        await maybeSendAiFollowups(fake.client);
        expect(recordOpsEvent).toHaveBeenCalledWith(fake.client, 'whatsapp_token_invalid', {
            orgId: ORG_A,
            detail: 'saat mengirim follow-up AI',
        });
        expect(notesOf()).toContain('Follow-up AI ke-1 gagal dikirim (Meta 190).');
    });
});

const handoffDone = () => notesOf().includes(HANDOFF_MANUAL_MODE_NOTICE) || chats.some((c) => !c.ai_enabled);

describe('step 2 and the handoff', () => {
    it('step 2 is due delay_min after the AI reply (cumulative), then the AI is handed off', async () => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(1);
        expect(handoffDone()).toBe(false); // not after step 1

        at('2030-06-03T19:40:59'); // 580 min after 10:01 is 19:41
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(1);

        at('2030-06-03T19:41:00');
        await maybeSendAiFollowups(client().client);
        expect(ragMock).toHaveBeenLastCalledWith(expect.any(String), expect.any(Array), PHONE, {
            orgId: ORG_A,
            followupInstruction: PROMPT_2,
        });
        // The model sees its own step 1 in the conversation.
        expect(ragMock.mock.lastCall?.[1]).toContainEqual({ role: 'assistant', content: 'Halo kak, masih tertarik dengan paket outbound-nya?' });
        expect(followupsOf().map((r) => r.metadata)).toEqual([
            { source: 'ai_followup', step: 1 },
            { source: 'ai_followup', step: 2 },
        ]);
        expect(chats[0].ai_enabled).toBe(false);
        expect(noteMock).toHaveBeenLastCalledWith(ORG_A, PHONE, HANDOFF_MANUAL_MODE_NOTICE);

        // Done: nothing more, ever.
        vi.clearAllMocks();
        chats[0].ai_enabled = true;
        at('2030-06-03T21:00:00');
        await maybeSendAiFollowups(client().client);
        expect(noteMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('no handoff when handoff_after_last is off', async () => {
        orgs = { [ORG_A]: { ...CONFIG, handoff_after_last: false } };
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        await maybeSendAiFollowups(client().client);
        at('2030-06-03T19:41:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(2);
        expect(handoffDone()).toBe(false);
    });

    it('no handoff when the last step was not sent', async () => {
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        await maybeSendAiFollowups(client().client);
        ragMock.mockResolvedValue({ message: 'SKIP', sources: [] });
        at('2030-06-03T19:41:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(1);
        expect(handoffDone()).toBe(false);
    });

    it('a one-step config hands off after that step', async () => {
        orgs = { [ORG_A]: { steps: [{ delay_min: 180, prompt: PROMPT_1 }], handoff_after_last: true } };
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(1);
        expect(chats[0].ai_enabled).toBe(false);
    });
});

describe("Meta's 24-hour window and the send hours", () => {
    const ONE_STEP = (delay: number, sendHours: Config['send_hours'] = null): Config => ({
        steps: [{ delay_min: delay, prompt: PROMPT_1 }],
        send_hours: sendHours,
    });

    it('a step due within the 10-minute margin before the window ends is sent', async () => {
        orgs = { [ORG_A]: ONE_STEP(1380) };
        // Due 23:00 after 10:49 = 09:49 next day; the window ends 10:00 (cutoff 09:50).
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:49:00');
        at('2030-06-04T09:49:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('a step due inside the last 10 minutes of the window is skipped, with one note', async () => {
        orgs = { [ORG_A]: ONE_STEP(1380) };
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:51:00'); // due 09:51 > 09:50
        at('2030-06-03T11:00:00');
        await maybeSendAiFollowups(client().client);
        expect(notesOf()).toEqual(['Follow-up AI ke-1 dilewati: di luar jendela 24 jam WhatsApp.']);
        expect(noteMock.mock.calls[0][3]).toEqual({ touchChat: false, waMessageId: expect.stringMatching(/\.1$/) });
        at('2030-06-04T09:55:00');
        await maybeSendAiFollowups(client().client);
        expect(noteMock).toHaveBeenCalledTimes(1);
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('a step due after the send hours waits for the next morning', async () => {
        orgs = { [ORG_A]: ONE_STEP(180, { start: 8, end: 20 }) };
        seedChat(ORG_A, PHONE, '2030-06-03T18:59:00', '2030-06-03T19:00:00'); // due 22:00
        at('2030-06-03T22:00:00');
        await maybeSendAiFollowups(client().client);
        at('2030-06-04T07:59:59');
        await maybeSendAiFollowups(client().client);
        expect(noteMock).not.toHaveBeenCalled();
        at('2030-06-04T08:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('send hours left out of the config default to 08.00–20.00 WIB (D45)', async () => {
        orgs = { [ORG_A]: { steps: [{ delay_min: 180, prompt: PROMPT_1 }] } };
        seedChat(ORG_A, PHONE, '2030-06-03T18:59:00', '2030-06-03T19:00:00'); // due 22:00
        at('2030-06-03T22:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).not.toHaveBeenCalled();
        at('2030-06-04T08:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('a step due before the send hours waits until they open the same day', async () => {
        orgs = { [ORG_A]: ONE_STEP(180, { start: 8, end: 20 }) };
        seedChat(ORG_A, PHONE, '2030-06-03T01:59:00', '2030-06-03T02:00:00'); // due 05:00
        at('2030-06-03T05:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).not.toHaveBeenCalled();
        at('2030-06-03T08:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('the end hour is outside the send hours (start <= hour < end)', async () => {
        orgs = { [ORG_A]: ONE_STEP(180, { start: 8, end: 20 }) };
        seedChat(ORG_A, PHONE, '2030-06-03T16:59:00', '2030-06-03T17:00:00'); // due 20:00 sharp
        at('2030-06-03T20:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('a step due just before the send hours end, seen by a late tick, waits for the next morning', async () => {
        orgs = { [ORG_A]: ONE_STEP(180, { start: 8, end: 20 }) };
        seedChat(ORG_A, PHONE, '2030-06-03T16:59:00', '2030-06-03T16:59:30'); // due 19:59:30
        at('2030-06-03T20:00:05');
        await maybeSendAiFollowups(client().client);
        expect(noteMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
        // 08:00 is before the cutoff (16:49 the next day).
        at('2030-06-04T08:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('steps held back by the per-tick limit keep to the send hours', async () => {
        orgs = { [ORG_A]: ONE_STEP(180, { start: 8, end: 20 }) };
        const phones = Array.from({ length: 7 }, (_, i) => `62000000030${i}`);
        for (const phone of phones) seedChat(ORG_A, phone, '2030-06-03T16:58:00', '2030-06-03T16:59:00'); // due 19:59
        at('2030-06-03T19:59:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(5);
        at('2030-06-03T20:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(5);
        expect(noteMock).toHaveBeenCalledTimes(5); // the 5 claims only
        // 08:00 is before their cutoff (16:48 the next day).
        at('2030-06-04T08:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(7);
        expect(new Set(sendMock.mock.calls.map((c) => c[1]))).toEqual(new Set(phones));
    });

    it('a late tick after the cutoff skips a step that was due inside the window', async () => {
        orgs = { [ORG_A]: ONE_STEP(1380) };
        // Due 09:49 the next day (cutoff 09:50), but no tick ran until 09:55.
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:49:00');
        at('2030-06-04T09:55:00');
        await maybeSendAiFollowups(client().client);
        expect(notesOf()).toEqual(['Follow-up AI ke-1 dilewati: di luar jendela 24 jam WhatsApp.']);
        expect(ragMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('deferred past the window: skipped with a note naming the send hours', async () => {
        orgs = { [ORG_A]: ONE_STEP(780, { start: 8, end: 20 }) };
        // Due 20:01, next opening 08:00 the next day, after the cutoff (06:50).
        seedChat(ORG_A, PHONE, '2030-06-03T07:00:00', '2030-06-03T07:01:00');
        at('2030-06-03T07:02:00');
        await maybeSendAiFollowups(client().client);
        expect(notesOf()).toEqual(['Follow-up AI ke-1 dilewati: di luar jam kirim dan jendela 24 jam WhatsApp.']);
        at('2030-06-04T08:00:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('a step 1 deferred to the morning does not pull step 2 onto it: the gap between the delays is kept', async () => {
        // AI reply 19:00: step 1 due 22:00 -> 08:00; step 2 due 04:40 -> 08:00
        // as well, so it keeps its 400 minutes after step 1: 14:40.
        seedChat(ORG_A, PHONE, '2030-06-03T18:59:00', '2030-06-03T19:00:00');
        at('2030-06-04T08:00:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(1);
        at('2030-06-04T08:01:00');
        await maybeSendAiFollowups(client().client);
        at('2030-06-04T14:39:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(1);
        at('2030-06-04T14:40:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(2);
    });

    it('the gap is dropped when it would push step 2 past the window: step 2 keeps its cumulative due time', async () => {
        orgs = {
            [ORG_A]: {
                steps: [
                    { delay_min: 60, prompt: PROMPT_1 },
                    { delay_min: 1020, prompt: PROMPT_2 },
                ],
                send_hours: { start: 8, end: 20 },
            },
        };
        // AI reply 19:30: step 1 due 20:30 -> 08:00; step 2 due 12:30 (cumulative).
        // 960 minutes after step 1 would be 00:00 -> 08:00, after the cutoff (19:19).
        seedChat(ORG_A, PHONE, '2030-06-03T19:29:00', '2030-06-03T19:30:00');
        at('2030-06-04T08:00:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(1);
        at('2030-06-04T08:01:00');
        await maybeSendAiFollowups(client().client);
        at('2030-06-04T12:29:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(1);
        at('2030-06-04T12:30:00');
        await maybeSendAiFollowups(client().client);
        expect(followupsOf()).toHaveLength(2);
        expect(notesOf()).toEqual(['Follow-up AI ke-1 diproses.', 'Follow-up AI ke-2 diproses.']);
    });
});

describe('two orgs', () => {
    it("each org uses only its own config, prompt and number; an org without the feature (the default org) is never touched", async () => {
        orgs = {
            [ORG_A]: CONFIG,
            [ORG_B]: { steps: [{ delay_min: 60, prompt: 'Prompt org B' }], send_hours: null },
        };
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        seedChat(ORG_B, PHONE, '2030-06-03T12:00:00', '2030-06-03T12:01:00');
        // The default org has an unanswered AI reply too, but no ai_followups row.
        seedChat(DEFAULT_ORG, PHONE_2, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        at('2030-06-03T13:01:00');
        const fake = client();
        await maybeSendAiFollowups(fake.client);

        expect(ragMock).toHaveBeenCalledTimes(2);
        expect(ragMock).toHaveBeenCalledWith(expect.any(String), expect.any(Array), PHONE, { orgId: ORG_A, followupInstruction: PROMPT_1 });
        expect(ragMock).toHaveBeenCalledWith(expect.any(String), expect.any(Array), PHONE, { orgId: ORG_B, followupInstruction: 'Prompt org B' });
        expect(sendMock.mock.calls.map((c) => c[0])).toEqual([credsOf(ORG_A), credsOf(ORG_B)]);
        expect(getOrgWhatsAppCreds).not.toHaveBeenCalledWith(DEFAULT_ORG, expect.anything());
        expect(followupsOf(PHONE).map((r) => r.org_id)).toEqual([ORG_A, ORG_B]);
        // Every read and write named one of the two orgs; the default org's rows were never read.
        const orgFilters = fake.calls.map((c) => filterOf(c, 'eq', 'org_id') ?? (c.payload as { org_id?: string } | undefined)?.org_id);
        expect(orgFilters.every((o) => o === ORG_A || o === ORG_B)).toBe(true);
        expect(noteMock.mock.calls.every((c) => c[0] !== DEFAULT_ORG)).toBe(true);
        expect(followupsOf(PHONE_2)).toHaveLength(0);
    });

    it("one org's failure does not stop the other", async () => {
        orgs = { [ORG_A]: CONFIG, [ORG_B]: { steps: [{ delay_min: 60, prompt: 'Prompt org B' }] } };
        seedChat(ORG_A, PHONE, '2030-06-03T10:00:00', '2030-06-03T10:01:00');
        seedChat(ORG_B, PHONE, '2030-06-03T12:00:00', '2030-06-03T12:01:00');
        vi.mocked(getOrgWhatsAppCreds).mockImplementation(async (orgId: string) => {
            if (orgId === ORG_A) throw new Error('vault read failed');
            return credsOf(orgId);
        });
        at('2030-06-03T13:01:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(sendMock.mock.calls[0][0]).toEqual(credsOf(ORG_B));
        // Org A claimed nothing, so its step goes out on a later tick.
        expect(noteMock.mock.calls.map((c) => c[0])).toEqual([ORG_B]);
        vi.mocked(getOrgWhatsAppCreds).mockImplementation(async (orgId: string) => credsOf(orgId));
        at('2030-06-03T13:02:00');
        await maybeSendAiFollowups(client().client);
        expect(sendMock).toHaveBeenCalledTimes(2);
        expect(sendMock.mock.calls[1][0]).toEqual(credsOf(ORG_A));
    });
});
