import { BOOKING_STATUS_VALUES, type BookingStatus } from '@/lib/bookings/schema';

// Side effects of an order status transition, decided purely from the OLD
// status (read from the DB, never from the client) and the NEW status. Used by
// updateOrderStatus (app/dashboard/orders/actions.ts) — kept pure so the rules
// are unit-testable.
//
//   → paid (from anything but paid): reduce stock
//   → cancelled (from anything but cancelled): return stock if the order had
//     been paid/shipped
//   no-op transitions (old === new) never trigger anything.
//
// A status change no longer messages the customer on WhatsApp: the texts were
// a shop's ("pcs", "segera dikirim", a 1-3 day refund promise) and went out
// without asking. Owner decision 2026-12-11 (audit UXA-101): the staff write
// to the customer themselves.

export interface StatusSideEffects {
    reduceStock: boolean;
    returnStock: boolean;
}

const NONE: StatusSideEffects = { reduceStock: false, returnStock: false };

export function isBookingStatus(value: unknown): value is BookingStatus {
    return typeof value === 'string' && (BOOKING_STATUS_VALUES as readonly string[]).includes(value);
}

export function planStatusSideEffects(
    oldStatus: string | null,
    newStatus: string,
): StatusSideEffects {
    if (oldStatus === newStatus) return NONE;
    if (newStatus === 'paid') {
        return { reduceStock: true, returnStock: false };
    }
    if (newStatus === 'cancelled') {
        return {
            reduceStock: false,
            returnStock: oldStatus === 'paid' || oldStatus === 'shipped',
        };
    }
    return NONE;
}
