import { describe, it, expect, vi, beforeEach } from 'vitest';

// The AI follow-up mode of generateRAGResponse (D41, lib/followup/ai-followup.ts):
// no tools, the conversation as given, and a trailing system message (the
// follow-up frame plus the team's step prompt) instead of a customer message.
// Without the option the normal reply is unchanged: same messages, same tools,
// same parameters. Fake ids.

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PHONE = '620000000101';
const PROMPT = 'Tanyakan apakah kakak masih tertarik dengan paketnya.';

const h = vi.hoisted(() => ({
    create: vi.fn(),
    embed: vi.fn(async () => ({ data: [{ embedding: [0.1] }] })),
    rpc: vi.fn(async () => ({ data: [], error: null })),
}));

vi.mock('openai', () => ({
    default: class {
        embeddings = { create: h.embed };
        chat = { completions: { create: h.create } };
    },
}));
vi.mock('@/lib/supabase/service', () => ({ createServiceOrServerClient: async () => ({ rpc: h.rpc }) }));
vi.mock('@/lib/settings/org-features', () => {
    const off = { enabled: false, config: null };
    return {
        getOrgFeatures: vi.fn(async () => ({
            email: off,
            proposals: off,
            meetings: { enabled: true, config: {} },
            zoom: off,
            digest: off,
            ai_followups: { enabled: true, config: {} },
        })),
    };
});
vi.mock('@/lib/settings/business-profile', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/business-profile')>();
    return { ...actual, getBusinessProfile: async () => ({ ...actual.GENERIC_BUSINESS_PROFILE }) };
});
vi.mock('@/lib/ai/system-message', () => ({ getActiveSystemMessage: async () => 'PERSONA' }));
vi.mock('@/lib/settings/app-settings', () => ({ getOpenAIApiKey: async () => 'palsu' }));

import { generateRAGResponse } from '@/lib/ai/rag';

type Params = Record<string, unknown> & { messages: Array<{ role: string; content: string }> };
const params = (i = 0) => h.create.mock.calls[i][0] as Params;

const HISTORY = [
    { role: 'user' as const, content: 'Halo, mau tanya paket outbound 50 orang' },
    { role: 'assistant' as const, content: 'Siap kak, untuk 50 orang ada beberapa pilihan paket.' },
];

beforeEach(() => {
    h.create.mockReset().mockResolvedValue({ choices: [{ message: { role: 'assistant', content: 'Halo kak, masih tertarik?' } }] });
    h.embed.mockClear();
    h.rpc.mockClear();
});

describe('follow-up mode', () => {
    it('offers no tools and ends with the follow-up frame and the team prompt as a system message', async () => {
        const res = await generateRAGResponse(HISTORY[0].content, HISTORY, PHONE, { orgId: ORG, followupInstruction: PROMPT });
        expect(res.message).toBe('Halo kak, masih tertarik?');
        expect(h.create).toHaveBeenCalledTimes(1);
        const p = params();
        expect(Object.keys(p)).toEqual(['model', 'messages', 'temperature', 'reasoning_effort']);
        expect(p).not.toHaveProperty('tools');
        expect(p).not.toHaveProperty('tool_choice');

        // The org's system prompt, the conversation as given, then the frame.
        expect(p.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'system']);
        expect(p.messages.slice(1, 3)).toEqual(HISTORY);
        const frame = p.messages[3].content;
        expect(frame).toContain('AI FOLLOW-UP');
        expect(frame).toContain('never claim or imply that you are a human');
        expect(frame).toContain('reply with exactly\nSKIP and nothing else');
        expect(frame.endsWith(`Team's instruction:\n${PROMPT}`)).toBe(true);
        // The retrieval query is not sent as a customer message.
        expect(p.messages.filter((m) => m.role === 'user')).toHaveLength(1);

        // Retrieval searches by the customer's last message, in the org.
        expect(h.embed).toHaveBeenCalledWith({ model: 'text-embedding-3-small', input: HISTORY[0].content });
        expect(h.rpc).toHaveBeenCalledWith('match_documents', expect.objectContaining({ filter_org_id: ORG }));
    });

    it('the same system prompt as the normal reply', async () => {
        vi.useFakeTimers({ toFake: ['Date'] }); // the prompt names the current minute
        vi.setSystemTime(new Date('2030-06-03T13:01:00+07:00'));
        try {
            await generateRAGResponse(HISTORY[0].content, HISTORY, PHONE, { orgId: ORG, followupInstruction: PROMPT });
            await generateRAGResponse('masih ada?', HISTORY, PHONE, { orgId: ORG });
        } finally {
            vi.useRealTimers();
        }
        expect(params(0).messages[0]).toEqual(params(1).messages[0]);
    });

    it('without a customer message to search by, nothing is retrieved', async () => {
        await generateRAGResponse('  ', [HISTORY[1]], PHONE, { orgId: ORG, followupInstruction: PROMPT });
        expect(h.embed).not.toHaveBeenCalled();
        expect(h.rpc).not.toHaveBeenCalled();
        expect(params().messages[0].content).toContain('Tidak ada informasi produk atau dokumen yang relevan ditemukan.');
        expect(params().messages.map((m) => m.role)).toEqual(['system', 'assistant', 'system']);
    });

    it('an empty answer stays empty: no apology fallback', async () => {
        h.create.mockResolvedValue({ choices: [{ message: { role: 'assistant', content: null } }] });
        const res = await generateRAGResponse(HISTORY[0].content, HISTORY, PHONE, { orgId: ORG, followupInstruction: PROMPT });
        expect(res.message).toBe('');
        expect(res.disableAi).toBeUndefined();
    });
});

describe('the normal reply is unchanged without the option', () => {
    it('same parameters: the tools with tool_choice auto, the customer message last', async () => {
        await generateRAGResponse('masih ada?', HISTORY, PHONE, { orgId: ORG });
        const p = params();
        expect(Object.keys(p)).toEqual(['model', 'messages', 'temperature', 'reasoning_effort', 'tools', 'tool_choice']);
        expect(p.model).toBe('gpt-6-luna');
        expect(p.temperature).toBe(0.3);
        // Without it the API refuses function tools for this model.
        expect(p.reasoning_effort).toBe('none');
        expect(p.tool_choice).toBe('auto');
        expect((p.tools as Array<{ function: { name: string } }>).map((t) => t.function.name)).toEqual(
            expect.arrayContaining(['save_lead_info', 'handoff_to_human', 'create_order', 'schedule_meeting']),
        );
        expect(p.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
        expect(p.messages[3]).toEqual({ role: 'user', content: 'masih ada?' });
        expect(p.messages[0].content).not.toContain('AI FOLLOW-UP');
        expect(h.embed).toHaveBeenCalledWith({ model: 'text-embedding-3-small', input: 'masih ada?' });
        expect(h.rpc).toHaveBeenCalledTimes(2);
    });

    it('an empty answer still gets the apology', async () => {
        h.create.mockResolvedValue({ choices: [{ message: { role: 'assistant', content: null } }] });
        const res = await generateRAGResponse('masih ada?', HISTORY, PHONE, { orgId: ORG });
        expect(res.message).toBe('Maaf, saya tidak dapat memproses permintaan Anda saat ini.');
    });
});
