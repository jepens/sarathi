import { saveTextSource, TEXT_SOURCE_MAX_CONTENT } from '@/lib/knowledge/text-source';
import { accessDeniedResponse, requireOrgContext } from '@/lib/settings/org-context';
import { NextResponse } from 'next/server';

// In-dashboard knowledge editor backend.
//   GET            → list editor-authored sources (id, title, updated_at)
//   GET ?title=    → return one source's canonical content (for editing)
//   POST {title,content} → upsert kb_sources, then re-chunk + re-embed into
//                          `documents` (delete-by-source, then insert)
//   DELETE ?title= → delete the source + its derived chunks
//
// The save itself (embeddings, source row, chunks) is saveTextSource in
// lib/knowledge/text-source.ts, shared with the questions list.

export const runtime = 'nodejs';

const MAX_CONTENT = TEXT_SOURCE_MAX_CONTENT;

export async function GET(request: Request) {
    const access = await requireOrgContext();
    if (!access.ok) return accessDeniedResponse(access);
    const { supabase, orgId } = access;

    const title = new URL(request.url).searchParams.get('title');

    if (title) {
        const { data, error } = await supabase
            .from('kb_sources')
            .select('id, title, content, updated_at')
            .eq('org_id', orgId)
            .eq('title', title)
            .maybeSingle();
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json({ source: data });
    }

    const { data, error } = await supabase
        .from('kb_sources')
        .select('id, title, updated_at')
        .eq('org_id', orgId)
        .order('updated_at', { ascending: false });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ sources: data ?? [] });
}

export async function POST(request: Request) {
    const access = await requireOrgContext();
    if (!access.ok) return accessDeniedResponse(access);
    const { supabase, orgId } = access;

    // Editor-authored KB belongs to the user's org (orgId above). Required:
    // kb_sources + the derived documents rows have org_id NOT NULL with an
    // is_org_member RLS with_check, so without an explicit org_id a
    // non-Sailendra tenant's save would be rejected (and the seed default would
    // mis-attribute it).

    let body: { title?: unknown; content?: unknown };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!title) return NextResponse.json({ error: 'Judul wajib diisi' }, { status: 400 });
    if (!content) return NextResponse.json({ error: 'Konten tidak boleh kosong' }, { status: 400 });
    if (content.length > MAX_CONTENT) {
        return NextResponse.json(
            { error: `Konten terlalu panjang (maks ${MAX_CONTENT} karakter)` },
            { status: 413 }
        );
    }

    const saved = await saveTextSource({ supabase, orgId, userId: access.userId }, title, content);
    if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status });
    return NextResponse.json({ ok: true, title, chunks: saved.chunks });
}

export async function DELETE(request: Request) {
    const access = await requireOrgContext();
    if (!access.ok) return accessDeniedResponse(access);
    const { supabase, orgId } = access;

    const title = new URL(request.url).searchParams.get('title');
    if (!title) return NextResponse.json({ error: 'title wajib' }, { status: 400 });

    // Delete derived chunks first, then the canonical source.
    const { error: docErr } = await supabase
        .from('documents')
        .delete()
        .eq('org_id', orgId)
        .eq('metadata->>source', title);
    if (docErr) return NextResponse.json({ error: docErr.message }, { status: 500 });

    const { error: srcErr } = await supabase
        .from('kb_sources')
        .delete()
        .eq('org_id', orgId)
        .eq('title', title);
    if (srcErr) return NextResponse.json({ error: srcErr.message }, { status: 500 });

    return NextResponse.json({ ok: true });
}
