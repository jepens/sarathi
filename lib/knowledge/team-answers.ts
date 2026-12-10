// The Knowledge Base document that collects the team's answers to questions
// the AI could not answer (backlog B2, owner decisions D54). One document per
// org, a plain text source like any other: the team can tidy it in the editor.
//
// An entry is ONE paragraph ("Pertanyaan: …" and "Jawaban: …" with no blank
// line between them) and entries are separated by a blank line. chunkText
// packs whole paragraphs into chunks of up to 1,500 characters, and starts a
// chunk with up to 300 characters carried over from the one before it. A
// paragraph therefore stays in one piece up to 1,198 characters (1,500 − 300
// − the blank line); the limits below keep an entry under that, so a question
// always sits in the same chunk as its answer.

export const TEAM_ANSWERS_TITLE = 'Tanya jawab pelanggan';
export const MAX_QA_QUESTION_CHARS = 300;
export const MAX_QA_ANSWER_CHARS = 800;

/** The question on one line. */
export function normalizeQaQuestion(question: string): string {
    return question.replace(/\s+/g, ' ').trim();
}

/** The answer without blank lines (a blank line would split the entry in two). */
export function normalizeQaAnswer(answer: string): string {
    return answer
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trim())
        .filter((line) => line !== '')
        .join('\n');
}

/** One entry of the document; both parts already normalized. */
export function formatQaEntry(question: string, answer: string): string {
    return `Pertanyaan: ${question}\nJawaban: ${answer}`;
}

/**
 * The document's text with `entry` added at the end. A document that already
 * has this exact entry is returned as it is: saving again after a save that
 * failed halfway (the text stored, its chunks or the question's mark not) must
 * repair it, not add the pair a second time.
 */
export function appendQaEntry(existing: string | null | undefined, entry: string): string {
    const current = (existing ?? '').replace(/\r\n?/g, '\n').trim();
    if (!current) return entry;
    const paragraphs = current.split(/\n{2,}/).map((p) => p.trim());
    return paragraphs.includes(entry) ? current : `${current}\n\n${entry}`;
}
