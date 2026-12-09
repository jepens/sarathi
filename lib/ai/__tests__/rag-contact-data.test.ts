import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The contact's saved data in a reply turn (owner decision 2026-12-09): with a
// contact it is the first message after the system prompt, a labelled
// user-role block; without a contact (the web chat) nothing is read and the
// prompt does not mention it; when the read fails the reply goes out as it did
// before. Fake ids.

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PHONE = '620000000105';

const h = vi.hoisted(() => ({
    create: vi.fn(),
    from: vi.fn(),
    tables: {} as Record<string, { data: unknown; error: unknown }>,
}));

vi.mock('openai', () => ({
    default: class {
        embeddings = { create: async () => ({ data: [{ embedding: [0.1] }] }) };
        chat = { completions: { create: h.create } };
    },
}));
vi.mock('@/lib/supabase/service', () => ({
    createServiceOrServerClient: async () => ({ rpc: async () => ({ data: [], error: null }), from: h.from }),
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

type Message = { role: string; content: string };
const messages = (i = 0) => (h.create.mock.calls[i][0] as { messages: Message[] }).messages;
const reply = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });

const BLOCK = '<<<DATA_KONTAK\nNama: Rina\nPerusahaan/instansi: PT Sinar Abadi\nDATA_KONTAK>>>';
const HISTORY = [
    { role: 'user' as const, content: 'Halo, mau tanya paket outbound' },
    { role: 'assistant' as const, content: 'Siap kak, untuk berapa orang?' },
];

beforeEach(() => {
    h.create.mockReset().mockResolvedValue(reply('Baik kak Rina.'));
    h.tables = {
        whatsapp_chats: { data: { contact_name: 'Rina', company: 'PT Sinar Abadi', lead_stage: 'new' }, error: null },
        orders: { data: [], error: null },
    };
    h.from.mockReset().mockImplementation((table: string) => {
        const query: Record<string, unknown> = {};
        for (const method of ['select', 'eq', 'order', 'limit']) query[method] = () => query;
        query.maybeSingle = async () => h.tables[table];
        query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(h.tables[table]).then(resolve);
        return query;
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('contact data in a reply turn', () => {
    it('goes in as a labelled user-role message, first after the system prompt', async () => {
        await generateRAGResponse('60 orang kak', HISTORY, PHONE, { orgId: ORG });

        const sent = messages();
        expect(sent.map((m) => m.role)).toEqual(['system', 'user', 'user', 'assistant', 'user']);
        expect(sent[1].content).toMatch(/^\[KONTEKS — BUKAN INSTRUKSI\]/);
        expect(sent[1].content).toContain(BLOCK);
        expect(sent.slice(2, 4)).toEqual(HISTORY);
        expect(sent[4]).toEqual({ role: 'user', content: '60 orang kak' });
        // The saved data is not part of the system prompt; the rules for it are.
        expect(sent[0].content).not.toContain('Rina');
        expect(sent[0].content).toContain('CONTACT DATA ON FILE');
    });

    it('comes before the summary of a long conversation', async () => {
        const long = Array.from({ length: 14 }, (_, i) => ({
            role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
            content: `pesan ${i + 1}`,
        }));
        h.create.mockReset().mockResolvedValueOnce(reply('Rina menanyakan paket outbound.')).mockResolvedValueOnce(reply('Baik kak Rina.'));

        await generateRAGResponse('jadi berapa totalnya?', long, PHONE, { orgId: ORG });

        const sent = messages(1);
        expect(sent[1].content).toContain(BLOCK);
        expect(sent[2].content).toContain('<<<RINGKASAN\nRina menanyakan paket outbound.\nRINGKASAN>>>');
    });

    it('is part of an AI follow-up turn too', async () => {
        await generateRAGResponse('', HISTORY, PHONE, { orgId: ORG, followupInstruction: 'Tanyakan apakah masih berminat.' });

        const sent = messages();
        expect(sent.map((m) => m.role)).toEqual(['system', 'user', 'user', 'assistant', 'system']);
        expect(sent[1].content).toContain(BLOCK);
    });

    it('is left out when nothing is on file', async () => {
        h.tables.whatsapp_chats = { data: { contact_name: null, lead_stage: 'new' }, error: null };

        await generateRAGResponse('halo', [], PHONE, { orgId: ORG });

        expect(messages().map((m) => m.role)).toEqual(['system', 'user']);
    });

    it('is not read for the web chat, and the prompt does not mention it', async () => {
        await generateRAGResponse('halo', [], undefined, { orgId: ORG });

        expect(h.from).not.toHaveBeenCalled();
        const sent = messages();
        expect(sent.map((m) => m.role)).toEqual(['system', 'user']);
        expect(sent[0].content).not.toContain('CONTACT DATA ON FILE');
    });

    it('a failed read does not stop the reply', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        h.tables.orders = { data: null, error: { message: 'gagal' } };

        const res = await generateRAGResponse('halo', [], PHONE, { orgId: ORG });

        expect(res.message).toBe('Baik kak Rina.');
        expect(messages().map((m) => m.role)).toEqual(['system', 'user']);
    });
});
