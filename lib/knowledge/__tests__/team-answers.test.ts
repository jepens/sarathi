import { describe, it, expect, vi } from 'vitest';

// chunkText lives next to the PDF parser; the parser itself is not needed here.
vi.mock('pdf-parse', () => ({ PDFParse: class {} }));

import { chunkText } from '@/lib/ai/parsing';
import {
    appendQaEntry,
    formatQaEntry,
    MAX_QA_ANSWER_CHARS,
    MAX_QA_QUESTION_CHARS,
    normalizeQaAnswer,
    normalizeQaQuestion,
} from '@/lib/knowledge/team-answers';

// The document "Tanya jawab pelanggan" (backlog B2): how one question and its
// answer become an entry, and why an entry survives chunking in one piece.
// Synthetic text only.

describe('normalizeQaQuestion', () => {
    it('puts the question on one line', () => {
        expect(normalizeQaQuestion('  Apakah bisa\n\nbayar   cicilan?\t')).toBe('Apakah bisa bayar cicilan?');
        expect(normalizeQaQuestion(' \n ')).toBe('');
    });
});

describe('normalizeQaAnswer', () => {
    it('keeps line breaks but no blank lines', () => {
        expect(normalizeQaAnswer('  Bisa.\r\n\r\n\r\n- 3 bulan\n   \n-  6   bulan \n')).toBe('Bisa.\n- 3 bulan\n- 6 bulan');
        expect(normalizeQaAnswer('\n \n')).toBe('');
    });
});

describe('formatQaEntry + appendQaEntry', () => {
    const entry = formatQaEntry('Apakah bisa cicilan?', 'Bisa, 3 atau 6 bulan.');

    it('an entry is one paragraph', () => {
        expect(entry).toBe('Pertanyaan: Apakah bisa cicilan?\nJawaban: Bisa, 3 atau 6 bulan.');
        expect(entry).not.toMatch(/\n\s*\n/);
    });

    it('starts the document with the first entry', () => {
        expect(appendQaEntry(null, entry)).toBe(entry);
        expect(appendQaEntry(undefined, entry)).toBe(entry);
        expect(appendQaEntry('  \n', entry)).toBe(entry);
    });

    it('adds a later entry after a blank line, whatever the document ended with', () => {
        expect(appendQaEntry('Catatan tim.\r\n\r\n', entry)).toBe(`Catatan tim.\n\n${entry}`);
        const other = formatQaEntry('Apakah bisa cicilan?', 'Bisa, 12 bulan.');
        expect(appendQaEntry(entry, other)).toBe(`${entry}\n\n${other}`);
    });

    it('does not add an entry the document already has (a retry after a save that failed halfway)', () => {
        const other = formatQaEntry('Jam buka?', '08.00 sampai 17.00.');
        expect(appendQaEntry(entry, entry)).toBe(entry);
        expect(appendQaEntry(`${entry}\r\n\r\n\r\n${other}\n`, entry)).toBe(`${entry}\n\n\n${other}`);
        expect(appendQaEntry(`${other}\n\n${entry}`, entry)).toBe(`${other}\n\n${entry}`);
        // Only the whole entry counts, not a part of a longer one.
        expect(appendQaEntry(`${entry} Syarat berlaku.`, entry)).toBe(`${entry} Syarat berlaku.\n\n${entry}`);
    });
});

describe('entries and chunking', () => {
    it('the largest entry fits in a chunk next to the text carried over from the previous chunk', () => {
        const largest = formatQaEntry('q'.repeat(MAX_QA_QUESTION_CHARS), 'a'.repeat(MAX_QA_ANSWER_CHARS));
        // chunkText defaults: 1,500 per chunk, 300 carried over, joined by a blank line.
        expect(largest.length).toBeLessThanOrEqual(1500 - 300 - 2);
    });

    it('a question never lands in a different chunk than its answer, even at the size limits', () => {
        const entries = Array.from({ length: 12 }, (_, i) =>
            formatQaEntry(
                normalizeQaQuestion(`Pertanyaan nomor ${i} ${'q'.repeat(MAX_QA_QUESTION_CHARS)}`).slice(0, MAX_QA_QUESTION_CHARS),
                normalizeQaAnswer(`Jawaban nomor ${i}\n${'a'.repeat(MAX_QA_ANSWER_CHARS)}`).slice(0, MAX_QA_ANSWER_CHARS),
            ),
        );
        const document = entries.reduce<string>((doc, entry) => appendQaEntry(doc, entry), '');

        const chunks = chunkText(document);

        expect(chunks.length).toBeGreaterThan(1);
        for (const entry of entries) {
            expect(chunks.some((chunk) => chunk.includes(entry))).toBe(true);
        }
    });
});
