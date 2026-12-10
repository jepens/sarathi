import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeFakeSupabase } from '@/lib/whatsapp/__tests__/fakeSupabase';

// saveTextSource: a Knowledge Base text document is its editable source
// (kb_sources) plus freshly embedded chunks (documents). Everything is embedded
// BEFORE the first write, so a failed embedding leaves the saved version as it
// was. Fake ids and synthetic text only.

const h = vi.hoisted(() => ({ generateEmbedding: vi.fn(), chunks: [] as string[] }));
vi.mock('@/lib/ai/embedding', () => ({ generateEmbedding: h.generateEmbedding }));
vi.mock('@/lib/ai/parsing', () => ({ chunkText: () => h.chunks }));

import { saveTextSource, TEXT_SOURCE_SAVE_FAILED } from '@/lib/knowledge/text-source';

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const USER = 'user-a1';
const TITLE = 'Tanya jawab pelanggan';
const CONTENT = 'Pertanyaan: A?\nJawaban: B.';

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.chunks = ['bagian satu', 'bagian dua'];
    h.generateEmbedding.mockImplementation(async (text: string) => [text.length]);
});

function run(fake = makeFakeSupabase({})) {
    return { fake, result: saveTextSource({ supabase: fake.client, orgId: ORG, userId: USER }, TITLE, CONTENT) };
}

describe('saveTextSource', () => {
    it('upserts the source, then replaces the chunks of that title inside the org', async () => {
        const { fake, result } = run();

        expect(await result).toEqual({ ok: true, chunks: 2 });
        expect(fake.calls.map((c) => [c.table, c.op])).toEqual([
            ['kb_sources', 'upsert'],
            ['documents', 'delete'],
            ['documents', 'insert'],
        ]);
        expect(fake.calls[0].payload).toMatchObject({ org_id: ORG, title: TITLE, content: CONTENT, created_by: USER });
        expect(fake.calls[0].upsertOpts).toEqual({ onConflict: 'org_id,title' });
        expect(fake.calls[1].filters).toEqual([
            ['eq', 'org_id', ORG],
            ['eq', 'metadata->>source', TITLE],
        ]);
        expect(fake.calls[2].payload).toEqual([
            {
                org_id: ORG,
                content: 'bagian satu',
                metadata: expect.objectContaining({ file_name: TITLE, source: TITLE, origin: 'editor', chunk_index: 0 }),
                embedding: ['bagian satu'.length],
            },
            {
                org_id: ORG,
                content: 'bagian dua',
                metadata: expect.objectContaining({ file_name: TITLE, source: TITLE, origin: 'editor', chunk_index: 1 }),
                embedding: ['bagian dua'.length],
            },
        ]);
    });

    it('writes nothing when a chunk cannot be embedded', async () => {
        h.generateEmbedding.mockImplementationOnce(async () => [1]).mockRejectedValueOnce(new Error('embedding down'));
        const { fake, result } = run();

        expect(await result).toEqual({ ok: false, status: 500, error: 'Gagal memproses dokumen. Silakan coba lagi.' });
        expect(fake.calls).toEqual([]);
    });

    it.each([
        ['the source', 'kb_sources', 'upsert', [['kb_sources', 'upsert']]],
        ['the old chunks', 'documents', 'delete', [['kb_sources', 'upsert'], ['documents', 'delete']]],
        ['the new chunks', 'documents', 'insert', [['kb_sources', 'upsert'], ['documents', 'delete'], ['documents', 'insert']]],
    ])('stops at a refused write of %s', async (_what, table, op, reached) => {
        const { fake, result } = run(
            makeFakeSupabase({
                resolve: (c) => (c.table === table && c.op === op ? { data: null, error: { code: '57014' } } : { data: null, error: null }),
            }),
        );

        expect(await result).toEqual({ ok: false, status: 500, error: TEXT_SOURCE_SAVE_FAILED });
        expect(fake.calls.map((c) => [c.table, c.op])).toEqual(reached);
    });
});
