import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactElement } from 'react';

// DashboardLayout session handling (KEA-2, F1-B item 1). The layout must send
// the user to /login ONLY when there is genuinely no session (401). When the
// session cannot be verified right now (503) the proxy may still see the user
// as signed in and bounce /login back to /dashboard — a redirect loop — so the
// layout throws to the error boundary instead. A signed-in non-member (403) or
// a failed membership lookup (500) renders with orgId null. A member also gets
// the org's own business name in the nav (D42), read with the user's client.

const h = vi.hoisted(() => ({
    access: { ok: true } as Record<string, unknown>,
    getBusinessName: vi.fn(async () => 'Toko Contoh' as string | null),
    redirect: vi.fn((url: string) => {
        // next/navigation's redirect() never returns.
        throw new Error(`NEXT_REDIRECT ${url}`);
    }),
}));

vi.mock('next/headers', () => ({
    cookies: async () => ({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({ redirect: h.redirect }));
vi.mock('@/lib/settings/org-context', () => ({
    requireOrgContext: vi.fn(async () => h.access),
}));
vi.mock('@/lib/settings/business-profile', () => ({ getBusinessName: h.getBusinessName }));
vi.mock('@/components/sidebar', () => ({ Sidebar: () => null }));
vi.mock('@/components/mobile-nav', () => ({ MobileNav: () => null }));
vi.mock('@/components/nav-progress', () => ({ NavProgress: () => null }));
vi.mock('@/components/notifications/notification-provider', () => ({
    NotificationProvider: () => null,
}));
vi.mock('@/components/realtime/org-realtime-provider', () => ({ OrgRealtimeProvider: () => null }));
vi.mock('@/components/current-org-provider', () => ({ CurrentOrgProvider: () => null }));

import DashboardLayout from '@/app/dashboard/layout';
import { CurrentOrgProvider } from '@/components/current-org-provider';
import { Sidebar } from '@/components/sidebar';
import { MobileNav } from '@/components/mobile-nav';

const render = () => DashboardLayout({ children: null }) as Promise<ReactElement<{ orgId: string | null }>>;

// The element of the given component type in the (unrendered) layout tree.
function findProps(node: unknown, type: unknown): Record<string, unknown> | undefined {
    if (Array.isArray(node)) {
        for (const n of node) {
            const found = findProps(n, type);
            if (found) return found;
        }
        return undefined;
    }
    if (!node || typeof node !== 'object' || !('props' in node)) return undefined;
    const el = node as ReactElement<Record<string, unknown>>;
    return el.type === type ? el.props : findProps(el.props.children, type);
}

beforeEach(() => {
    h.redirect.mockClear();
    h.getBusinessName.mockClear();
});

describe('DashboardLayout', () => {
    it('redirects to /login when there is no session (401)', async () => {
        h.access = { ok: false, status: 401, error: 'Unauthorized' };
        await expect(render()).rejects.toThrow('NEXT_REDIRECT /login');
        expect(h.redirect).toHaveBeenCalledWith('/login');
    });

    it('throws to the error page — no /login redirect — when the session cannot be verified (503)', async () => {
        h.access = { ok: false, status: 503, error: 'Sesi tidak dapat diverifikasi' };
        await expect(render()).rejects.toThrow('Sesi tidak dapat diverifikasi');
        expect(h.redirect).not.toHaveBeenCalled();
    });

    it.each([403, 500])('renders with orgId null for a signed-in user without an org (%i)', async (status) => {
        h.access = { ok: false, status, error: 'x' };
        const el = await render();
        expect(h.redirect).not.toHaveBeenCalled();
        expect(el.type).toBe(CurrentOrgProvider);
        expect(el.props.orgId).toBeNull();
        expect(h.getBusinessName).not.toHaveBeenCalled();
        expect(findProps(el, Sidebar)?.businessName).toBeNull();
    });

    it("passes a member's org to the client provider", async () => {
        h.access = { ok: true, orgId: 'org-1', userId: 'user-1', role: 'owner' };
        const el = await render();
        expect(h.redirect).not.toHaveBeenCalled();
        expect(el.type).toBe(CurrentOrgProvider);
        expect(el.props.orgId).toBe('org-1');
    });

    it("reads the member's business name with the user's client and passes it to the rail and the mobile nav (D42)", async () => {
        const supabase = { tag: 'user-client' };
        h.access = { ok: true, orgId: 'org-1', userId: 'user-1', role: 'owner', supabase };
        const el = await render();
        expect(h.getBusinessName).toHaveBeenCalledWith(supabase, 'org-1');
        expect(findProps(el, Sidebar)?.businessName).toBe('Toko Contoh');
        expect(findProps(el, MobileNav)?.businessName).toBe('Toko Contoh');
    });
});
