import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase, type FakeSupabase, type Resolver } from '@/lib/whatsapp/__tests__/fakeSupabase';

// KEA-7 isolation (owner decision D40, design appendix D). The env-configured
// integrations (Zoom account, Resend sender, meeting recipients) are the
// default org's (Sailendra's). With the real org_features reader:
//   - a non-default org with EVERY feature on and an empty config never calls
//     Zoom, Resend or the sales WhatsApp notice with those env values: its
//     booking keeps "link menyusul", its proposal is saved with a skipped
//     reason, and zoom-check never reaches Zoom;
//   - the default org with its seeded rows (migration 0076) behaves exactly as
//     before.
// The AI's refusal of meeting tools while the meetings feature is off is pinned
// in lib/ai/__tests__/rag-meetings.test.ts. Fake ids, keys and addresses only.

const DEFAULT_ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const OTHER_ORG = 'bbbbbbbb-0000-4000-8000-00000000000b';
const PHONE = '628123456789';
// A future Tuesday, 14:00 WIB, within the 30-day booking horizon of "now" below.
const SLOT = '2030-06-04T14:00:00+07:00';

const h = vi.hoisted(() => ({
    fake: null as unknown as { client: Record<string, unknown> },
    callerOrg: '',
    createZoomMeeting: vi.fn(),
    sendMeetingInvite: vi.fn(),
    notifySalesWhatsApp: vi.fn(),
    resendKeys: [] as string[],
    resendSend: vi.fn(),
    requireFeature: vi.fn(),
}));

vi.mock('@/lib/whatsapp/webhook/service-client', () => ({ serviceRoleClient: () => h.fake.client }));
vi.mock('@/lib/supabase/service', () => ({ createServiceOrServerClient: async () => h.fake.client }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => h.fake.client }));
vi.mock('@/lib/ops/events', () => ({ recordOpsEvent: vi.fn() }));
// As if every ZOOM_* env var were set (the real getZoomConfig reads them).
vi.mock('@/lib/zoom/client', () => ({
    getZoomConfig: () => ({ accountId: 'acct-palsu', clientId: 'cid-palsu', clientSecret: 'secret-palsu', hostUser: 'me' }),
    createZoomMeeting: h.createZoomMeeting,
}));
vi.mock('@/lib/meetings/notify', () => ({ sendMeetingInvite: h.sendMeetingInvite }));
vi.mock('@/lib/meetings/notify-whatsapp', () => ({ notifySalesWhatsApp: h.notifySalesWhatsApp }));
vi.mock('resend', () => ({
    Resend: class {
        emails = { send: h.resendSend };
        constructor(key: string) {
            h.resendKeys.push(key);
        }
    },
}));
// The route gate with the real switch read: a member of h.callerOrg, allowed
// only while that org has the feature on.
vi.mock('@/lib/settings/org-context', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/org-context')>();
    return { accessDeniedResponse: actual.accessDeniedResponse, requireFeature: h.requireFeature };
});

import { scheduleMeeting } from '@/lib/ai/tools';
import { sendProposalEmail } from '@/lib/proposals/send';
import { getOrgFeature, resetOrgFeaturesCache } from '@/lib/settings/org-features';
import { FEATURE_NOT_ENABLED_MESSAGE } from '@/lib/settings/org-access';
import { GET as zoomCheckGET } from '@/app/api/meetings/zoom-check/route';

type Row = { org_id: string; feature: string; enabled: boolean; config: unknown };

// The 0076 seed of the default org, and a tenant with every switch on and nothing configured.
const ROWS: Row[] = [
    ...['email', 'meetings', 'zoom', 'digest'].map((feature) => ({ org_id: DEFAULT_ORG, feature, enabled: true, config: {} })),
    { org_id: DEFAULT_ORG, feature: 'proposals', enabled: true, config: { ref_prefix: 'SLDR', ai_promise: 'Siap kak.' } },
    ...['email', 'proposals', 'meetings', 'zoom', 'digest', 'ai_followups'].map((feature) => ({
        org_id: OTHER_ORG,
        feature,
        enabled: true,
        config: {},
    })),
];

const CHAT = {
    contact_name: 'Budi',
    company: 'PT Maju',
    event_interest: 'Gathering',
    email: 'budi@contoh.test',
    lead_stage: 'quoted',
    notes: null,
};

const eqValue = (filters: Array<[string, string, unknown]>, col: string) => filters.find(([op, c]) => op === 'eq' && c === col)?.[2];

// The rows the reader sees; a test may switch one off before its first read.
let rows: Row[];
const switchOff = (orgId: string, feature: string) => {
    rows = rows.map((r) => (r.org_id === orgId && r.feature === feature ? { ...r, enabled: false } : r));
};

const resolve: Resolver = (call) => {
    switch (call.table) {
        case 'org_features':
            return { data: rows.filter((r) => r.org_id === eqValue(call.filters, 'org_id')), error: null };
        case 'platform_settings':
            return { data: { value: DEFAULT_ORG }, error: null };
        case 'business_profiles':
            return { data: eqValue(call.filters, 'org_id') === DEFAULT_ORG ? { business_name: 'Sailendra Organizer' } : null, error: null };
        case 'whatsapp_chats':
            return call.op === 'select' ? { data: CHAT, error: null } : { data: [{ lead_stage: 'scheduled' }], error: null };
        case 'proposals':
            return call.op === 'select'
                ? {
                      data: {
                          id: 'p1',
                          lead_phone: PHONE,
                          source: 'uploaded',
                          file_path: 'org/628123456789/p1.pdf',
                          intro_note: null,
                          proposal_ref: 'SLDR-20300601-6789-ABCD',
                          sent_at: null,
                      },
                      error: null,
                  }
                : { data: { id: 'p1' }, error: null };
        default:
            return { data: null, error: null };
    }
};

let fake: FakeSupabase;
const fetchMock = vi.fn();

beforeEach(() => {
    vi.clearAllMocks();
    resetOrgFeaturesCache();
    rows = ROWS;
    h.resendKeys = [];
    fake = makeFakeSupabase({
        resolve,
        rpc: (name) =>
            name === 'reserve_meeting_slot'
                ? { data: { meeting_id: 'm1', created: true, full: false, conflict: false, customer_limit: false }, error: null }
                : { data: null, error: null },
    });
    fake.client.storage = {
        from: () => ({ download: async () => ({ data: new Blob([new Uint8Array([37, 80, 68, 70])]), error: null }) }),
    };
    h.fake = fake;

    h.createZoomMeeting.mockResolvedValue({ joinUrl: 'https://zoom.example/j/1', meetingId: '1', password: null, startUrl: null });
    h.sendMeetingInvite.mockResolvedValue({ sent: true, recipients: ['budi@contoh.test'] });
    h.notifySalesWhatsApp.mockResolvedValue({ sent: true, recipients: ['620000000009'] });
    h.resendSend.mockResolvedValue({ data: { id: 'email-1' }, error: null });
    h.requireFeature.mockImplementation(async (key: 'zoom' | 'proposals') =>
        (await getOrgFeature(h.callerOrg, key)).enabled
            ? { ok: true, supabase: fake.client, userId: 'user-1', orgId: h.callerOrg, role: 'owner' }
            : { ok: false, status: 403, error: FEATURE_NOT_ENABLED_MESSAGE }
    );

    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockRejectedValue(new Error('stop'));
    vi.stubEnv('RESEND_API_KEY', 're_palsu');
    vi.stubEnv('SAILENDRA_FROM_EMAIL', 'Pengirim Default <halo@default.test>');
    vi.stubEnv('ZOOM_ACCOUNT_ID', 'acct-palsu');
    vi.stubEnv('ZOOM_CLIENT_ID', 'cid-palsu');
    vi.stubEnv('ZOOM_CLIENT_SECRET', 'secret-palsu');

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-06-01T08:00:00+07:00'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

const book = async (orgId: string) => JSON.parse(await scheduleMeeting(orgId, PHONE, SLOT, null));
const sendProposal = (orgId: string) => sendProposalEmail({ orgId, phoneNumber: PHONE, proposalId: 'p1' });

describe("a non-default org with every feature on and an empty config never uses the default org's env (KEA-7)", () => {
    it('books the meeting with "link menyusul": no Zoom room, no invite email, no sales WhatsApp', async () => {
        const out = await book(OTHER_ORG);
        expect(out).toMatchObject({ ok: true, join_url: null, link_status: 'pending', sales_wa_notified: false });
        expect(h.createZoomMeeting).not.toHaveBeenCalled();
        expect(h.sendMeetingInvite).not.toHaveBeenCalled();
        expect(h.notifySalesWhatsApp).not.toHaveBeenCalled();
    });

    it('saves the proposal as skipped: Resend is never called with the env key or sender', async () => {
        await expect(sendProposal(OTHER_ORG)).resolves.toMatchObject({
            ok: true,
            sent: false,
            skipped_reason: 'email sender not configured for this org',
        });
        expect(h.resendKeys).toEqual([]);
        expect(h.resendSend).not.toHaveBeenCalled();
    });

    it('zoom-check passes the zoom gate but never reaches Zoom', async () => {
        h.callerOrg = OTHER_ORG;
        const res = await zoomCheckGET(new Request('http://localhost/api/meetings/zoom-check?create=1'));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ config: { configComplete: false }, token: { attempted: false } });
        expect(h.requireFeature).toHaveBeenCalledWith('zoom');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('an org without the zoom feature is refused by the gate', async () => {
        h.callerOrg = 'cccccccc-0000-4000-8000-00000000000c';
        const res = await zoomCheckGET(new Request('http://localhost/api/meetings/zoom-check'));
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: FEATURE_NOT_ENABLED_MESSAGE });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('the default org with its seeded rows behaves as before', () => {
    it('books with a Zoom room, the invite email and the sales WhatsApp', async () => {
        const out = await book(DEFAULT_ORG);
        expect(out).toMatchObject({ ok: true, join_url: 'https://zoom.example/j/1', link_status: 'created' });
        expect(h.createZoomMeeting).toHaveBeenCalledTimes(1);
        expect(h.sendMeetingInvite).toHaveBeenCalledTimes(1);
        expect(h.notifySalesWhatsApp).toHaveBeenCalledWith(DEFAULT_ORG, expect.objectContaining({ joinUrl: 'https://zoom.example/j/1' }));
    });

    it('emails the proposal from the env sender, with the same subject', async () => {
        await expect(sendProposal(DEFAULT_ORG)).resolves.toMatchObject({ ok: true, sent: true, email_id: 'email-1' });
        expect(h.resendKeys).toEqual(['re_palsu']);
        expect(h.resendSend).toHaveBeenCalledWith(
            expect.objectContaining({
                from: 'Pengirim Default <halo@default.test>',
                to: ['budi@contoh.test'],
                subject: 'Penawaran Awal Acara dari Sailendra Organizer (SLDR-20300601-6789-ABCD)',
            })
        );
    });

    it('zoom-check probes the env Zoom account', async () => {
        h.callerOrg = DEFAULT_ORG;
        await zoomCheckGET(new Request('http://localhost/api/meetings/zoom-check')).catch(() => undefined);
        expect(fetchMock).toHaveBeenCalled();
        expect(String(fetchMock.mock.calls[0][0])).toContain('account_id=acct-palsu');
    });
});

// Each env fallback follows its own feature: switching one off for the
// default org stops exactly the integration behind it.
describe('the default org with one feature switched off stops using that env integration', () => {
    it('email off: the booking still gets its Zoom room, but no invite email and no proposal email', async () => {
        switchOff(DEFAULT_ORG, 'email');
        const out = await book(DEFAULT_ORG);
        expect(out).toMatchObject({ ok: true, join_url: 'https://zoom.example/j/1', link_status: 'created' });
        expect(h.createZoomMeeting).toHaveBeenCalledTimes(1);
        expect(h.sendMeetingInvite).not.toHaveBeenCalled();

        await expect(sendProposal(DEFAULT_ORG)).resolves.toMatchObject({
            ok: true,
            sent: false,
            skipped_reason: 'email sender not configured for this org',
        });
        expect(h.resendKeys).toEqual([]);
        expect(h.resendSend).not.toHaveBeenCalled();
    });

    it('zoom off (meetings on): the booking keeps "link menyusul" and Zoom is never called', async () => {
        switchOff(DEFAULT_ORG, 'zoom');
        const out = await book(DEFAULT_ORG);
        expect(out).toMatchObject({ ok: true, join_url: null, link_status: 'pending' });
        expect(h.createZoomMeeting).not.toHaveBeenCalled();
        expect(h.sendMeetingInvite).not.toHaveBeenCalled();
        expect(h.notifySalesWhatsApp).toHaveBeenCalledWith(DEFAULT_ORG, expect.objectContaining({ joinUrl: null }));
    });
});
