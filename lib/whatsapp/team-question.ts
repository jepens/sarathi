// A question the AI passed to the team (ask_team): the note the operators see
// in the chat, and the mark on that note's row that lets the Knowledge Base
// page list the question and remember what the team did with it (backlog B2,
// owner decisions D54). The mark lives in whatsapp_messages.metadata, next to
// the other per-message marks (off_topic, transcripts), so the list needs no
// table of its own. Pure: imported by the queue, the API route and the page.

export const TEAM_QUESTION_PREFIX = 'Pertanyaan pelanggan yang belum bisa dijawab AI:';

/** new: waits for the team; answered: saved to the Knowledge Base; ignored: not worth an entry. */
export type TeamQuestionStatus = 'new' | 'answered' | 'ignored';

export const TEAM_QUESTION_STATUSES: readonly TeamQuestionStatus[] = ['new', 'answered', 'ignored'];

export interface TeamQuestionMark {
    /** The question as the AI wrote it for the team. */
    question: string;
    status: TeamQuestionStatus;
    /** When the team answered or ignored it (ISO), and who (user id). */
    handled_at?: string;
    handled_by?: string;
}

/** Operator-facing note logged in the chat for a question the AI passed to the team. */
export function teamQuestionNotice(question: string): string {
    return `${TEAM_QUESTION_PREFIX} "${question}". Jawab pelanggan di chat ini (AI tetap aktif). Bila jawabannya berlaku umum, tambahkan ke Knowledge Base supaya AI bisa menjawabnya sendiri.`;
}

/** The metadata of a new question's note. */
export function teamQuestionMetadata(question: string): { team_question: TeamQuestionMark } {
    return { team_question: { question, status: 'new' } };
}

// Notes written before the mark existed carry the question only in their text.
const LEGACY_NOTICE = /^Pertanyaan pelanggan yang belum bisa dijawab AI: "([\s\S]*)"\. Jawab pelanggan di chat ini/;

function isStatus(value: unknown): value is TeamQuestionStatus {
    return TEAM_QUESTION_STATUSES.includes(value as TeamQuestionStatus);
}

/**
 * The question a system note is about, or null when the row is not such a
 * note. The mark wins; a note without one (older than the mark) is read from
 * its text and counts as new.
 */
export function readTeamQuestion(row: { content?: string | null; metadata?: unknown }): TeamQuestionMark | null {
    const mark = (row.metadata as { team_question?: unknown } | null | undefined)?.team_question;
    if (mark && typeof mark === 'object') {
        const m = mark as Record<string, unknown>;
        if (typeof m.question === 'string' && m.question.trim() !== '' && isStatus(m.status)) {
            return {
                question: m.question,
                status: m.status,
                ...(typeof m.handled_at === 'string' ? { handled_at: m.handled_at } : {}),
                ...(typeof m.handled_by === 'string' ? { handled_by: m.handled_by } : {}),
            };
        }
    }
    const legacy = LEGACY_NOTICE.exec(row.content ?? '');
    if (legacy && legacy[1].trim() !== '') return { question: legacy[1], status: 'new' };
    return null;
}
