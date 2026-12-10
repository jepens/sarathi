import type { SupabaseClient } from '@supabase/supabase-js';
import { generateEmbedding } from '@/lib/ai/embedding';
import { chunkText } from '@/lib/ai/parsing';

// Saving a text document of the Knowledge Base: the canonical, editable source
// (kb_sources) plus its derived chunks with their embeddings (documents).
// Shared by the editor's route (app/api/knowledge/text) and by the answers the
// team saves from the questions list (app/api/knowledge/questions).
//
// Embeddings are generated synchronously (the same chunkText + generateEmbedding
// the file-upload path uses). Fine for a small curated KB; for a large or
// growing one switch to an async embedding queue.

export const TEXT_SOURCE_FILE_TYPE = 'text/markdown';
/** About 100 KB of text: generous for a curated document. */
export const TEXT_SOURCE_MAX_CONTENT = 100_000;
/** What the user sees when a save fails; the cause is logged here. */
export const TEXT_SOURCE_SAVE_FAILED = 'Gagal menyimpan dokumen. Silakan coba lagi.';

export type SaveTextSourceResult =
    | { ok: true; chunks: number }
    | { ok: false; status: number; error: string };

/**
 * Upserts the source `title` of the org and replaces its chunks. `supabase` is
 * the signed-in member's client: kb_sources and documents have org_id NOT NULL
 * with an is_org_member check, so org_id is always sent explicitly.
 */
export async function saveTextSource(
    ctx: { supabase: SupabaseClient; orgId: string; userId: string },
    title: string,
    content: string,
): Promise<SaveTextSourceResult> {
    const { supabase, orgId, userId } = ctx;

    // Embed ALL chunks BEFORE any destructive write. If embedding fails we
    // return without having touched kb_sources or deleted the old chunks, so
    // the previously-saved version stays intact (no partial/corrupt state).
    const chunks = chunkText(content);
    const embeddings: number[][] = [];
    for (let i = 0; i < chunks.length; i++) {
        try {
            embeddings.push(await generateEmbedding(chunks[i]));
        } catch (e) {
            console.error('Embedding failed for chunk', i, e);
            return { ok: false, status: 500, error: 'Gagal memproses dokumen. Silakan coba lagi.' };
        }
    }

    // 1. Upsert the canonical editable source.
    const { error: upsertErr } = await supabase
        .from('kb_sources')
        .upsert({ org_id: orgId, title, content, created_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'org_id,title' });
    if (upsertErr) {
        console.error('Upsert kb_sources failed', upsertErr);
        return { ok: false, status: 500, error: TEXT_SOURCE_SAVE_FAILED };
    }

    // 2. Replace derived chunks: remove old ones for this title, then insert
    //    the freshly-embedded set in one batch.
    const { error: delErr } = await supabase
        .from('documents')
        .delete()
        .eq('org_id', orgId)
        .eq('metadata->>source', title);
    if (delErr) {
        console.error('Delete old chunks failed', delErr);
        return { ok: false, status: 500, error: TEXT_SOURCE_SAVE_FAILED };
    }

    const nowIso = new Date().toISOString();
    const rows = chunks.map((chunk, i) => ({
        org_id: orgId,
        content: chunk,
        metadata: {
            file_name: title,
            source: title,
            file_type: TEXT_SOURCE_FILE_TYPE,
            origin: 'editor',
            chunk_index: i,
            created_at: nowIso,
        },
        embedding: embeddings[i],
    }));

    const { error: insErr } = await supabase.from('documents').insert(rows);
    if (insErr) {
        console.error('Insert chunks failed', insErr);
        return { ok: false, status: 500, error: TEXT_SOURCE_SAVE_FAILED };
    }

    return { ok: true, chunks: chunks.length };
}
