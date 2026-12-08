import { describe, it, expect, vi, beforeEach } from 'vitest';

// A message that is not about the business ("orang iseng", owner decision
// 2026-12-08) is reported by the model with off_topic. The tool and its
// instruction are there only when the caller passes a count of earlier short
// answers (the queue does, for a contact that has not moved in the pipeline).
// Under MAX_OFF_TOPIC_REPLIES the model is told to answer with one short
// sentence and the reply comes back as offTopic 'reply'. From that count on
// nothing is sent: offTopic 'silent', an empty message and no further model
// call. The model first has to say which ordinary kind of message it is: any
// of them means the call is refused and the message gets a normal answer.
// Fake ids.

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PHONE = '620000000104';

const h = vi.hoisted(() => ({ create: vi.fn() }));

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
vi.mock('@/lib/settings/business-profile', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/business-profile')>();
    return { ...actual, getBusinessProfile: async () => ({ ...actual.GENERIC_BUSINESS_PROFILE }) };
});
vi.mock('@/lib/ai/system-message', () => ({ getActiveSystemMessage: async () => 'PERSONA' }));
vi.mock('@/lib/settings/app-settings', () => ({ getOpenAIApiKey: async () => 'palsu' }));

import { generateRAGResponse } from '@/lib/ai/rag';
import { MAX_OFF_TOPIC_REPLIES, OFF_TOPIC_KINDS, ORDINARY_MESSAGE_KINDS } from '@/lib/ai/guardrails';

type Message = { role: string; content: string | null };
type Tool = { function: { name: string; parameters: { properties: Record<string, { enum?: string[] }>; required: string[] } } };
type Params = { tools?: Tool[]; messages: Message[] };
const params = (i: number) => h.create.mock.calls[i][0] as Params;
const toolNames = (i: number) => (params(i).tools ?? []).map((t) => t.function.name);
const system = (i: number) => params(i).messages.find((m) => m.role === 'system')!.content!;
const toolResults = (i: number) =>
    params(i)
        .messages.filter((m) => m.role === 'tool')
        .map((m) => JSON.parse(m.content ?? '{}') as Record<string, unknown>);

const offTopicCall = (args: { ordinary: string; kind: string }) => ({
    choices: [
        {
            message: {
                role: 'assistant',
                content: null,
                tool_calls: [{ id: 'c1', type: 'function', function: { name: 'off_topic', arguments: JSON.stringify(args) } }],
            },
        },
    ],
});
const offTopic = (kind: string) => offTopicCall({ ordinary: 'none_of_these', kind });
const reply = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });

beforeEach(() => {
    h.create.mockReset();
});

describe('off_topic', () => {
    it('under the limit the model is told to answer briefly, and the reply comes back as a short answer', async () => {
        h.create.mockResolvedValueOnce(offTopic('asks_for_money_or_favour')).mockResolvedValueOnce(reply('Maaf ya kak, di sini kami bantu soal layanan.'));

        const res = await generateRAGResponse('minta uang dong', [], PHONE, { orgId: ORG, offTopicReplies: MAX_OFF_TOPIC_REPLIES - 1 });

        expect(res.message).toBe('Maaf ya kak, di sini kami bantu soal layanan.');
        expect(res.offTopic).toBe('reply');
        expect(res.disableAi).toBeUndefined();
        expect(toolResults(1)).toEqual([{ ok: true, next: expect.stringMatching(/ONE short, friendly sentence.*services/) }]);
    });

    it('a link or file gets the sentence that says it cannot be opened', async () => {
        h.create.mockResolvedValueOnce(offTopic('unrequested_link_or_media')).mockResolvedValueOnce(reply('Saya belum bisa membuka tautannya kak.'));

        const res = await generateRAGResponse('https://contoh.test/x', [], PHONE, { orgId: ORG, offTopicReplies: 0 });

        expect(res.offTopic).toBe('reply');
        expect(toolResults(1)).toEqual([{ ok: true, next: expect.stringContaining('you cannot open links or files here') }]);
    });

    it('at the limit nothing is sent, and the model is not called again', async () => {
        h.create.mockResolvedValueOnce(offTopic('idle_chat_or_teasing'));

        const res = await generateRAGResponse('temenin ngobrol dong', [], PHONE, { orgId: ORG, offTopicReplies: MAX_OFF_TOPIC_REPLIES });

        expect(res).toEqual({ message: '', sources: [], offTopic: 'silent' });
        expect(h.create).toHaveBeenCalledTimes(1);
    });

    it('a call that names an ordinary kind of message is refused, also at the limit: the message gets a normal answer', async () => {
        for (const ordinary of ORDINARY_MESSAGE_KINDS.filter((kind) => kind !== 'none_of_these')) {
            h.create.mockReset();
            h.create
                .mockResolvedValueOnce(offTopicCall({ ordinary, kind: 'idle_chat_or_teasing' }))
                .mockResolvedValueOnce(reply('Sama-sama kak, kabari saja ya.'));

            const res = await generateRAGResponse('oke makasih kak', [], PHONE, { orgId: ORG, offTopicReplies: MAX_OFF_TOPIC_REPLIES });

            expect(res.message).toBe('Sama-sama kak, kabari saja ya.');
            expect(res.offTopic).toBeUndefined();
            expect(toolResults(1)).toEqual([expect.objectContaining({ ok: false, off_topic: false })]);
        }
    });

    it('a call without one of the off-topic kinds is refused', async () => {
        h.create.mockResolvedValueOnce(offTopicCall({ ordinary: 'none_of_these', kind: 'boring' })).mockResolvedValueOnce(reply('Halo kak'));

        const res = await generateRAGResponse('halo', [], PHONE, { orgId: ORG, offTopicReplies: 0 });

        expect(res.offTopic).toBeUndefined();
        expect(toolResults(1)).toEqual([expect.objectContaining({ ok: false, off_topic: false })]);
    });

    it('with a count from the caller the tool and its instruction are there', async () => {
        h.create.mockResolvedValueOnce(reply('Halo kak'));

        const res = await generateRAGResponse('halo', [], PHONE, { orgId: ORG, offTopicReplies: 0 });

        expect(res.offTopic).toBeUndefined();
        const tool = params(0).tools!.find((t) => t.function.name === 'off_topic')!;
        // The ordinary kinds come first, so the model rules them out before it names an off-topic kind.
        expect(Object.keys(tool.function.parameters.properties)).toEqual(['ordinary', 'kind']);
        expect(tool.function.parameters.required).toEqual(['ordinary', 'kind']);
        expect(tool.function.parameters.properties.ordinary.enum).toEqual([...ORDINARY_MESSAGE_KINDS]);
        expect(tool.function.parameters.properties.kind.enum).toEqual([...OFF_TOPIC_KINDS]);
        expect(system(0)).toContain('• off_topic');
    });

    it('without a count (a contact the rule does not cover) there is no tool and no instruction, and a stray call is refused', async () => {
        h.create.mockResolvedValueOnce(offTopic('meaningless_text')).mockResolvedValueOnce(reply('Halo kak'));

        const res = await generateRAGResponse('asdf', [], PHONE, { orgId: ORG });

        expect(toolNames(0)).not.toContain('off_topic');
        expect(system(0)).not.toContain('off_topic');
        expect(res.offTopic).toBeUndefined();
        expect(res.message).toBe('Halo kak');
        expect(toolResults(1)).toEqual([expect.objectContaining({ ok: false })]);
    });

    it('web chat (no contact) and a follow-up turn never get the tool, whatever the count', async () => {
        h.create.mockResolvedValue(reply('Halo kak'));

        await generateRAGResponse('asdf', [], undefined, { orgId: ORG, offTopicReplies: 0 });
        await generateRAGResponse('asdf', [], PHONE, { orgId: ORG, offTopicReplies: 0, followupInstruction: 'Sapa lagi.' });

        expect(toolNames(0)).not.toContain('off_topic');
        expect(system(0)).not.toContain('off_topic');
        expect(params(1).tools).toBeUndefined();
        expect(system(1)).not.toContain('off_topic');
    });
});
