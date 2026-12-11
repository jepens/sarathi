import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// Every sign-out in the app ends only the current device's session (audit
// 2026-12-11, KEA-104). supabase-js signOut() defaults to scope 'global',
// which logs out every device of the account: with one login shared by a
// tenant's staff (IJK, D41), one person's "Keluar" would log out everybody.

const ROOTS = ['app', 'components', 'lib'];

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : sourceFiles(full);
        return /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
}

describe('signOut scope', () => {
    const calls = ROOTS.flatMap((root) => sourceFiles(join(process.cwd(), root)))
        .flatMap((file) => {
            const text = readFileSync(file, 'utf8');
            // Also catches a destructured `auth.signOut(` and a chain broken over
            // lines; not `auth.admin.signOut(jwt)`, which is a different call.
            return [...text.matchAll(/\bauth\s*\.\s*signOut\(([^)]*)\)/g)].map((m) => ({
                file: relative(process.cwd(), file),
                args: m[1],
            }));
        });

    it('finds the sign-out calls (the scan itself works)', () => {
        expect(calls.length).toBeGreaterThan(0);
    });

    it("every call passes scope 'local'", () => {
        const global = calls.filter((c) => !/scope:\s*["']local["']/.test(c.args));
        expect(global).toEqual([]);
    });
});
