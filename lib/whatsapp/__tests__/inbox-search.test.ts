import { describe, expect, it } from 'vitest';
import { likeContains, phoneMatches, snippetAround } from '../inbox-search';

describe('phoneMatches', () => {
    const stored = '6281200000101';

    it('matches part of the stored number', () => {
        expect(phoneMatches(stored, '8120000')).toBe(true);
        expect(phoneMatches(stored, '62812')).toBe(true);
    });

    it('matches a number typed with the domestic 0', () => {
        expect(phoneMatches(stored, '081200000101')).toBe(true);
        expect(phoneMatches(stored, '0812')).toBe(true);
    });

    it('ignores spaces, dashes, brackets and the plus', () => {
        expect(phoneMatches(stored, '+62 812-0000-0101')).toBe(true);
        expect(phoneMatches(stored, '0812 0000 0101')).toBe(true);
        expect(phoneMatches(stored, '(0812) 0000.0101')).toBe(true);
    });

    it('does not match another number', () => {
        expect(phoneMatches(stored, '0813')).toBe(false);
        expect(phoneMatches(stored, '999')).toBe(false);
    });

    it('does not treat words or punctuation alone as a number', () => {
        expect(phoneMatches(stored, 'dinda')).toBe(false);
        expect(phoneMatches(stored, 'jam 14')).toBe(false);
        expect(phoneMatches(stored, '-')).toBe(false);
        expect(phoneMatches(stored, '0')).toBe(true); // a digit the number contains
    });

    it('still matches an identifier that is not all digits, literally', () => {
        expect(phoneMatches('ID.abc123', 'abc')).toBe(true);
    });
});

describe('likeContains', () => {
    it('wraps the term for a contains match', () => {
        expect(likeContains('harga paket')).toBe('%harga paket%');
    });

    it('escapes the wildcards of LIKE', () => {
        expect(likeContains('diskon 50%')).toBe('%diskon 50\\%%');
        expect(likeContains('nama_file')).toBe('%nama\\_file%');
        expect(likeContains('a\\b')).toBe('%a\\\\b%');
    });
});

describe('snippetAround', () => {
    it('returns a short message whole, on one line', () => {
        expect(snippetAround('Halo kak,\n\nmau tanya harga   paket', 'harga')).toBe(
            'Halo kak, mau tanya harga paket',
        );
    });

    it('starts shortly before a match that is far into the message', () => {
        const long = `${'Pembukaan yang panjang sekali. '.repeat(10)}Lalu soal bukti transfer sudah saya kirim ya.`;
        const snippet = snippetAround(long, 'bukti transfer');
        expect(snippet.startsWith('…')).toBe(true);
        expect(snippet.toLowerCase().indexOf('bukti transfer')).toBeLessThanOrEqual(26);
        // Begins on a word, not in the middle of one.
        expect(snippet[1]).not.toBe(' ');
        expect(long).toContain(snippet.slice(1));
    });

    it('finds the match whatever its letter case', () => {
        const long = `${'x'.repeat(100)} TRANSFER sudah masuk`;
        expect(snippetAround(long, 'transfer')).toContain('TRANSFER');
    });

    it('caps the length of what it returns', () => {
        expect(snippetAround('kata '.repeat(500), 'kata').length).toBeLessThanOrEqual(200);
    });

    it('falls back to the start when the term is not in the text', () => {
        // The server matched more loosely than the excerpt can show (an asterisk).
        expect(snippetAround('Pesan *penting* hari ini', 'pe*ng')).toBe('Pesan *penting* hari ini');
    });
});
