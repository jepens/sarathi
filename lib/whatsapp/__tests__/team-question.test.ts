import { describe, it, expect } from 'vitest';
import {
    readTeamQuestion,
    TEAM_QUESTION_PREFIX,
    teamQuestionMetadata,
    teamQuestionNotice,
} from '@/lib/whatsapp/team-question';

// The mark on an ask_team note (backlog B2): written with the note, read back
// by the Knowledge Base page. Notes older than the mark are recognised by
// their text. Synthetic questions only.

const QUESTION = 'Apakah bisa bayar pakai cicilan?';

describe('teamQuestionNotice + teamQuestionMetadata', () => {
    it('the note starts with the prefix the list searches by, and quotes the question', () => {
        const notice = teamQuestionNotice(QUESTION);
        expect(notice.startsWith(`${TEAM_QUESTION_PREFIX} "${QUESTION}".`)).toBe(true);
    });

    it('a new note is marked as a new question', () => {
        expect(teamQuestionMetadata(QUESTION)).toEqual({ team_question: { question: QUESTION, status: 'new' } });
    });
});

describe('readTeamQuestion', () => {
    it('reads the mark, with who handled it and when', () => {
        const mark = { question: QUESTION, status: 'answered', handled_at: '2026-01-02T03:04:05.000Z', handled_by: 'user-1' };
        expect(readTeamQuestion({ content: teamQuestionNotice(QUESTION), metadata: { team_question: mark } })).toEqual(mark);
    });

    it('the mark wins over the text of the note', () => {
        const row = {
            content: teamQuestionNotice(QUESTION),
            metadata: { team_question: { question: QUESTION, status: 'ignored' } },
        };
        expect(readTeamQuestion(row)?.status).toBe('ignored');
    });

    it('a note written before the mark existed is read from its text, as new', () => {
        expect(readTeamQuestion({ content: teamQuestionNotice(QUESTION), metadata: {} })).toEqual({
            question: QUESTION,
            status: 'new',
        });
        expect(readTeamQuestion({ content: teamQuestionNotice(QUESTION), metadata: null })).toEqual({
            question: QUESTION,
            status: 'new',
        });
    });

    it('keeps quotes and line breaks inside an older question', () => {
        const tricky = 'Paket "hemat" itu isinya apa?\nDan berapa lama. Jawab ya';
        expect(readTeamQuestion({ content: teamQuestionNotice(tricky) })?.question).toBe(tricky);
    });

    it('a broken mark falls back to the text', () => {
        const broken = [{ question: QUESTION, status: 'done' }, { question: '  ', status: 'new' }, { status: 'new' }, 'new'];
        for (const team_question of broken) {
            expect(readTeamQuestion({ content: teamQuestionNotice(QUESTION), metadata: { team_question } })).toEqual({
                question: QUESTION,
                status: 'new',
            });
            expect(readTeamQuestion({ content: 'Catatan lain', metadata: { team_question } })).toBeNull();
        }
    });

    it('any other note is not a question', () => {
        expect(readTeamQuestion({ content: 'AI dinonaktifkan untuk chat ini.', metadata: {} })).toBeNull();
        expect(readTeamQuestion({ content: `${TEAM_QUESTION_PREFIX} tanpa kutipan`, metadata: {} })).toBeNull();
        expect(readTeamQuestion({ content: null, metadata: { off_topic: true } })).toBeNull();
        expect(readTeamQuestion({})).toBeNull();
    });
});
