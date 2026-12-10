import { describe, it, expect, vi, beforeEach } from 'vitest';

// /api/knowledge/questions (backlog B2): the list of questions the AI passed
// to the team, and what the team does with one (save the answer to the
// Knowledge Base, ignore, reopen). The route runs against a small in-memory
// database that really applies its filters, so the org scoping and the
// "team reply as a draft" rule are tested as behaviour. The gate refusals are
// covered in app/api/__tests__/org-context-gates.test.ts. Fake ids, phones and
// synthetic text only.

type Row = Record<string, unknown>;

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const OTHER_ORG = 'bbbbbbbb-0000-4000-8000-00000000000b';
const USER = 'user-a1';
const PHONE = '620000000001';
const PHONE_2 = '620000000002';

const h = vi.hoisted(() => ({
    tables: {} as Record<string, Record<string, unknown>[]>,
    // Table → the error every query on it answers with.
    failing: {} as Record<string, unknown>,
    // The next UPDATE matches no row (as RLS would do for a row out of reach).
    updateMatchesNothing: false,
    saveTextSource: vi.fn(),
}));

function field(row: Row, column: string): unknown {
    if (column === 'metadata->team_question') return (row.metadata as Row | null)?.team_question ?? null;
    return row[column];
}

// Just the query-builder surface the route uses, with real filtering.
function from(table: string) {
    const preds: Array<(row: Row) => boolean> = [];
    let patch: Row | null = null;
    let sort: { column: string; ascending: boolean } | null = null;
    let max: number | null = null;

    const run = () => {
        if (h.failing[table]) return { data: null, error: h.failing[table] };
        let rows = (h.tables[table] ?? []).filter((row) => preds.every((p) => p(row)));
        if (patch) {
            if (h.updateMatchesNothing) return { data: [], error: null };
            for (const row of rows) Object.assign(row, patch);
            return { data: rows.map((row) => ({ id: row.id })), error: null };
        }
        if (sort) {
            const { column, ascending } = sort;
            rows = [...rows].sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1));
        }
        if (max !== null) rows = rows.slice(0, max);
        return { data: rows, error: null };
    };

    const b = {
        select: () => b,
        update: (values: Row) => { patch = values; return b; },
        eq: (c: string, v: unknown) => { preds.push((row) => field(row, c) === v); return b; },
        in: (c: string, values: unknown[]) => { preds.push((row) => values.includes(field(row, c))); return b; },
        gt: (c: string, v: string) => { preds.push((row) => String(field(row, c)) > v); return b; },
        like: (c: string, pattern: string) => {
            const prefix = pattern.replace(/%$/, '');
            preds.push((row) => String(field(row, c) ?? '').startsWith(prefix));
            return b;
        },
        // Only `.not(column, 'is', null)` is used.
        not: (c: string) => { preds.push((row) => field(row, c) != null); return b; },
        order: (column: string, opts: { ascending: boolean }) => { sort = { column, ascending: opts.ascending }; return b; },
        limit: (n: number) => { max = n; return b; },
        maybeSingle: async () => {
            const { data, error } = run();
            return { data: data?.[0] ?? null, error };
        },
        then: (onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) => Promise.resolve(run()).then(onF, onR),
    };
    return b;
}

vi.mock('@/lib/settings/org-context', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/settings/org-context')>()),
    requireOrgContext: vi.fn(async () => ({ ok: true, supabase: { from }, userId: USER, orgId: ORG, role: 'member' })),
}));
vi.mock('@/lib/knowledge/text-source', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/knowledge/text-source')>()),
    saveTextSource: h.saveTextSource,
}));
vi.mock('@/lib/ai/embedding', () => ({ generateEmbedding: vi.fn() }));
vi.mock('@/lib/ai/parsing', () => ({ chunkText: () => [] }));

import { GET, POST } from '@/app/api/knowledge/questions/route';
import { MAX_QA_ANSWER_CHARS, MAX_QA_QUESTION_CHARS, TEAM_ANSWERS_TITLE } from '@/lib/knowledge/team-answers';
import { TEXT_SOURCE_MAX_CONTENT } from '@/lib/knowledge/text-source';
import { teamQuestionMetadata, teamQuestionNotice } from '@/lib/whatsapp/team-question';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (minute: number) => `2026-01-05T08:${String(minute).padStart(2, '0')}:00.000Z`;

/** An ask_team note as the queue writes it today (with the mark). */
function note(n: number, question: string, extra: Row = {}): Row {
    return {
        id: id(n),
        org_id: ORG,
        phone_number: PHONE,
        role: 'system',
        content: teamQuestionNotice(question),
        metadata: teamQuestionMetadata(question),
        media_type: null,
        created_at: at(n),
        ...extra,
    };
}

function reply(n: number, content: string, extra: Row = {}): Row {
    return {
        id: id(n),
        org_id: ORG,
        phone_number: PHONE,
        role: 'assistant',
        content,
        metadata: {},
        media_type: null,
        created_at: at(n),
        ...extra,
    };
}

function post(body: unknown): Promise<Response> {
    return POST(
        new Request('http://localhost/api/knowledge/questions', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        }),
    );
}

const markOf = (n: number) =>
    (h.tables.whatsapp_messages.find((row) => row.id === id(n))?.metadata as Row | undefined)?.team_question;

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.tables = { whatsapp_messages: [], whatsapp_chats: [], kb_sources: [] };
    h.failing = {};
    h.updateMatchesNothing = false;
    h.saveTextSource.mockResolvedValue({ ok: true, chunks: 1 });
});

describe('GET /api/knowledge/questions', () => {
    it("lists the org's questions newest first, old notes included, with the count per status", async () => {
        h.tables.whatsapp_messages = [
            note(1, 'Pertanyaan lama', { metadata: {} }), // written before the mark existed
            note(2, 'Pertanyaan kedua', { phone_number: PHONE_2 }),
            note(3, 'Pertanyaan terjawab', {
                metadata: { team_question: { question: 'Pertanyaan terjawab', status: 'answered', handled_at: at(9), handled_by: USER } },
            }),
            note(4, 'Pertanyaan diabaikan', { metadata: { team_question: { question: 'Pertanyaan diabaikan', status: 'ignored' } } }),
            // Not questions, or not this org's.
            { ...note(5, 'x'), content: 'AI dinonaktifkan untuk chat ini.', metadata: {} },
            note(6, 'Pertanyaan organisasi lain', { org_id: OTHER_ORG }),
            reply(7, teamQuestionNotice('Bukan catatan sistem'), { phone_number: '620000000003' }),
        ];
        h.tables.whatsapp_chats = [
            { org_id: ORG, phone_number: PHONE, contact_name: 'Kontak Uji' },
            { org_id: OTHER_ORG, phone_number: PHONE_2, contact_name: 'Nama dari organisasi lain' },
        ];

        const res = await GET();

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.counts).toEqual({ new: 2, answered: 1, ignored: 1 });
        expect(body.questions).toEqual([
            expect.objectContaining({ id: id(4), question: 'Pertanyaan diabaikan', status: 'ignored' }),
            expect.objectContaining({ id: id(3), question: 'Pertanyaan terjawab', status: 'answered', handled_at: at(9) }),
            expect.objectContaining({ id: id(2), question: 'Pertanyaan kedua', status: 'new', phone_number: PHONE_2, contact_name: null }),
            {
                id: id(1),
                question: 'Pertanyaan lama',
                status: 'new',
                created_at: at(1),
                handled_at: null,
                phone_number: PHONE,
                contact_name: 'Kontak Uji',
                team_reply: null,
            },
        ]);
    });

    it('lists a marked note once, although its text matches the search for old notes too', async () => {
        h.tables.whatsapp_messages = [note(1, 'Satu saja')];
        const body = await (await GET()).json();
        expect(body.questions).toHaveLength(1);
        expect(body.counts.new).toBe(1);
    });

    it("offers the team's first reply after a new question as the draft, never an automatic message", async () => {
        h.tables.whatsapp_messages = [
            reply(1, 'Balasan tim sebelum pertanyaan'),
            note(2, 'Apakah bisa cicilan?'),
            reply(3, 'Jawaban AI', { metadata: { source: 'ai' } }),
            reply(4, 'Tindak lanjut AI', { metadata: { source: 'ai_followup' } }),
            reply(5, '', { media_type: 'image' }),
            reply(6, 'Brosur', { media_type: 'document' }),
            reply(7, '  Bisa, 3 atau 6 bulan.  '),
            reply(8, 'Balasan tim berikutnya'),
            // Another chat: its reply is not this question's.
            reply(9, 'Balasan di chat lain', { phone_number: PHONE_2, created_at: at(3) }),
            { ...reply(10, 'Pesan pelanggan'), role: 'user' },
        ];

        const body = await (await GET()).json();

        expect(body.questions[0]).toMatchObject({ id: id(2), team_reply: 'Bisa, 3 atau 6 bulan.' });
    });

    it('gives no draft to a question the team has not replied to, nor to a handled one', async () => {
        h.tables.whatsapp_messages = [
            note(1, 'Belum dibalas', { phone_number: PHONE_2 }),
            note(2, 'Sudah disimpan', { metadata: { team_question: { question: 'Sudah disimpan', status: 'answered' } } }),
            reply(3, 'Balasan tim'),
        ];

        const body = await (await GET()).json();

        expect(body.questions.map((q: Row) => [q.id, q.team_reply])).toEqual([
            [id(2), null],
            [id(1), null],
        ]);
    });

    it('still lists the questions when the contact names cannot be read', async () => {
        h.tables.whatsapp_messages = [note(1, 'Tanpa nama')];
        h.failing.whatsapp_chats = { code: '57014' };
        const body = await (await GET()).json();
        expect(body.questions).toEqual([expect.objectContaining({ id: id(1), contact_name: null })]);
    });

    it('500 when the notes cannot be read', async () => {
        h.failing.whatsapp_messages = { code: '57014' };
        const res = await GET();
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: 'Gagal memuat pertanyaan. Silakan coba lagi.' });
    });
});

describe('POST /api/knowledge/questions — save', () => {
    it("adds the pair to the org's document and marks the question answered", async () => {
        h.tables.whatsapp_messages = [note(1, 'Apakah bisa cicilan?', { metadata: { ...teamQuestionMetadata('Apakah bisa cicilan?'), lain: 1 } })];
        h.tables.kb_sources = [
            { org_id: ORG, title: TEAM_ANSWERS_TITLE, content: 'Pertanyaan: Lama?\nJawaban: Ya.\n' },
            { org_id: OTHER_ORG, title: TEAM_ANSWERS_TITLE, content: 'Isi organisasi lain' },
            { org_id: ORG, title: 'Dokumen lain', content: 'Isi dokumen lain' },
        ];

        const res = await post({ id: id(1), action: 'save', question: ' Bisa bayar\ncicilan? ', answer: 'Bisa.\n\n3 atau 6 bulan. ' });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true, status: 'answered' });
        expect(h.saveTextSource).toHaveBeenCalledTimes(1);
        const [ctx, title, content] = h.saveTextSource.mock.calls[0];
        expect(ctx).toMatchObject({ orgId: ORG, userId: USER });
        expect(title).toBe(TEAM_ANSWERS_TITLE);
        expect(content).toBe('Pertanyaan: Lama?\nJawaban: Ya.\n\nPertanyaan: Bisa bayar cicilan?\nJawaban: Bisa.\n3 atau 6 bulan.');
        // The mark keeps the AI's wording; other marks on the row stay.
        expect(h.tables.whatsapp_messages[0].metadata).toEqual({
            lain: 1,
            team_question: { question: 'Apakah bisa cicilan?', status: 'answered', handled_at: expect.any(String), handled_by: USER },
        });
    });

    it('starts the document with the first answer, also for a note older than the mark', async () => {
        h.tables.whatsapp_messages = [note(1, 'Pertanyaan lama', { metadata: {} })];

        const res = await post({ id: id(1), action: 'save', question: 'Pertanyaan lama', answer: 'Jawaban' });

        expect(res.status).toBe(200);
        expect(h.saveTextSource.mock.calls[0][2]).toBe('Pertanyaan: Pertanyaan lama\nJawaban: Jawaban');
        expect(markOf(1)).toMatchObject({ question: 'Pertanyaan lama', status: 'answered' });
    });

    it('refuses a second save, so the pair cannot enter the document twice', async () => {
        h.tables.whatsapp_messages = [note(1, 'Sekali saja')];
        expect((await post({ id: id(1), action: 'save', question: 'Sekali saja', answer: 'Ya' })).status).toBe(200);

        const res = await post({ id: id(1), action: 'save', question: 'Sekali saja', answer: 'Ya' });

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: 'Pertanyaan ini sudah disimpan ke Knowledge Base.' });
        expect(h.saveTextSource).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['an empty question', { question: ' \n ', answer: 'Ya' }, 'Pertanyaan wajib diisi'],
        ['an empty answer', { question: 'Q', answer: ' \n ' }, 'Jawaban wajib diisi'],
        ['a missing answer', { question: 'Q' }, 'Jawaban wajib diisi'],
        [
            'a question that is too long',
            { question: 'q'.repeat(MAX_QA_QUESTION_CHARS + 1), answer: 'Ya' },
            `Pertanyaan terlalu panjang (maks ${MAX_QA_QUESTION_CHARS} karakter)`,
        ],
        [
            'an answer that is too long',
            { question: 'Q', answer: 'a'.repeat(MAX_QA_ANSWER_CHARS + 1) },
            `Jawaban terlalu panjang (maks ${MAX_QA_ANSWER_CHARS} karakter)`,
        ],
    ])('400 for %s, and nothing is saved', async (_what, fields, error) => {
        h.tables.whatsapp_messages = [note(1, 'Q')];

        const res = await post({ id: id(1), action: 'save', ...fields });

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error });
        expect(h.saveTextSource).not.toHaveBeenCalled();
        expect(markOf(1)).toEqual({ question: 'Q', status: 'new' });
    });

    it('413 when the document has no room left, and nothing is saved', async () => {
        h.tables.whatsapp_messages = [note(1, 'Q')];
        h.tables.kb_sources = [{ org_id: ORG, title: TEAM_ANSWERS_TITLE, content: 'x'.repeat(TEXT_SOURCE_MAX_CONTENT - 10) }];

        const res = await post({ id: id(1), action: 'save', question: 'Q', answer: 'Jawaban' });

        expect(res.status).toBe(413);
        expect(h.saveTextSource).not.toHaveBeenCalled();
        expect(markOf(1)).toEqual({ question: 'Q', status: 'new' });
    });

    it('passes on a failed save and leaves the question new', async () => {
        h.tables.whatsapp_messages = [note(1, 'Q')];
        h.saveTextSource.mockResolvedValue({ ok: false, status: 500, error: 'Gagal memproses dokumen. Silakan coba lagi.' });

        const res = await post({ id: id(1), action: 'save', question: 'Q', answer: 'Jawaban' });

        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: 'Gagal memproses dokumen. Silakan coba lagi.' });
        expect(markOf(1)).toEqual({ question: 'Q', status: 'new' });
    });

    it('saving again after a save that failed halfway repairs it without adding the pair twice', async () => {
        h.tables.whatsapp_messages = [note(1, 'Q')];
        // What a failed chunk insert leaves behind: the text stored, the question still new.
        h.tables.kb_sources = [{ org_id: ORG, title: TEAM_ANSWERS_TITLE, content: 'Pertanyaan: Lama?\nJawaban: Ya.\n\nPertanyaan: Q\nJawaban: Jawaban' }];

        const res = await post({ id: id(1), action: 'save', question: 'Q', answer: 'Jawaban' });

        expect(res.status).toBe(200);
        expect(h.saveTextSource.mock.calls[0][2]).toBe('Pertanyaan: Lama?\nJawaban: Ya.\n\nPertanyaan: Q\nJawaban: Jawaban');
        expect(markOf(1)).toMatchObject({ status: 'answered' });
    });

    it('says so when the answer is saved but the mark could not be written', async () => {
        h.tables.whatsapp_messages = [note(1, 'Q')];
        h.updateMatchesNothing = true;

        const res = await post({ id: id(1), action: 'save', question: 'Q', answer: 'Jawaban' });

        expect(res.status).toBe(500);
        expect((await res.json()).error).toMatch(/^Jawaban sudah tersimpan di Knowledge Base, tetapi status pertanyaan gagal diperbarui\./);
        expect(h.saveTextSource).toHaveBeenCalledTimes(1);
    });
});

describe('POST /api/knowledge/questions — ignore and reopen', () => {
    it('ignores a new question and reopens an ignored one, without touching the Knowledge Base', async () => {
        h.tables.whatsapp_messages = [note(1, 'Q')];

        const ignored = await post({ id: id(1), action: 'ignore' });
        expect(await ignored.json()).toEqual({ ok: true, status: 'ignored' });
        expect(markOf(1)).toEqual({ question: 'Q', status: 'ignored', handled_at: expect.any(String), handled_by: USER });

        const reopened = await post({ id: id(1), action: 'reopen' });
        expect(await reopened.json()).toEqual({ ok: true, status: 'new' });
        expect(markOf(1)).toEqual({ question: 'Q', status: 'new' });
        expect(h.saveTextSource).not.toHaveBeenCalled();
    });

    it('an ignored question can still be answered', async () => {
        h.tables.whatsapp_messages = [note(1, 'Q', { metadata: { team_question: { question: 'Q', status: 'ignored' } } })];
        const res = await post({ id: id(1), action: 'save', question: 'Q', answer: 'Jawaban' });
        expect(res.status).toBe(200);
        expect(markOf(1)).toMatchObject({ status: 'answered' });
    });

    it.each([
        ['ignore', 'answered', 'Pertanyaan ini sudah disimpan ke Knowledge Base.'],
        ['reopen', 'answered', 'Pertanyaan ini sudah disimpan ke Knowledge Base.'],
        ['ignore', 'ignored', 'Status pertanyaan sudah berubah. Muat ulang halaman.'],
        ['reopen', 'new', 'Status pertanyaan sudah berubah. Muat ulang halaman.'],
    ])('409 for %s on a question that is %s', async (action, status, error) => {
        h.tables.whatsapp_messages = [note(1, 'Q', { metadata: { team_question: { question: 'Q', status } } })];

        const res = await post({ id: id(1), action });

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error });
        expect(markOf(1)).toEqual({ question: 'Q', status });
    });
});

describe('POST /api/knowledge/questions — what it refuses', () => {
    it.each([
        ["another org's question", () => [note(1, 'Q', { org_id: OTHER_ORG })], id(1)],
        ['a note that is not a question', () => [{ ...note(1, 'Q'), content: 'Catatan lain', metadata: {} }], id(1)],
        ['a message that is not a system note', () => [reply(1, teamQuestionNotice('Q'), { metadata: teamQuestionMetadata('Q') })], id(1)],
        ['an unknown id', () => [note(1, 'Q')], id(2)],
        ['an id that is not a uuid', () => [note(1, 'Q')], 'bukan-uuid'],
    ])('404 for %s, and nothing changes', async (_what, rows, target) => {
        h.tables.whatsapp_messages = rows();
        const before = JSON.stringify(h.tables.whatsapp_messages);

        const res = await post({ id: target, action: 'save', question: 'Q', answer: 'Jawaban' });

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: 'Pertanyaan tidak ditemukan.' });
        expect(h.saveTextSource).not.toHaveBeenCalled();
        expect(JSON.stringify(h.tables.whatsapp_messages)).toBe(before);
    });

    it('400 for an unknown action or a body that is not JSON', async () => {
        h.tables.whatsapp_messages = [note(1, 'Q')];
        expect((await post({ id: id(1), action: 'delete' })).status).toBe(400);
        const res = await POST(new Request('http://localhost/api/knowledge/questions', { method: 'POST', body: '{' }));
        expect(res.status).toBe(400);
        expect(markOf(1)).toEqual({ question: 'Q', status: 'new' });
    });
});
