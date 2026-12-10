import { NextResponse } from 'next/server';
import {
    appendQaEntry,
    formatQaEntry,
    MAX_QA_ANSWER_CHARS,
    MAX_QA_QUESTION_CHARS,
    normalizeQaAnswer,
    normalizeQaQuestion,
    TEAM_ANSWERS_TITLE,
} from '@/lib/knowledge/team-answers';
import { saveTextSource, TEXT_SOURCE_MAX_CONTENT } from '@/lib/knowledge/text-source';
import { accessDeniedResponse, requireOrgContext } from '@/lib/settings/org-context';
import {
    readTeamQuestion,
    TEAM_QUESTION_PREFIX,
    type TeamQuestionMark,
    type TeamQuestionStatus,
} from '@/lib/whatsapp/team-question';

// The questions the AI could not answer and passed to the team (ask_team),
// for the list on the Knowledge Base page (backlog B2, owner decisions D54).
//   GET  → the org's questions, newest first, with the contact's name and,
//          for a new one, the team's reply in the chat as a draft answer
//   POST {id, action: 'save', question, answer} → append the pair to the
//          Knowledge Base document "Tanya jawab pelanggan", mark it answered
//   POST {id, action: 'ignore' | 'reopen'}      → change the mark only
//
// A question is the system note of its chat (whatsapp_messages, role
// 'system'); what the team did with it is the mark in that row's metadata
// (lib/whatsapp/team-question.ts). Everything runs as the signed-in member:
// RLS plus the explicit org_id filter keep it inside the member's org.
// Nothing here sends anything to the customer (D54): the team answers in the
// chat as before.

export const runtime = 'nodejs';

/** How many notes the list reads, newest first. */
const LIST_LIMIT = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTE_COLUMNS = 'id, phone_number, content, metadata, created_at';

type Action = 'save' | 'ignore' | 'reopen';
/** The statuses each action may start from. */
const ALLOWED_FROM: Record<Action, readonly TeamQuestionStatus[]> = {
    save: ['new', 'ignored'],
    ignore: ['new'],
    reopen: ['ignored'],
};

const LOAD_FAILED = 'Gagal memuat pertanyaan. Silakan coba lagi.';
const UPDATE_FAILED = 'Gagal memperbarui pertanyaan. Silakan coba lagi.';
const NOT_FOUND = 'Pertanyaan tidak ditemukan.';

interface NoteRow {
    id: string;
    phone_number: string;
    content: string | null;
    metadata: Record<string, unknown> | null;
    created_at: string;
}

interface ReplyRow {
    phone_number: string;
    content: string | null;
    metadata: Record<string, unknown> | null;
    media_type: string | null;
    created_at: string;
}

/**
 * A reply a person typed in the chat: an assistant row that no automatic
 * sender marked (the AI and its follow-ups set metadata.source) and that is
 * plain text. A Flow confirmation looks the same, which is why the page shows
 * the reply as a draft to check, never as the answer.
 */
function isTeamReply(row: ReplyRow): boolean {
    return !row.metadata?.source && !row.media_type && (row.content ?? '').trim() !== '';
}

export async function GET() {
    const access = await requireOrgContext();
    if (!access.ok) return accessDeniedResponse(access);
    const { supabase, orgId } = access;

    // Notes with the mark, and the notes written before the mark existed
    // (found by their text). Two plain queries, merged by id.
    const notes = () => supabase.from('whatsapp_messages').select(NOTE_COLUMNS).eq('org_id', orgId).eq('role', 'system');
    const [marked, legacy] = await Promise.all([
        notes().not('metadata->team_question', 'is', null).order('created_at', { ascending: false }).limit(LIST_LIMIT),
        notes().like('content', `${TEAM_QUESTION_PREFIX}%`).order('created_at', { ascending: false }).limit(LIST_LIMIT),
    ]);
    if (marked.error || legacy.error) {
        console.error('Team questions could not be read', marked.error ?? legacy.error);
        return NextResponse.json({ error: LOAD_FAILED }, { status: 500 });
    }

    const byId = new Map<string, { row: NoteRow; mark: TeamQuestionMark }>();
    for (const row of [...(marked.data ?? []), ...(legacy.data ?? [])] as NoteRow[]) {
        const mark = readTeamQuestion(row);
        if (mark) byId.set(row.id, { row, mark });
    }
    const items = [...byId.values()]
        .sort((a, b) => b.row.created_at.localeCompare(a.row.created_at))
        .slice(0, LIST_LIMIT);

    const phones = [...new Set(items.map((item) => item.row.phone_number))];
    const names = new Map<string, string>();
    if (phones.length > 0) {
        const { data, error } = await supabase
            .from('whatsapp_chats')
            .select('phone_number, contact_name')
            .eq('org_id', orgId)
            .in('phone_number', phones);
        // The list is still useful without names: log and carry on.
        if (error) console.error('Contact names of the team questions could not be read', error);
        for (const chat of (data ?? []) as { phone_number: string; contact_name: string | null }[]) {
            if (chat.contact_name) names.set(chat.phone_number, chat.contact_name);
        }
    }

    // The team's reply after each NEW question, as a draft answer.
    const fresh = items.filter((item) => item.mark.status === 'new');
    let replies: ReplyRow[] = [];
    if (fresh.length > 0) {
        const oldest = fresh.reduce((min, item) => (item.row.created_at < min ? item.row.created_at : min), fresh[0].row.created_at);
        const { data, error } = await supabase
            .from('whatsapp_messages')
            .select('phone_number, content, metadata, media_type, created_at')
            .eq('org_id', orgId)
            .eq('role', 'assistant')
            .in('phone_number', [...new Set(fresh.map((item) => item.row.phone_number))])
            .gt('created_at', oldest)
            .order('created_at', { ascending: true })
            .limit(1000);
        if (error) console.error('Team replies for the question drafts could not be read', error);
        replies = ((data ?? []) as ReplyRow[]).filter(isTeamReply);
    }

    const counts: Record<TeamQuestionStatus, number> = { new: 0, answered: 0, ignored: 0 };
    const questions = items.map(({ row, mark }) => {
        counts[mark.status] += 1;
        const reply = mark.status === 'new'
            ? replies.find((r) => r.phone_number === row.phone_number && r.created_at > row.created_at)
            : undefined;
        return {
            id: row.id,
            question: mark.question,
            status: mark.status,
            created_at: row.created_at,
            handled_at: mark.handled_at ?? null,
            phone_number: row.phone_number,
            contact_name: names.get(row.phone_number) ?? null,
            team_reply: reply?.content?.trim() ?? null,
        };
    });

    return NextResponse.json({ questions, counts });
}

export async function POST(request: Request) {
    const access = await requireOrgContext();
    if (!access.ok) return accessDeniedResponse(access);
    const { supabase, orgId, userId } = access;

    let body: { id?: unknown; action?: unknown; question?: unknown; answer?: unknown };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const id = typeof body.id === 'string' ? body.id : '';
    if (!UUID_RE.test(id)) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
    if (body.action !== 'save' && body.action !== 'ignore' && body.action !== 'reopen') {
        return NextResponse.json({ error: 'Aksi tidak dikenal' }, { status: 400 });
    }
    const action: Action = body.action;

    const { data: row, error: readErr } = await supabase
        .from('whatsapp_messages')
        .select('id, content, metadata')
        .eq('org_id', orgId)
        .eq('id', id)
        .eq('role', 'system')
        .maybeSingle();
    if (readErr) {
        console.error('Team question could not be read', readErr);
        return NextResponse.json({ error: LOAD_FAILED }, { status: 500 });
    }
    const note = row as Pick<NoteRow, 'id' | 'content' | 'metadata'> | null;
    const mark = note ? readTeamQuestion(note) : null;
    if (!note || !mark) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });

    // An answered question never changes again: a second save would add the
    // pair to the document twice, and ignore + reopen would be a way around
    // that. The document itself stays editable in the editor.
    if (!ALLOWED_FROM[action].includes(mark.status)) {
        const error = mark.status === 'answered'
            ? 'Pertanyaan ini sudah disimpan ke Knowledge Base.'
            : 'Status pertanyaan sudah berubah. Muat ulang halaman.';
        return NextResponse.json({ error }, { status: 409 });
    }

    let next: TeamQuestionMark;
    if (action === 'reopen') {
        next = { question: mark.question, status: 'new' };
    } else if (action === 'ignore') {
        next = { question: mark.question, status: 'ignored', handled_at: new Date().toISOString(), handled_by: userId };
    } else {
        const question = normalizeQaQuestion(typeof body.question === 'string' ? body.question : '');
        const answer = normalizeQaAnswer(typeof body.answer === 'string' ? body.answer : '');
        if (!question) return NextResponse.json({ error: 'Pertanyaan wajib diisi' }, { status: 400 });
        if (!answer) return NextResponse.json({ error: 'Jawaban wajib diisi' }, { status: 400 });
        if (question.length > MAX_QA_QUESTION_CHARS) {
            return NextResponse.json({ error: `Pertanyaan terlalu panjang (maks ${MAX_QA_QUESTION_CHARS} karakter)` }, { status: 400 });
        }
        if (answer.length > MAX_QA_ANSWER_CHARS) {
            return NextResponse.json({ error: `Jawaban terlalu panjang (maks ${MAX_QA_ANSWER_CHARS} karakter)` }, { status: 400 });
        }

        const { data: source, error: sourceErr } = await supabase
            .from('kb_sources')
            .select('content')
            .eq('org_id', orgId)
            .eq('title', TEAM_ANSWERS_TITLE)
            .maybeSingle();
        if (sourceErr) {
            console.error('The team answers document could not be read', sourceErr);
            return NextResponse.json({ error: LOAD_FAILED }, { status: 500 });
        }
        // appendQaEntry leaves a document that already has this entry as it is,
        // so saving again after a save that failed halfway repairs it.
        const content = appendQaEntry((source as { content: string | null } | null)?.content, formatQaEntry(question, answer));
        if (content.length > TEXT_SOURCE_MAX_CONTENT) {
            return NextResponse.json(
                { error: `Dokumen "${TEAM_ANSWERS_TITLE}" sudah penuh. Rapikan dulu lewat Tulis / Edit Konten.` },
                { status: 413 },
            );
        }
        const saved = await saveTextSource({ supabase, orgId, userId }, TEAM_ANSWERS_TITLE, content);
        if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status });

        // The mark keeps the AI's wording of the question; the edited wording
        // is in the document.
        next = { question: mark.question, status: 'answered', handled_at: new Date().toISOString(), handled_by: userId };
    }

    const { data: updated, error: updateErr } = await supabase
        .from('whatsapp_messages')
        .update({ metadata: { ...(note.metadata ?? {}), team_question: next } })
        .eq('org_id', orgId)
        .eq('id', id)
        .eq('role', 'system')
        .select('id');
    if (updateErr || (updated ?? []).length !== 1) {
        console.error('Team question mark could not be written', updateErr ?? 'no row updated');
        const error = action === 'save'
            ? 'Jawaban sudah tersimpan di Knowledge Base, tetapi status pertanyaan gagal diperbarui. Klik Simpan sekali lagi tanpa mengubah teksnya.'
            : UPDATE_FAILED;
        return NextResponse.json({ error }, { status: 500 });
    }

    return NextResponse.json({ ok: true, status: next.status });
}
