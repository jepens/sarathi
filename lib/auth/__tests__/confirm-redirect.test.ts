import { describe, it, expect } from 'vitest';
import { confirmRedirectPath, safeNextPath } from '@/lib/auth/confirm-redirect';

// /auth/confirm must send invite and recovery links to the set-password page
// whatever `next` says, and must never redirect off-origin.
describe('confirmRedirectPath', () => {
    for (const type of ['invite', 'recovery']) {
        for (const next of [null, '/dashboard', 'https://evil.example/x']) {
            it(`${type} with next=${String(next)} → /auth/set-password`, () => {
                expect(confirmRedirectPath(type, next)).toBe('/auth/set-password');
            });
        }
    }

    it('email with a same-origin path keeps the path', () => {
        expect(confirmRedirectPath('email', '/x')).toBe('/x');
    });

    it('email with a protocol-relative next falls back to /dashboard', () => {
        expect(confirmRedirectPath('email', '//evil.example')).toBe('/dashboard');
    });

    it('email with a full URL keeps only its pathname + search', () => {
        expect(confirmRedirectPath('email', 'https://evil.example/a/b?c=1')).toBe('/a/b?c=1');
    });

    it('a non-http scheme whose pathname is not a path falls back to /dashboard', () => {
        expect(confirmRedirectPath('magiclink', 'x:.evil.example/a')).toBe('/dashboard');
        expect(confirmRedirectPath('email', 'x:@evil.example')).toBe('/dashboard');
    });

    it('email with no next goes to /dashboard', () => {
        expect(confirmRedirectPath('email', null)).toBe('/dashboard');
    });

    it('a missing type follows next like any other type', () => {
        expect(confirmRedirectPath(null, '/x')).toBe('/x');
    });
});

describe('safeNextPath', () => {
    it('an unparsable value falls back to /dashboard', () => {
        expect(safeNextPath('not a url')).toBe('/dashboard');
    });

    it('an empty string falls back to /dashboard', () => {
        expect(safeNextPath('')).toBe('/dashboard');
    });
});
