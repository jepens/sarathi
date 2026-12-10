import { describe, it, expect } from 'vitest';
import { buildDateContext } from '@/lib/ai/date-context';

const lines = (iso: string) => buildDateContext(new Date(iso)).split('\n');
/** The day lines only (without the two sentences and the two week headings). */
const days = (iso: string) => lines(iso).filter((line) => line.startsWith('- '));

describe('buildDateContext', () => {
    it('states the WIB time and that it is the only reference', () => {
        const [first, second] = lines('2026-12-09T03:00:00.000Z');
        expect(first).toBe(
            'Waktu saat ini: **Rabu, 9 Desember 2026 pukul 10.00 WIB**. Ini satu-satunya acuan waktu: abaikan anggapan lain tentang tanggal hari ini.',
        );
        expect(second).toContain('ambil tanggalnya dari daftar ini dan jangan menghitung sendiri');
    });

    it('lists the days from today to the Sunday of next week, grouped by week', () => {
        // A Wednesday: 5 days left in this week, then the 7 of next week.
        expect(lines('2026-12-09T03:00:00.000Z').slice(2)).toEqual([
            'Pekan ini:',
            '- Rabu, 9 Desember 2026 = 2026-12-09 (hari ini)',
            '- Kamis, 10 Desember 2026 = 2026-12-10 (besok)',
            '- Jumat, 11 Desember 2026 = 2026-12-11 (lusa)',
            '- Sabtu, 12 Desember 2026 = 2026-12-12',
            '- Minggu, 13 Desember 2026 = 2026-12-13',
            'Pekan depan:',
            '- Senin, 14 Desember 2026 = 2026-12-14',
            '- Selasa, 15 Desember 2026 = 2026-12-15',
            '- Rabu, 16 Desember 2026 = 2026-12-16',
            '- Kamis, 17 Desember 2026 = 2026-12-17',
            '- Jumat, 18 Desember 2026 = 2026-12-18',
            '- Sabtu, 19 Desember 2026 = 2026-12-19',
            '- Minggu, 20 Desember 2026 = 2026-12-20',
        ]);
    });

    it('starts every day line with the weekday, each weekday at most once per week', () => {
        for (const iso of ['2026-12-07T03:00:00.000Z', '2026-12-09T03:00:00.000Z', '2026-12-13T03:00:00.000Z']) {
            const all = lines(iso);
            const nextWeek = all.slice(all.indexOf('Pekan depan:') + 1).map((line) => line.split(',')[0]);
            expect(nextWeek).toEqual(['- Senin', '- Selasa', '- Rabu', '- Kamis', '- Jumat', '- Sabtu', '- Minggu']);
            const thisWeek = all.slice(all.indexOf('Pekan ini:') + 1, all.indexOf('Pekan depan:')).map((line) => line.split(',')[0]);
            expect(new Set(thisWeek).size).toBe(thisWeek.length);
        }
    });

    it('handles a Monday (a full week left) and a Sunday (only today left)', () => {
        const monday = lines('2026-12-07T03:00:00.000Z');
        expect(monday.indexOf('Pekan depan:') - monday.indexOf('Pekan ini:')).toBe(8);
        expect(days('2026-12-07T03:00:00.000Z')).toHaveLength(14);

        expect(lines('2026-12-13T03:00:00.000Z').slice(2, 7)).toEqual([
            'Pekan ini:',
            '- Minggu, 13 Desember 2026 = 2026-12-13 (hari ini)',
            'Pekan depan:',
            '- Senin, 14 Desember 2026 = 2026-12-14 (besok)',
            '- Selasa, 15 Desember 2026 = 2026-12-15 (lusa)',
        ]);
        expect(days('2026-12-13T03:00:00.000Z')).toHaveLength(8);
    });

    it('uses the WIB calendar date, not the UTC one', () => {
        // 17.30 UTC on the 9th is 00.30 WIB on the 10th.
        expect(lines('2026-12-09T17:30:00.000Z')[0]).toContain('Kamis, 10 Desember 2026 pukul 00.30 WIB');
        expect(days('2026-12-09T17:30:00.000Z').slice(0, 2)).toEqual([
            '- Kamis, 10 Desember 2026 = 2026-12-10 (hari ini)',
            '- Jumat, 11 Desember 2026 = 2026-12-11 (besok)',
        ]);
        // 16.59 UTC is still 23.59 WIB on the 9th.
        expect(lines('2026-12-09T16:59:00.000Z')[0]).toContain('Rabu, 9 Desember 2026 pukul 23.59 WIB');
        expect(days('2026-12-09T16:59:00.000Z')[0]).toBe('- Rabu, 9 Desember 2026 = 2026-12-09 (hari ini)');
    });

    it('rolls over the month, the year and a leap day', () => {
        expect(days('2026-12-31T03:00:00.000Z').slice(0, 3)).toEqual([
            '- Kamis, 31 Desember 2026 = 2026-12-31 (hari ini)',
            '- Jumat, 1 Januari 2027 = 2027-01-01 (besok)',
            '- Sabtu, 2 Januari 2027 = 2027-01-02 (lusa)',
        ]);
        expect(days('2027-02-28T03:00:00.000Z')[1]).toBe('- Senin, 1 Maret 2027 = 2027-03-01 (besok)');
        expect(days('2028-02-28T03:00:00.000Z').slice(1, 3)).toEqual([
            '- Selasa, 29 Februari 2028 = 2028-02-29 (besok)',
            '- Rabu, 1 Maret 2028 = 2028-03-01 (lusa)',
        ]);
    });
});
