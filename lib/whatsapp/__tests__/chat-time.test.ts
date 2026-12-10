import { describe, expect, it } from 'vitest';
import { formatChatListTime, formatClock, formatDayLabel } from '../chat-time';

// Dates are built from local parts (year, monthIndex, day, hour, minute), so
// the expectations hold in any time zone the tests run in.
const NOW = new Date(2026, 11, 9, 14, 5); // Wednesday 9 December 2026, 14.05

describe('formatClock', () => {
    it('writes hours and minutes the Indonesian way, with a dot', () => {
        expect(formatClock(new Date(2026, 11, 9, 9, 7))).toBe('09.07');
        expect(formatClock(new Date(2026, 11, 9, 23, 36))).toBe('23.36');
    });

    it('returns an empty string for an invalid date', () => {
        expect(formatClock(new Date('bukan tanggal'))).toBe('');
    });
});

describe('formatChatListTime', () => {
    it('shows the clock for a message from today', () => {
        expect(formatChatListTime(new Date(2026, 11, 9, 0, 1), NOW)).toBe('00.01');
    });

    it('says Kemarin for yesterday, even one minute before midnight', () => {
        expect(formatChatListTime(new Date(2026, 11, 8, 23, 59), NOW)).toBe('Kemarin');
    });

    it('names the day for the six days before yesterday', () => {
        expect(formatChatListTime(new Date(2026, 11, 7, 10, 0), NOW)).toBe('Senin');
        expect(formatChatListTime(new Date(2026, 11, 3, 10, 0), NOW)).toBe('Kamis');
    });

    it('shows a short date from a week back', () => {
        expect(formatChatListTime(new Date(2026, 11, 2, 10, 0), NOW)).toBe('02/12/26');
        expect(formatChatListTime(new Date(2026, 10, 30, 16, 31), NOW)).toBe('30/11/26');
    });

    it('shows the clock when the device clock is behind the message', () => {
        expect(formatChatListTime(new Date(2026, 11, 10, 8, 0), NOW)).toBe('08.00');
    });

    it('returns an empty string for an invalid date', () => {
        expect(formatChatListTime(new Date('bukan tanggal'), NOW)).toBe('');
    });
});

describe('formatDayLabel', () => {
    it('says Hari ini and Kemarin', () => {
        expect(formatDayLabel(new Date(2026, 11, 9, 0, 0), NOW)).toBe('Hari ini');
        expect(formatDayLabel(new Date(2026, 11, 8, 12, 0), NOW)).toBe('Kemarin');
    });

    it('names the day for the six days before yesterday', () => {
        expect(formatDayLabel(new Date(2026, 11, 7, 12, 0), NOW)).toBe('Senin');
    });

    it('writes the full date in Indonesian from a week back', () => {
        expect(formatDayLabel(new Date(2026, 10, 30, 12, 0), NOW)).toBe('30 November 2026');
        expect(formatDayLabel(new Date(2026, 11, 1, 12, 0), NOW)).toBe('1 Desember 2026');
    });

    it('writes the full date for a day after today', () => {
        expect(formatDayLabel(new Date(2026, 11, 10, 12, 0), NOW)).toBe('10 Desember 2026');
    });
});
