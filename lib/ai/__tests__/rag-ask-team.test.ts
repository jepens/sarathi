import { describe, it, expect, vi, beforeEach } from 'vitest';

// A question the Knowledge Base does not answer goes to the team with ask_team
// (owner decision 2026-12-08), not to a hand-off: the reply carries the
// question for the caller to note in the chat, and automatic replies stay on
// (no disableAi). The model first has to quote the passage of the context that
// answers the question (context_answer): a quote means the answer is there, so
// the call is refused and the team is not asked. The tool is only on offer
// with a contact. Fake ids.

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PHONE = '620000000103';

const h = vi.hoisted(() => ({
    create: vi.fn(),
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
        getOrgFeatures: async () => ({ email: off, proposals: off, meetings: off, zoom: off, digest: off, ai_followups: off }),
    };
});
vi.mock('@/lib/ai/tools', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/ai/tools')>()),
    handoffToHuman: h.handoffToHuman,
}));
vi.mock('@/lib/settings/business-profile', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/business-profile')>();
    return { ...actual, getBusinessProfile: async () => ({ ...actual.GENERIC_BUSINESS_PROFILE }) };
});
vi.mock('@/lib/ai/system-message', () => ({ getActiveSystemMessage: async () => 'PERSONA' }));
vi.mock('@/lib/settings/app-settings', () => ({ getOpenAIApiKey: async () => 'palsu' }));

import { generateRAGResponse } from '@/lib/ai/rag';
import { MAX_TEAM_QUESTION_CHARS } from '@/lib/ai/guardrails';

type Message = { role: string; content: string | null; tool_call_id?: string };
type Tool = { function: { name: string; description: string } };
type Params = { tools?: Tool[]; messages: Message[] };
const params = (i: number) => h.create.mock.calls[i][0] as Params;
const toolResults = (i: number) =>
    params(i)
        .messages.filter((m) => m.role === 'tool')
        .map((m) => JSON.parse(m.content ?? '{}') as Record<string, unknown>);

const askTeamCalls = (calls: Array<{ context_answer: string; question: string }>) => ({
    choices: [
        {
            message: {
                role: 'assistant',
                content: null,
                tool_calls: calls.map((args, i) => ({
                    id: `c${i + 1}`,
                    type: 'function',
                    function: { name: 'ask_team', arguments: JSON.stringify(args) },
                })),
            },
        },
    ],
});
/** ask_team calls that found nothing in the context. */
const askTeam = (...questions: string[]) => askTeamCalls(questions.map((question) => ({ context_answer: 'NONE', question })));
const reply = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });

beforeEach(() => {
    h.create.mockReset();
    h.handoffToHuman.mockClear();
});

describe('ask_team', () => {
    it('the question comes back for the caller to note, as one line, and the AI stays on', async () => {
        h.create
            .mockResolvedValueOnce(askTeam('  Berapa biaya sewa helikopter\nuntuk dokumentasi udara? '))
            .mockResolvedValueOnce(reply('Saya tanyakan ke tim dulu ya kak.'));

        const res = await generateRAGResponse('sewa helikopter berapa?', [], PHONE, { orgId: ORG });

        expect(res.message).toBe('Saya tanyakan ke tim dulu ya kak.');
        expect(res.teamQuestions).toEqual(['Berapa biaya sewa helikopter untuk dokumentasi udara?']);
        expect(res.disableAi).toBeUndefined();
        expect(h.handoffToHuman).not.toHaveBeenCalled();
        expect(toolResults(1)).toEqual([expect.objectContaining({ ok: true, ai_auto_reply: 'stays_on' })]);
    });

    it('a repeated question is passed on once, and a long one is capped', async () => {
        const long = 'x'.repeat(MAX_TEAM_QUESTION_CHARS + 50);
        h.create
            .mockResolvedValueOnce(askTeam('Bisa bayar pakai kartu kredit?', 'Bisa bayar  pakai kartu kredit?', long))
            .mockResolvedValueOnce(reply('Saya tanyakan ke tim dulu ya kak.'));

        const res = await generateRAGResponse('bisa kartu kredit?', [], PHONE, { orgId: ORG });

        expect(res.teamQuestions).toEqual(['Bisa bayar pakai kartu kredit?', 'x'.repeat(MAX_TEAM_QUESTION_CHARS)]);
    });

    it('a call that quotes the answer from the context is refused: the team is not asked', async () => {
        h.create
            .mockResolvedValueOnce(
                askTeamCalls([{ context_answer: 'Booking & DP — bayar DP [30% saat kesepakatan]', question: 'Berapa persen DP-nya?' }]),
            )
            .mockResolvedValueOnce(reply('DP-nya 30% saat kesepakatan ya kak.'));

        const res = await generateRAGResponse('DP berapa persen?', [], PHONE, { orgId: ORG });

        expect(res.teamQuestions).toBeUndefined();
        expect(toolResults(1)).toEqual([expect.objectContaining({ ok: false, asked_team: false })]);
        // The tools are still on offer, so the model can ask about a part the context does not cover.
        expect(params(1).tools!.map((t) => t.function.name)).toContain('ask_team');
    });

    it('an empty question is refused and nothing is passed on', async () => {
        h.create.mockResolvedValueOnce(askTeam('   ')).mockResolvedValueOnce(reply('Boleh diulang pertanyaannya kak?'));

        const res = await generateRAGResponse('?', [], PHONE, { orgId: ORG });

        expect(res.teamQuestions).toBeUndefined();
        expect(toolResults(1)).toEqual([expect.objectContaining({ ok: false })]);
    });

    it('without a contact (web chat) the tool is not on offer, and a stray call is refused', async () => {
        h.create.mockResolvedValueOnce(askTeam('Berapa biaya sewa helikopter?')).mockResolvedValueOnce(reply('Maaf kak.'));

        const res = await generateRAGResponse('sewa helikopter berapa?', [], undefined, { orgId: ORG });

        expect(params(0).tools!.map((t) => t.function.name)).not.toContain('ask_team');
        expect(res.teamQuestions).toBeUndefined();
        expect(toolResults(1)).toEqual([expect.objectContaining({ ok: false })]);
    });

    it('the prompt sends an unanswerable question to ask_team, not to a hand-off', async () => {
        h.create.mockResolvedValueOnce(reply('Halo kak'));

        await generateRAGResponse('halo', [], PHONE, { orgId: ORG });

        const tools = params(0).tools!;
        expect(tools.map((t) => t.function.name)).toEqual(expect.arrayContaining(['ask_team', 'handoff_to_human']));
        const handoff = tools.find((t) => t.function.name === 'handoff_to_human')!.function.description;
        expect(handoff).toContain('use ask_team');
        expect(handoff).not.toMatch(/technical questions/i);
        const askTeamTool = tools.find((t) => t.function.name === 'ask_team') as unknown as {
            function: { parameters: { properties: Record<string, unknown>; required: string[] } };
        };
        // The quote comes before the question, so the model looks before it asks.
        expect(Object.keys(askTeamTool.function.parameters.properties)).toEqual(['context_answer', 'question']);
        expect(askTeamTool.function.parameters.required).toEqual(['context_answer', 'question']);
        const system = params(0).messages.find((m) => m.role === 'system')!.content!;
        expect(system).toContain('• ask_team');
        expect(system).toContain('is not a reason to hand off (use ask_team). After this tool runs');
    });
});
