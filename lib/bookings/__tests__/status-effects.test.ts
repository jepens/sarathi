import { describe, it, expect } from 'vitest';
import { isBookingStatus, planStatusSideEffects } from '@/lib/bookings/status-effects';

// Rules updateOrderStatus applies after a REAL status change (KEA-19): stock
// only. A status change no longer messages the customer (owner decision
// 2026-12-11, audit UXA-101).

describe('planStatusSideEffects', () => {
    it('payment: reduce stock', () => {
        expect(planStatusSideEffects('pending', 'paid')).toEqual({ reduceStock: true, returnStock: false });
    });

    it('cancelling a paid/shipped order returns stock', () => {
        for (const old of ['paid', 'shipped']) {
            expect(planStatusSideEffects(old, 'cancelled')).toEqual({ reduceStock: false, returnStock: true });
        }
    });

    it('cancelling an unpaid order changes nothing else', () => {
        expect(planStatusSideEffects('pending', 'cancelled')).toEqual({ reduceStock: false, returnStock: false });
        expect(planStatusSideEffects(null, 'cancelled')).toEqual({ reduceStock: false, returnStock: false });
    });

    it('no-op transitions and other statuses do nothing', () => {
        const none = { reduceStock: false, returnStock: false };
        expect(planStatusSideEffects('paid', 'paid')).toEqual(none);
        expect(planStatusSideEffects('cancelled', 'cancelled')).toEqual(none);
        expect(planStatusSideEffects('paid', 'shipped')).toEqual(none);
        expect(planStatusSideEffects('scheduled', 'completed')).toEqual(none);
    });
});

describe('isBookingStatus', () => {
    it('accepts the known statuses only', () => {
        expect(isBookingStatus('paid')).toBe(true);
        expect(isBookingStatus('scheduled')).toBe(true);
        expect(isBookingStatus('refunded')).toBe(false);
        expect(isBookingStatus(undefined)).toBe(false);
    });
});
