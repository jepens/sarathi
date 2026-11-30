// Where /auth/confirm (app/auth/confirm/route.ts) sends the user after a
// successful verifyOtp. Pure, so the open-redirect guard is unit-tested.

const DEFAULT_PATH = '/dashboard';

// Invite and password-reset links land on the set-password page whatever
// `next` says: the user has no (known) password yet, and a link must not be
// able to skip that step.
const SET_PASSWORD_PATH = '/auth/set-password';

/** Reduce an incoming `next` (full URL or path) to a safe same-origin path. */
export function safeNextPath(next: string | null): string {
    if (!next) return DEFAULT_PATH;
    try {
        // Protocol-relative ("//host") would be an open redirect → reject.
        if (next.startsWith('//')) return DEFAULT_PATH;
        if (next.startsWith('/')) return next;
        // A non-http scheme has an opaque pathname (`x:.evil.example/a`
        // → `.evil.example/a`), so accept only a real absolute path.
        const u = new URL(next);
        const p = u.pathname + u.search;
        return p.startsWith('/') && !p.startsWith('//') ? p : DEFAULT_PATH;
    } catch {
        return DEFAULT_PATH;
    }
}

/** The same-origin path to redirect to after confirming a link of `type`. */
export function confirmRedirectPath(type: string | null, next: string | null): string {
    if (type === 'invite' || type === 'recovery') return SET_PASSWORD_PATH;
    return safeNextPath(next);
}
