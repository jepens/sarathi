import { describe, it, expect } from 'vitest';
import {
    decideOrgContext,
    decideOrgMembership,
    FEATURE_NOT_ENABLED_MESSAGE,
    INTEGRATION_NOT_CONFIGURED_MESSAGE,
    NO_ORG_MESSAGE,
    NOT_SIGNED_IN_MESSAGE,
    ORG_LOOKUP_FAILED_MESSAGE,
    toOrgRole,
} from '@/lib/settings/org-access';

// The Fase 0 containment rules (KEA-2): a signed-in user operates only the org
// they are a member of. The optional features (proposals, Zoom) are gated on
// the org's switch (requireFeature, D40; tested in org-context.test.ts), and
// WhatsApp has its own gate (lib/whatsapp/integration.ts, 2.2b).

const PILOT_ORG = '0b0e6c1e-1111-4222-8333-444455556666';

describe('decideOrgMembership', () => {
    it('401 when not signed in', () => {
        expect(decideOrgMembership({ signedIn: false, orgId: null })).toEqual({
            ok: false,
            status: 401,
            error: NOT_SIGNED_IN_MESSAGE,
        });
        // User-facing copy is Bahasa Indonesia, not a bare English status.
        expect(NOT_SIGNED_IN_MESSAGE).toBe('Sesi tidak valid — silakan login ulang.');
    });

    it('403 when signed in but not a member of any org', () => {
        expect(decideOrgMembership({ signedIn: true, orgId: null })).toEqual({
            ok: false,
            status: 403,
            error: NO_ORG_MESSAGE,
        });
    });

    it('passes the member org through', () => {
        expect(decideOrgMembership({ signedIn: true, orgId: PILOT_ORG })).toEqual({
            ok: true,
            orgId: PILOT_ORG,
        });
    });
});

describe('decideOrgContext', () => {
    const member = { orgId: PILOT_ORG, role: 'admin' as const };

    it('401 without a verified session — membership is never consulted', () => {
        expect(decideOrgContext({ userId: null, membership: member })).toEqual({
            ok: false,
            status: 401,
            error: NOT_SIGNED_IN_MESSAGE,
        });
        expect(
            decideOrgContext({ userId: null, membership: null, lookupFailed: true })
        ).toMatchObject({ ok: false, status: 401 });
    });

    it('403 when signed in without any membership (no default-org fallback)', () => {
        expect(decideOrgContext({ userId: 'user-1', membership: null })).toEqual({
            ok: false,
            status: 403,
            error: NO_ORG_MESSAGE,
        });
    });

    it('500 when the membership lookup itself failed (never "no org")', () => {
        expect(
            decideOrgContext({ userId: 'user-1', membership: null, lookupFailed: true })
        ).toEqual({ ok: false, status: 500, error: ORG_LOOKUP_FAILED_MESSAGE });
    });

    it('returns user, org and role for a member', () => {
        expect(decideOrgContext({ userId: 'user-1', membership: member })).toEqual({
            ok: true,
            userId: 'user-1',
            orgId: PILOT_ORG,
            role: 'admin',
        });
    });
});

describe('toOrgRole', () => {
    it('keeps known roles and downgrades anything else to staff', () => {
        expect(toOrgRole('owner')).toBe('owner');
        expect(toOrgRole('admin')).toBe('admin');
        expect(toOrgRole('staff')).toBe('staff');
        expect(toOrgRole('superuser')).toBe('staff');
        expect(toOrgRole(null)).toBe('staff');
    });
});

describe('refusal messages', () => {
    it('are Bahasa Indonesia and point a tenant to the Sarathi team', () => {
        expect(FEATURE_NOT_ENABLED_MESSAGE).toBe('Fitur ini belum aktif untuk organisasi Anda. Hubungi tim Sarathi.');
        expect(INTEGRATION_NOT_CONFIGURED_MESSAGE.whatsapp).toBe(
            'Integrasi WhatsApp belum dikonfigurasi untuk organisasi ini.'
        );
    });
});
