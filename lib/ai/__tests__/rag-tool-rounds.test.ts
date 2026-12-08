import { describe, it, expect, vi, beforeEach } from 'vitest';

// generateRAGResponse keeps offering the tools after a round of tool calls, so
// the model can act on a result (check a slot, then book it; save the lead,
// then hand off). At most MAX_TOOL_ROUNDS rounds: the call after the last one
// offers no tools and must be the reply. A call repeated with the same
// arguments is not executed a second time. Fake ids.

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PHONE = '620000000102';
const SLOT = '{"meeting_at":"2030-06-04T14:00:00+07:00"}';

const h = vi.hoisted(() => ({
    create: vi.fn(),
    checkMeetingAvailability: vi.fn(async () => JSON.stringify({ available: true })),
    scheduleMeeting: vi.fn(async () => JSON.stringify({ ok: true, join_url: 'https://zoom.us/j/1' })),
    handoffToHuman: vi.fn(async () => JSON.stringify({ ok: true })),
}));

vi.mock('openai', () => ({
    default: class {
        embeddings = { create: async () => ({ data: [{ embedding: [0.1] }] }) };
        chat = { completions: { create: h.create } };
    },
}));
vi.mock('@/lib/supabase/service', () => ({
    createServiceOrServerClient: async () => ({ rpc: async () => ({ data: [], error: null }) }),
}));
vi.mock('@/lib/settings/org-features', () => {
    const off = { enabled: false, config: null };
    return {
        getOrgFeatures: async () => ({
            email: off,
            proposals: off,
            meetings: { enabled: true, config: {} },
            zoom: off,
            digest: off,
            ai_followups: off,
        }),
    };
});
vi.mock('@/lib/ai/tools', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/ai/tools')>()),
    checkMeetingAvailability: h.checkMeetingAvailability,
    scheduleMeeting: h.scheduleMeeting,
    handoffToHuman: h.handoffToHuman,
}));
vi.mock('@/lib/settings/business-profile', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/business-profile')>();
    return { ...actual, getBusinessProfile: async () => ({ ...actual.GENERIC_BUSINESS_PROFILE }) };
});
vi.mock('@/lib/ai/system-message', () => ({ getActiveSystemMessage: async () => 'PERSONA' }));
vi.mock('@/lib/settings/app-settings', () => ({ getOpenAIApiKey: async () => 'palsu' }));

import { generateRAGResponse, MAX_TOOL_ROUNDS } from '@/lib/ai/rag';

type Message = { role: string; content: string | null; tool_call_id?: string };
type Params = { tools?: unknown[]; messages: Message[] };
const params = (i: number) => h.create.mock.calls[i][0] as Params;

const calls = (...list: Array<[id: string, name: string, args: string]>) => ({
    choices: [
        {
            message: {
                role: 'assistant',
                content: null,
                tool_calls: list.map(([id, name, args]) => ({ id, type: 'function', function: { name, arguments: args } })),
            },
        },
    ],
});
const reply = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });

beforeEach(() => {
    h.create.mockReset();
    h.checkMeetingAvailability.mockClear();
    h.scheduleMeeting.mockClear();
    h.handoffToHuman.mockClear();
});

describe('tool rounds', () => {
    it('the model can act on a tool result: check the slot, then book it, then reply', async () => {
        h.create
            .mockResolvedValueOnce(calls(['c1', 'check_meeting_availability', SLOT]))
            .mockResolvedValueOnce(calls(['c2', 'schedule_meeting', SLOT]))
            .mockResolvedValueOnce(reply('Meeting sudah dijadwalkan kak.'));

        const res = await generateRAGResponse('ya, setuju', [], PHONE, { orgId: ORG });

        expect(res.message).toBe('Meeting sudah dijadwalkan kak.');
        expect(h.checkMeetingAvailability).toHaveBeenCalledTimes(1);
        expect(h.scheduleMeeting).toHaveBeenCalledTimes(1);
        expect(h.create).toHaveBeenCalledTimes(3);
        // The second request carries the first round's result and still offers the tools.
        expect(params(1).tools).toBeDefined();
        expect(params(2).messages.filter((m) => m.role === 'tool').map((m) => m.tool_call_id)).toEqual(['c1', 'c2']);
    });

    it('the request after the last round offers no tools', async () => {
        expect(MAX_TOOL_ROUNDS).toBe(3);
        h.create
            .mockResolvedValueOnce(calls(['c1', 'check_meeting_availability', '{"meeting_at":"2030-06-04T10:00:00+07:00"}']))
            .mockResolvedValueOnce(calls(['c2', 'check_meeting_availability', '{"meeting_at":"2030-06-04T11:00:00+07:00"}']))
            .mockResolvedValueOnce(calls(['c3', 'check_meeting_availability', '{"meeting_at":"2030-06-04T13:00:00+07:00"}']))
            .mockResolvedValueOnce(reply('Jam 13.00 tersedia kak.'));

        const res = await generateRAGResponse('bisa meeting kapan?', [], PHONE, { orgId: ORG });

        expect(res.message).toBe('Jam 13.00 tersedia kak.');
        expect(h.checkMeetingAvailability).toHaveBeenCalledTimes(3);
        expect(h.create).toHaveBeenCalledTimes(4);
        expect([0, 1, 2].every((i) => Array.isArray(params(i).tools))).toBe(true);
        expect(params(3)).not.toHaveProperty('tools');
        expect(params(3)).not.toHaveProperty('tool_choice');
    });

    it('a call repeated with the same arguments is answered from the first result, not executed again', async () => {
        const args = '{"reason":"customer minta bicara dengan tim"}';
        h.create
            .mockResolvedValueOnce(calls(['c1', 'handoff_to_human', args]))
            .mockResolvedValueOnce(calls(['c2', 'handoff_to_human', args]))
            .mockResolvedValueOnce(reply('Tim kami akan menghubungi kakak.'));

        const res = await generateRAGResponse('mau bicara dengan orangnya', [], PHONE, { orgId: ORG });

        expect(h.handoffToHuman).toHaveBeenCalledTimes(1);
        expect(res.disableAi).toBe(true);
        const results = params(2).messages.filter((m) => m.role === 'tool');
        expect(results.map((m) => m.tool_call_id)).toEqual(['c1', 'c2']);
        expect(results[1].content).toBe(results[0].content);
    });
});
