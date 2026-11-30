import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase, type FakeSupabase, type Resolver } from '@/lib/whatsapp/__tests__/fakeSupabase';
import { GENERIC_BUSINESS_PROFILE } from '@/lib/settings/business-profile';

// KEA-7 isolation (owner decision D40, design appendix D and E "PR-6" and
// "PR-7"). The env-configured integrations (Zoom account, Resend sender,
// meeting and digest recipients) are the default org's (Sailendra's). With the
// real org_features reader and resolvers, the real invite email, the real
// sales WhatsApp notice and the real morning digest (Resend, Meta and the Zoom
// client mocked at their edge):
//   - a non-default org with EVERY feature on and an empty config never calls
//     Zoom, Resend or Meta with those env values: its booking keeps "link
//     menyusul", its proposal is saved with a skipped reason, zoom-check
//     never reaches Zoom, and it gets no digest;
//   - an org with its own settings books with its own Zoom account, emails
//     from its own sender to its own sales and tells its own sales numbers;
//   - the default org with its seeded rows (migration 0076) behaves exactly as
//     before.
// The AI's refusal of meeting tools while the meetings feature is off is pinned
// in lib/ai/__tests__/rag-meetings.test.ts. Fake ids, keys and addresses only.

const DEFAULT_ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const OTHER_ORG = 'bbbbbbbb-0000-4000-8000-00000000000b';
const TENANT_ORG = 'dddddddd-0000-4000-8000-00000000000d';
const PHONE = '628123456789';
// A future Tuesday, 14:00 WIB, within the 30-day booking horizon of "now" below.
const SLOT = '2030-06-04T14:00:00+07:00';
const TENANT_SECRET = 'rahasia-cahaya';

const h = vi.hoisted(() => ({
    fake: null as unknown as { client: Record<string, unknown> },
    callerOrg: '',
    createZoomMeeting: vi.fn(),
    resendKeys: [] as string[],
    resendSend: vi.fn(),
    sendTemplateMessage: vi.fn(),
    getOrgWhatsAppCreds: vi.fn(),
    requireFeature: vi.fn(),
    computeFollowup: vi.fn(),
}));

vi.mock('@/lib/whatsapp/webhook/service-client', () => ({ serviceRoleClient: () => h.fake.client }));
vi.mock('@/lib/supabase/service', () => ({ createServiceOrServerClient: async () => h.fake.client }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => h.fake.client }));
vi.mock('@/lib/ops/events', () => ({ recordOpsEvent: vi.fn() }));
vi.mock('@/lib/zoom/client', () => ({ createZoomMeeting: h.createZoomMeeting }));
vi.mock('@/lib/whatsapp/templates', () => ({ sendTemplateMessage: h.sendTemplateMessage }));
vi.mock('@/lib/followup/compute', () => ({ computeFollowup: h.computeFollowup }));
vi.mock('@/lib/whatsapp/credentials', async () => {
    const { WhatsAppNotConfiguredError } = await import('@/lib/whatsapp/wa-creds');
    return { getOrgWhatsAppCreds: h.getOrgWhatsAppCreds, WhatsAppNotConfiguredError };
});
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
import { maybeSendFollowupDigest } from '@/lib/followup/digest';
import { sendProposalEmail } from '@/lib/proposals/send';
import { getOrgFeature, resetOrgFeaturesCache } from '@/lib/settings/org-features';
import { FEATURE_NOT_ENABLED_MESSAGE } from '@/lib/settings/org-access';
import { GET as zoomCheckGET } from '@/app/api/meetings/zoom-check/route';

type Row = { org_id: string; feature: string; enabled: boolean; config: unknown };

const TENANT_CONFIG: Record<string, unknown> = {
    email: { from: 'Tim Cahaya <halo@cahaya.test>', reply_to: 'sales@cahaya.test' },
    meetings: {
        duration_min: 60,
        sales_emails: ['sales@cahaya.test'],
        notify_wa: ['620000000007'],
        notify_template: 'cahaya_meeting',
        notify_lang: 'id',
    },
    zoom: { account_id: 'acct-cahaya', client_id: 'cid-cahaya', host_user: 'host@cahaya.test' },
};

// The 0076 seed of the default org, a tenant with every switch on and nothing
// configured, and a tenant with its own email, meeting and Zoom settings.
const ROWS: Row[] = [
    ...['email', 'meetings', 'zoom', 'digest'].map((feature) => ({ org_id: DEFAULT_ORG, feature, enabled: true, config: {} })),
    { org_id: DEFAULT_ORG, feature: 'proposals', enabled: true, config: { ref_prefix: 'SLDR', ai_promise: 'Siap kak.' } },
    ...['email', 'proposals', 'meetings', 'zoom', 'digest', 'ai_followups'].map((feature) => ({
        org_id: OTHER_ORG,
        feature,
        enabled: true,
        config: {},
    })),
    ...['email', 'meetings', 'zoom'].map((feature) => ({ org_id: TENANT_ORG, feature, enabled: true, config: TENANT_CONFIG[feature] })),
];

const PROFILES: Record<string, { businessName: string; website: string }> = {
    [DEFAULT_ORG]: { businessName: 'Sailendra Organizer', website: 'sailendra.co.id' },
    [OTHER_ORG]: { businessName: GENERIC_BUSINESS_PROFILE.businessName, website: '' },
    [TENANT_ORG]: { businessName: 'Cahaya Event', website: 'https://cahaya.test/' },
};

const CHAT = {
    contact_name: 'Budi',
    company: 'PT Maju',
    event_interest: 'Gathering',
    email: 'budi@contoh.test',
    lead_stage: 'quoted',
    notes: null,
};

const CREDS = {
    orgId: 'set-per-call',
    integrationId: null,
    phoneNumberId: '100000000000001',
    wabaId: '200000000000001',
    accessToken: 'token-palsu',
    graphVersion: 'v25.0',
};

const ZOOM_ROOM = { joinUrl: 'https://zoom.example/j/1', meetingId: '1', password: null, startUrl: null };

const eqValue = (filters: Array<[string, string, unknown]>, col: string) => filters.find(([op, c]) => op === 'eq' && c === col)?.[2];

// The rows the reader sees; a test may switch one off before its first read.
let rows: Row[];
const switchOff = (orgId: string, feature: string) => {
    rows = rows.map((r) => (r.org_id === orgId && r.feature === feature ? { ...r, enabled: false } : r));
};

const resolve: Resolver = (call) => {
    switch (call.table) {
        case 'org_features': {
            // One org's rows (the reader), or the orgs with a feature on (the crons).
            const org = eqValue(call.filters, 'org_id');
            const feature = eqValue(call.filters, 'feature');
            return {
                data: rows.filter(
                    (r) =>
                        (org === undefined || r.org_id === org) &&
                        (feature === undefined || (r.feature === feature && r.enabled === eqValue(call.filters, 'enabled')))
                ),
                error: null,
            };
        }
        case 'app_settings':
            // The digest's last-sent day: never sent, and this tick wins the claim.
            return call.op === 'update' ? { data: [{ id: 'x' }], error: null } : { data: null, error: null };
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
        rpc: (name, args) => {
            if (name === 'reserve_meeting_slot') {
                return { data: { meeting_id: 'm1', created: true, full: false, conflict: false, customer_limit: false }, error: null };
            }
            if (name === 'org_feature_secret') {
                // Vault answers only for the org that stored a secret.
                return { data: (args as { p_org: string }).p_org === TENANT_ORG ? TENANT_SECRET : null, error: null };
            }
            return { data: null, error: null };
        },
    });
    fake.client.storage = {
        from: () => ({ download: async () => ({ data: new Blob([new Uint8Array([37, 80, 68, 70])]), error: null }) }),
    };
    h.fake = fake;

    h.createZoomMeeting.mockResolvedValue(ZOOM_ROOM);
    h.resendSend.mockResolvedValue({ data: { id: 'email-1' }, error: null });
    h.getOrgWhatsAppCreds.mockImplementation(async (orgId: string) => ({ ...CREDS, orgId }));
    h.sendTemplateMessage.mockResolvedValue({ waMessageId: 'wamid.palsu', raw: {} });
    h.computeFollowup.mockResolvedValue({ counts: { leads: 2, bookings: 1, total: 3 } });
    h.requireFeature.mockImplementation(async (key: 'zoom' | 'proposals') =>
        (await getOrgFeature(h.callerOrg, key)).enabled
            ? { ok: true, supabase: fake.client, userId: 'user-1', orgId: h.callerOrg, role: 'owner' }
            : { ok: false, status: 403, error: FEATURE_NOT_ENABLED_MESSAGE }
    );

    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockRejectedValue(new Error('stop'));
    // The default org's env, all set: none of it may reach another org.
    vi.stubEnv('RESEND_API_KEY', 're_palsu');
    vi.stubEnv('SAILENDRA_FROM_EMAIL', 'Pengirim Default <halo@default.test>');
    vi.stubEnv('SALES_NOTIFY_EMAIL', 'sales@default.test');
    vi.stubEnv('MEETING_NOTIFY_WHATSAPP', '620000000009');
    vi.stubEnv('MEETING_NOTIFY_TEMPLATE', '');
    vi.stubEnv('MEETING_NOTIFY_LANG', '');
    vi.stubEnv('MEETING_DURATION_MIN', '50');
    vi.stubEnv('ZOOM_ACCOUNT_ID', 'acct-palsu');
    vi.stubEnv('ZOOM_CLIENT_ID', 'cid-palsu');
    vi.stubEnv('ZOOM_CLIENT_SECRET', 'secret-palsu');
    vi.stubEnv('ZOOM_HOST_USER', '');
    vi.stubEnv('FOLLOWUP_DIGEST_TO', '620000000008');
    vi.stubEnv('FOLLOWUP_DIGEST_HOUR', '7');
    vi.stubEnv('FOLLOWUP_DIGEST_TEMPLATE', '');
    vi.stubEnv('FOLLOWUP_DIGEST_LANG', '');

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

const book = async (orgId: string) =>
    JSON.parse(await scheduleMeeting(orgId, PHONE, SLOT, null, { ...GENERIC_BUSINESS_PROFILE, ...PROFILES[orgId] }));
const sendProposal = (orgId: string) => sendProposalEmail({ orgId, phoneNumber: PHONE, proposalId: 'p1' });
const reservedDuration = () =>
    (fake.rpcCalls.find((c) => c.name === 'reserve_meeting_slot')?.args as { p_duration_min: number }).p_duration_min;
const zoomCheck = async (orgId: string, query = '') => {
    h.callerOrg = orgId;
    return zoomCheckGET(new Request(`http://localhost/api/meetings/zoom-check${query}`));
};

describe("a non-default org with every feature on and an empty config never uses the default org's env (KEA-7)", () => {
    it('books the meeting with "link menyusul": no Zoom room, no invite email, no sales WhatsApp', async () => {
        const out = await book(OTHER_ORG);
        expect(out).toMatchObject({
            ok: true,
            join_url: null,
            link_status: 'pending',
            customer_emailed: false,
            sales_notified: false,
            sales_wa_notified: false,
        });
        expect(h.createZoomMeeting).not.toHaveBeenCalled();
        expect(fake.rpcCalls.map((c) => c.name)).not.toContain('org_feature_secret');
        expect(h.resendKeys).toEqual([]);
        expect(h.resendSend).not.toHaveBeenCalled();
        expect(h.getOrgWhatsAppCreds).not.toHaveBeenCalled();
        expect(h.sendTemplateMessage).not.toHaveBeenCalled();
        // The default length, not MEETING_DURATION_MIN.
        expect(reservedDuration()).toBe(40);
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
        const res = await zoomCheck(OTHER_ORG, '?create=1');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body).toMatchObject({ config: { configComplete: false }, token: { attempted: false } });
        expect(body.diagnosis).toContain('Pengaturan Zoom organisasi ini belum lengkap');
        expect(h.requireFeature).toHaveBeenCalledWith('zoom');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('an org without the zoom feature is refused by the gate', async () => {
        const res = await zoomCheck('cccccccc-0000-4000-8000-00000000000c');
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: FEATURE_NOT_ENABLED_MESSAGE });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a Zoom config without its Vault secret is not enough, even with the ZOOM_* env set', async () => {
        rows = rows.map((r) => (r.org_id === OTHER_ORG && r.feature === 'zoom' ? { ...r, config: TENANT_CONFIG.zoom } : r));
        const out = await book(OTHER_ORG);
        expect(out).toMatchObject({ ok: true, join_url: null, link_status: 'pending' });
        expect(fake.rpcCalls).toContainEqual({ name: 'org_feature_secret', args: { p_org: OTHER_ORG, p_feature: 'zoom' } });
        expect(h.createZoomMeeting).not.toHaveBeenCalled();
    });

    it('gets no morning digest, even with FOLLOWUP_DIGEST_TO set', async () => {
        switchOff(DEFAULT_ORG, 'digest');
        await maybeSendFollowupDigest(fake.client);
        expect(h.computeFollowup).not.toHaveBeenCalled();
        expect(h.getOrgWhatsAppCreds).not.toHaveBeenCalled();
        expect(h.sendTemplateMessage).not.toHaveBeenCalled();
        expect(fake.calls.some((c) => c.table === 'app_settings')).toBe(false);
    });
});

describe('an org with its own settings uses them, and nothing of the default org', () => {
    it('books with its Zoom account, emails from its sender to its sales, and tells its sales numbers', async () => {
        const out = await book(TENANT_ORG);
        expect(out).toMatchObject({
            ok: true,
            join_url: ZOOM_ROOM.joinUrl,
            link_status: 'created',
            customer_emailed: true,
            sales_notified: true,
            sales_wa_notified: true,
        });
        expect(reservedDuration()).toBe(60);

        expect(fake.rpcCalls).toContainEqual({ name: 'org_feature_secret', args: { p_org: TENANT_ORG, p_feature: 'zoom' } });
        expect(h.createZoomMeeting).toHaveBeenCalledWith(
            { accountId: 'acct-cahaya', clientId: 'cid-cahaya', clientSecret: TENANT_SECRET, hostUser: 'host@cahaya.test', source: 'org' },
            expect.objectContaining({ durationMin: 60 })
        );

        expect(h.resendKeys).toEqual(['re_palsu']);
        expect(h.resendSend).toHaveBeenCalledTimes(1);
        const email = h.resendSend.mock.calls[0][0];
        expect(email).toMatchObject({
            from: 'Tim Cahaya <halo@cahaya.test>',
            replyTo: 'sales@cahaya.test',
            to: ['sales@cahaya.test', 'budi@contoh.test'],
        });
        expect(email.html).toContain('>Cahaya Event · cahaya.test</p>');
        // Unfolded (RFC 5545 folds long lines with CRLF + a space or tab).
        const ics = (email.attachments[0].content as Buffer).toString('utf-8').replace(/\r\n[ \t]/g, '');
        expect(ics).toContain('ORGANIZER;CN="Cahaya Event":MAILTO:sales@cahaya.test');
        expect(ics).toContain('CN="Tim Cahaya Event":mailto:sales@cahaya.test');
        expect(`${email.subject}\n${email.html}\n${ics}`.toLowerCase()).not.toContain('sailendra');

        expect(h.getOrgWhatsAppCreds).toHaveBeenCalledWith(TENANT_ORG);
        expect(h.sendTemplateMessage).toHaveBeenCalledTimes(1);
        expect(h.sendTemplateMessage.mock.calls[0][1]).toMatchObject({
            to: '620000000007',
            templateName: 'cahaya_meeting',
            language: 'id',
        });
    });

    it('without sales emails the invite goes to the customer alone and sales_notified stays false', async () => {
        rows = rows.map((r) =>
            r.org_id === TENANT_ORG && r.feature === 'meetings' ? { ...r, config: { ...(TENANT_CONFIG.meetings as object), sales_emails: undefined } } : r
        );
        const out = await book(TENANT_ORG);
        expect(out).toMatchObject({ ok: true, link_status: 'created', customer_emailed: true, sales_notified: false });
        expect(h.resendSend.mock.calls[0][0].to).toEqual(['budi@contoh.test']);
    });

    it('zoom-check reports its own account (source org) and never a secret', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ access_token: 'token-palsu' }), { status: 200 }));
        const res = await zoomCheck(TENANT_ORG);
        const text = await res.text();
        expect(JSON.parse(text)).toMatchObject({
            config: {
                source: 'org',
                accountId: { present: true, last4: 'haya' },
                clientSecret: { present: true },
                hostUser: 'host@cahaya.test',
                configComplete: true,
            },
            token: { attempted: true, ok: true },
        });
        expect(text).not.toContain(TENANT_SECRET);
        expect(text).not.toContain('token-palsu');
        expect(String(fetchMock.mock.calls[0][0])).toContain('account_id=acct-cahaya');
        expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
            `Basic ${Buffer.from(`cid-cahaya:${TENANT_SECRET}`).toString('base64')}`
        );
    });

    it('sends the morning digest from its own number to its own recipients, with its own template', async () => {
        switchOff(DEFAULT_ORG, 'digest');
        rows = [
            ...rows,
            {
                org_id: TENANT_ORG,
                feature: 'digest',
                enabled: true,
                config: { to: ['620000000006', '620000000005'], hour: 8, template: 'cahaya_digest', lang: 'en' },
            },
        ];
        await maybeSendFollowupDigest(fake.client);
        expect(h.computeFollowup).toHaveBeenCalledTimes(1);
        expect(h.computeFollowup).toHaveBeenCalledWith(fake.client, TENANT_ORG);
        expect(
            h.sendTemplateMessage.mock.calls.map(([creds, msg]) => [creds.orgId, msg.to, msg.templateName, msg.language])
        ).toEqual([
            [TENANT_ORG, '620000000006', 'cahaya_digest', 'en'],
            [TENANT_ORG, '620000000005', 'cahaya_digest', 'en'],
        ]);
    });
});

describe('the default org with its seeded rows behaves as before', () => {
    it('books with the env Zoom account, the invite email and the sales WhatsApp', async () => {
        const out = await book(DEFAULT_ORG);
        expect(out).toMatchObject({ ok: true, join_url: ZOOM_ROOM.joinUrl, link_status: 'created', customer_emailed: true });
        expect(reservedDuration()).toBe(50);
        expect(h.createZoomMeeting).toHaveBeenCalledWith(
            { accountId: 'acct-palsu', clientId: 'cid-palsu', clientSecret: 'secret-palsu', hostUser: 'me', source: 'env' },
            expect.objectContaining({ durationMin: 50 })
        );
        expect(h.resendSend).toHaveBeenCalledTimes(1);
        const email = h.resendSend.mock.calls[0][0];
        expect(email).toMatchObject({ from: 'Pengirim Default <halo@default.test>', to: ['sales@default.test', 'budi@contoh.test'] });
        expect(email).not.toHaveProperty('replyTo');
        expect(email.html).toContain('>Sailendra Organizer · sailendra.co.id</p>');
        expect(h.sendTemplateMessage).toHaveBeenCalledTimes(1);
        expect(h.sendTemplateMessage.mock.calls[0][1]).toMatchObject({
            to: '620000000009',
            templateName: 'meeting_notify',
            language: 'id',
            variables: expect.arrayContaining([ZOOM_ROOM.joinUrl]),
        });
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

    it('zoom-check probes the env Zoom account (source env) and never a secret', async () => {
        const res = await zoomCheck(DEFAULT_ORG);
        expect(fetchMock).toHaveBeenCalled();
        expect(String(fetchMock.mock.calls[0][0])).toContain('account_id=acct-palsu');
        const text = await res.text();
        expect(JSON.parse(text)).toMatchObject({ config: { source: 'env', hostUser: 'me' } });
        expect(text).not.toContain('secret-palsu');
    });

    it('zoom-check names the missing ZOOM_* var and points at Easypanel, without values', async () => {
        vi.stubEnv('ZOOM_CLIENT_SECRET', ' ');
        const res = await zoomCheck(DEFAULT_ORG, '?create=1');
        const text = await res.text();
        expect(JSON.parse(text)).toMatchObject({
            config: {
                source: 'env',
                ZOOM_ACCOUNT_ID: { present: true },
                ZOOM_CLIENT_ID: { present: true },
                ZOOM_CLIENT_SECRET: { present: false },
                ZOOM_HOST_USER: { present: false },
                configComplete: false,
            },
            token: { attempted: false },
        });
        expect(JSON.parse(text).diagnosis).toContain('Easypanel');
        expect(text).not.toContain('acct-palsu');
        expect(text).not.toContain('cid-palsu');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('the morning digest goes to FOLLOWUP_DIGEST_TO from its own number, as before (the other org with digest on gets none)', async () => {
        await maybeSendFollowupDigest(fake.client);
        expect(h.computeFollowup).toHaveBeenCalledTimes(1);
        expect(h.computeFollowup).toHaveBeenCalledWith(fake.client, DEFAULT_ORG);
        expect(h.getOrgWhatsAppCreds).toHaveBeenCalledTimes(1);
        expect(h.getOrgWhatsAppCreds).toHaveBeenCalledWith(DEFAULT_ORG, fake.client);
        expect(h.sendTemplateMessage).toHaveBeenCalledTimes(1);
        expect(h.sendTemplateMessage).toHaveBeenCalledWith(
            { ...CREDS, orgId: DEFAULT_ORG },
            { to: '620000000008', templateName: 'followup_digest', language: 'id', variables: ['1 Juni 2030', '2', '1'] }
        );
    });

    it('the morning digest waits for FOLLOWUP_DIGEST_HOUR, and is off without FOLLOWUP_DIGEST_TO, as before', async () => {
        vi.stubEnv('FOLLOWUP_DIGEST_HOUR', '9'); // it is 08:00 WIB
        await maybeSendFollowupDigest(fake.client);
        vi.stubEnv('FOLLOWUP_DIGEST_HOUR', '7');
        vi.stubEnv('FOLLOWUP_DIGEST_TO', '');
        await maybeSendFollowupDigest(fake.client);
        expect(h.computeFollowup).not.toHaveBeenCalled();
        expect(h.sendTemplateMessage).not.toHaveBeenCalled();
    });
});

// Each env fallback follows its own feature: switching one off for the
// default org stops exactly the integration behind it.
describe('the default org with one feature switched off stops using that env integration', () => {
    it('email off: the booking still gets its Zoom room, but no invite email and no proposal email', async () => {
        switchOff(DEFAULT_ORG, 'email');
        const out = await book(DEFAULT_ORG);
        expect(out).toMatchObject({ ok: true, join_url: ZOOM_ROOM.joinUrl, link_status: 'created', customer_emailed: false });
        expect(h.createZoomMeeting).toHaveBeenCalledTimes(1);
        expect(h.resendSend).not.toHaveBeenCalled();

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
        expect(h.resendSend).not.toHaveBeenCalled();
        expect(h.sendTemplateMessage).toHaveBeenCalledTimes(1);
        expect(h.sendTemplateMessage.mock.calls[0][1].variables[3]).toBe('menyusul');
    });
});
