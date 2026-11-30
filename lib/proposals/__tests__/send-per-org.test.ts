import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase, type FakeSupabase, type Resolver } from '@/lib/whatsapp/__tests__/fakeSupabase';

// Proposals and email per org (D40, design appendix E "PR-5"), with the real
// org_features reader:
//   - the ref carries the org's prefix (SLDR seeded for the default org);
//   - a send or preview without proposal_id is refused: the old built-in
//     template carries the default org's identity;
//   - the email speaks as the org: sender and reply-to from its email config
//     (the default org keeps its env sender until PR-12), subject and
//     signature from its Business Profile;
//   - the default org's (Sailendra's) email is today's text but for the
//     hand-off name, which now comes from its profile.
// Fake ids, keys and addresses only.

const DEFAULT_ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const TENANT_ORG = 'bbbbbbbb-0000-4000-8000-00000000000b';
const BARE_ORG = 'cccccccc-0000-4000-8000-00000000000c';
const PHONE = '628123456789';
const ENV_FROM = 'Sailendra Organizer <halo@default.test>';
const TENANT_EMAIL = { from: 'PT Contoh Kreatif <tim@mail.contoh.test>', reply_to: 'sales@contoh.test' };
const MISSING_ID = 'proposal_id wajib: unggah PDF penawaran dulu.';

const h = vi.hoisted(() => ({
    fake: null as unknown as { client: Record<string, unknown> },
    callerOrg: '',
    resendSend: vi.fn(),
    requireFeature: vi.fn(),
}));

vi.mock('@/lib/whatsapp/webhook/service-client', () => ({ serviceRoleClient: () => h.fake.client }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => h.fake.client }));
vi.mock('@/lib/ops/events', () => ({ recordOpsEvent: vi.fn() }));
vi.mock('resend', () => ({
    Resend: class {
        emails = { send: h.resendSend };
    },
}));
vi.mock('@react-pdf/renderer', () => ({ renderToBuffer: async () => Buffer.from('%PDF-template') }));
vi.mock('@/lib/proposals/ProposalDocument', () => ({ ProposalDocument: () => null }));
// The route gate: a member of h.callerOrg with proposals on.
vi.mock('@/lib/settings/org-context', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/org-context')>();
    return { accessDeniedResponse: actual.accessDeniedResponse, requireFeature: h.requireFeature };
});

import { generateProposalRef } from '@/lib/proposals/ref';
import { sendProposalEmail } from '@/lib/proposals/send';
import { resetOrgFeaturesCache } from '@/lib/settings/org-features';
import { POST as proposalPOST } from '@/app/api/proposals/[phone]/route';
import { GET as previewGET } from '@/app/api/proposals/[phone]/preview/route';
import { POST as uploadPOST } from '@/app/api/proposals/[phone]/upload/route';

type Row = { org_id: string; feature: string; enabled: boolean; config: unknown };

// The 0076 seed of the default org, a tenant with its own sender and prefix,
// and an org with both features on and nothing configured.
const ROWS: Row[] = [
    { org_id: DEFAULT_ORG, feature: 'email', enabled: true, config: {} },
    { org_id: DEFAULT_ORG, feature: 'proposals', enabled: true, config: { ref_prefix: 'SLDR', ai_promise: 'Siap kak.' } },
    { org_id: TENANT_ORG, feature: 'email', enabled: true, config: TENANT_EMAIL },
    { org_id: TENANT_ORG, feature: 'proposals', enabled: true, config: { ref_prefix: 'IJK' } },
    { org_id: BARE_ORG, feature: 'email', enabled: true, config: {} },
    { org_id: BARE_ORG, feature: 'proposals', enabled: true, config: {} },
];

// The default org's Business Profile as in production (2026-11-30), and a tenant's.
const SAILENDRA_PROFILE = {
    business_name: 'Sailendra Organizer',
    assistant_name: 'Nindra',
    handoff_name: 'MJ (Mang Jajang)',
    handoff_phone: '+62 812-8195-8110',
    website: 'sailendra.co.id',
    business_email: 'halo@default.test',
};
const TENANT_PROFILE = {
    business_name: 'PT Contoh Kreatif',
    assistant_name: 'Kira',
    handoff_name: 'Tim Sales Contoh',
    handoff_phone: '',
    website: 'https://www.contoh.test/',
    business_email: 'tim@contoh.test',
};

const REFS: Record<string, string> = {
    [DEFAULT_ORG]: 'SLDR-20300601-6789-ABCD',
    [TENANT_ORG]: 'IJK-20300601-6789-BCDE',
    [BARE_ORG]: 'PRP-20300601-6789-CDEF',
};

const CHAT = {
    contact_name: 'Budi',
    email: 'budi@contoh.test',
    event_interest: 'Gathering',
    participant_count: null,
    location_pref: null,
    event_date_pref: null,
    event_goals: null,
    budget_range: null,
    notes: null,
    lead_stage: 'qualifying',
};

// The proposal email of the default org before PR-5, rendered for CHAT
// (lib/proposals/send.ts buildEmailBody, hard-coded Sailendra text).
const TODAY_SAILENDRA_HTML = `<!DOCTYPE html>
<html><body style="font-family:-apple-system,Segoe UI,sans-serif;color:#0f172a;max-width:560px;margin:0 auto;padding:24px;">
  <p>Halo Kak Budi,</p>
  <p>Terima kasih sudah menghubungi Sailendra Organizer. Berikut penawaran awal acara untuk kakak — silakan dilihat di lampiran PDF.</p>
  <p>Untuk diskusi detail program, konsep, dan jadwal pembayaran, tim kami siap kapan saja. Balas email ini atau hubungi langsung Mas MJ (Lead Consultant) di +62 812-8195-8110.</p>
  <p style="margin-top:24px;color:#64748b;font-size:13px;">Salam hangat,<br/>Nindra<br/>Sailendra Organizer · sailendra.co.id</p>
</body></html>`;

const eqValue = (filters: Array<[string, string, unknown]>, col: string) => filters.find(([op, c]) => op === 'eq' && c === col)?.[2];

let rows: Row[];
let profiles: Record<string, Record<string, string>>;
let proposalSource: 'uploaded' | 'generated';

const resolve: Resolver = (call) => {
    const org = eqValue(call.filters, 'org_id') as string | undefined;
    switch (call.table) {
        case 'org_features':
            return { data: rows.filter((r) => r.org_id === org), error: null };
        case 'platform_settings':
            return { data: { value: DEFAULT_ORG }, error: null };
        case 'business_profiles':
            return { data: (org && profiles[org]) || null, error: null };
        case 'whatsapp_chats':
            return { data: call.op === 'select' ? CHAT : null, error: null };
        case 'products':
            return { data: [], error: null };
        case 'proposals':
            if (call.op === 'insert') {
                return { data: { id: 'p-baru', proposal_ref: (call.payload as { proposal_ref: string }).proposal_ref }, error: null };
            }
            if (call.op === 'update') return { data: { id: 'p1' }, error: null };
            return {
                data: org
                    ? {
                          id: 'p1',
                          lead_phone: PHONE,
                          source: proposalSource,
                          file_path: proposalSource === 'uploaded' ? `${org}/${PHONE}/p1.pdf` : null,
                          intro_note: null,
                          proposal_ref: REFS[org],
                          sent_at: null,
                      }
                    : null,
                error: null,
            };
        default:
            return { data: null, error: null };
    }
};

let fake: FakeSupabase;

beforeEach(() => {
    vi.clearAllMocks();
    resetOrgFeaturesCache();
    rows = ROWS;
    profiles = { [DEFAULT_ORG]: { ...SAILENDRA_PROFILE }, [TENANT_ORG]: { ...TENANT_PROFILE } };
    proposalSource = 'uploaded';
    fake = makeFakeSupabase({ resolve });
    fake.client.storage = {
        from: () => ({
            upload: async () => ({ error: null }),
            download: async () => ({ data: new Blob([new Uint8Array([37, 80, 68, 70])]), error: null }),
            remove: async () => ({ error: null }),
        }),
    };
    h.fake = fake;
    h.resendSend.mockResolvedValue({ data: { id: 'email-1' }, error: null });
    h.requireFeature.mockImplementation(async () => ({
        ok: true,
        supabase: fake.client,
        userId: 'user-1',
        orgId: h.callerOrg,
        role: 'owner',
    }));
    vi.stubEnv('RESEND_API_KEY', 're_palsu');
    vi.stubEnv('SAILENDRA_FROM_EMAIL', ENV_FROM);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

const send = (orgId: string) => sendProposalEmail({ orgId, phoneNumber: PHONE, proposalId: 'p1' });
const sentEmail = () => h.resendSend.mock.calls[0][0] as { from: string; replyTo?: string; subject: string; html: string };
const phoneParams = { params: Promise.resolve({ phone: PHONE }) };
const sendReq = (body: unknown) =>
    new Request(`http://localhost/api/proposals/${PHONE}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });

describe('the proposal ref carries the org prefix', () => {
    it('a valid prefix, else PRP', () => {
        const when = new Date(2030, 5, 1);
        expect(generateProposalRef(PHONE, when, 'SLDR')).toMatch(/^SLDR-20300601-6789-[0-9A-F]{4}$/);
        expect(generateProposalRef(PHONE, when, 'IJK')).toMatch(/^IJK-20300601-6789-[0-9A-F]{4}$/);
        expect(generateProposalRef(PHONE, when)).toMatch(/^PRP-20300601-6789-[0-9A-F]{4}$/);
        for (const invalid of ['ijk', 'A', 'TOOLONG7', 'SL-DR', '']) {
            expect(generateProposalRef(PHONE, when, invalid)).toMatch(/^PRP-20300601-6789-/);
        }
    });

    it.each([
        { name: "the default org's seeded SLDR", org: DEFAULT_ORG, prefix: 'SLDR' },
        { name: "a tenant's own IJK", org: TENANT_ORG, prefix: 'IJK' },
        { name: 'PRP without a ref_prefix', org: BARE_ORG, prefix: 'PRP' },
    ])('upload: $name', async ({ org, prefix }) => {
        h.callerOrg = org;
        const form = new FormData();
        form.set('file', new File([new Uint8Array([37, 80, 68, 70])], 'penawaran.pdf', { type: 'application/pdf' }));
        const res = await uploadPOST(new Request(`http://localhost/api/proposals/${PHONE}/upload`, { method: 'POST', body: form }), phoneParams);
        expect(res.status).toBe(200);
        expect((await res.json()).proposal_ref).toMatch(new RegExp(`^${prefix}-\\d{8}-6789-[0-9A-F]{4}$`));
    });
});

describe('a proposal without proposal_id is refused (the old template is never made again)', () => {
    it('send: 400, nothing read, written or emailed', async () => {
        h.callerOrg = DEFAULT_ORG;
        for (const body of [{}, { intro_note: 'Halo kak' }, { proposal_id: '  ' }]) {
            const res = await proposalPOST(sendReq(body), phoneParams);
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ ok: false, error: MISSING_ID });
        }
        expect(h.resendSend).not.toHaveBeenCalled();
        expect(fake.calls.filter((c) => c.table === 'proposals' || c.table === 'whatsapp_chats')).toEqual([]);
    });

    it('preview: 400, no fresh template rendered', async () => {
        h.callerOrg = DEFAULT_ORG;
        const res = await previewGET(new Request(`http://localhost/api/proposals/${PHONE}/preview?intro_note=Halo`), phoneParams);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: MISSING_ID });
        expect(fake.calls).toEqual([]);
    });

    it("preview of an old 'generated' row still renders the template, read within the caller's org", async () => {
        h.callerOrg = DEFAULT_ORG;
        proposalSource = 'generated';
        const res = await previewGET(new Request(`http://localhost/api/proposals/${PHONE}/preview?proposal_id=p1`), phoneParams);
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Disposition')).toBe('inline; filename="SLDR-20300601-6789-ABCD.pdf"');
        for (const table of ['proposals', 'whatsapp_chats', 'products']) {
            const reads = fake.calls.filter((c) => c.table === table);
            expect(reads.length).toBeGreaterThan(0);
            for (const c of reads) expect(c.filters).toContainEqual(['eq', 'org_id', DEFAULT_ORG]);
        }
    });
});

describe("the default org's (Sailendra's) email", () => {
    it("is today's email but for the hand-off name from its profile: same sender, subject and signature, no reply-to", async () => {
        await expect(send(DEFAULT_ORG)).resolves.toMatchObject({
            ok: true,
            sent: true,
            email_id: 'email-1',
            proposal_ref: 'SLDR-20300601-6789-ABCD',
        });
        expect(h.resendSend).toHaveBeenCalledTimes(1);
        const email = sentEmail();
        expect(email.from).toBe(ENV_FROM);
        expect(email).not.toHaveProperty('replyTo');
        expect(email.subject).toBe('Penawaran Awal Acara dari Sailendra Organizer (SLDR-20300601-6789-ABCD)');
        expect(email.html).toContain('Salam hangat,<br/>Nindra<br/>Sailendra Organizer · sailendra.co.id</p>');
        expect(email.html).not.toBe(TODAY_SAILENDRA_HTML);
        expect(email.html).toBe(TODAY_SAILENDRA_HTML.replace('Mas MJ (Lead Consultant)', 'MJ (Mang Jajang)'));
    });

    it("reads and updates only the caller's org's lead", async () => {
        await send(DEFAULT_ORG);
        const chats = fake.calls.filter((c) => c.table === 'whatsapp_chats');
        expect(chats.map((c) => c.op)).toEqual(['select', 'select', 'update']);
        for (const c of chats) expect(c.filters).toContainEqual(['eq', 'org_id', DEFAULT_ORG]);
    });

    it('is skipped with the same reasons as before', async () => {
        vi.stubEnv('SAILENDRA_FROM_EMAIL', '');
        await expect(send(DEFAULT_ORG)).resolves.toMatchObject({ ok: true, sent: false, skipped_reason: 'SAILENDRA_FROM_EMAIL not set' });
        await expect(send(BARE_ORG)).resolves.toMatchObject({
            ok: true,
            sent: false,
            skipped_reason: 'email sender not configured for this org',
        });
        vi.stubEnv('RESEND_API_KEY', '');
        await expect(send(TENANT_ORG)).resolves.toMatchObject({ ok: true, sent: false, skipped_reason: 'RESEND_API_KEY not set' });
        expect(h.resendSend).not.toHaveBeenCalled();
    });
});

describe("a tenant's email speaks as the tenant", () => {
    it('its sender and reply-to, its profile in the subject and signature, nothing of Sailendra', async () => {
        await expect(send(TENANT_ORG)).resolves.toMatchObject({ ok: true, sent: true, proposal_ref: 'IJK-20300601-6789-BCDE' });
        const email = sentEmail();
        expect(email.from).toBe(TENANT_EMAIL.from);
        expect(email.replyTo).toBe(TENANT_EMAIL.reply_to);
        expect(email.subject).toBe('Penawaran Awal Acara dari PT Contoh Kreatif (IJK-20300601-6789-BCDE)');
        expect(email.html).toContain('<p>Terima kasih sudah menghubungi PT Contoh Kreatif. Berikut penawaran awal acara');
        expect(email.html).toContain('Salam hangat,<br/>Kira<br/>PT Contoh Kreatif · www.contoh.test</p>');
        // No hand-off phone: the contact line only asks for a reply.
        expect(email.html).toContain('tim kami siap kapan saja. Silakan balas email ini.</p>');
        expect(email.html).not.toContain('hubungi langsung');
        for (const s of ['Sailendra', 'sailendra', 'MJ', '8110']) {
            expect(email.subject).not.toContain(s);
            expect(email.html).not.toContain(s);
        }
    });

    it('escapes every profile value and keeps line breaks out of the subject', async () => {
        profiles[TENANT_ORG] = {
            business_name: 'Kreasi <b>"Contoh"</b> & Co\r\nBcc: x@contoh.test',
            assistant_name: '<script>alert(1)</script>',
            handoff_name: "O'Brien <i>",
            handoff_phone: '+62 811 <0000>',
            website: 'http://contoh.test/<x>/',
        };
        await send(TENANT_ORG);
        const email = sentEmail();
        expect(email.subject).toBe('Penawaran Awal Acara dari Kreasi <b>"Contoh"</b> & Co Bcc: x@contoh.test (IJK-20300601-6789-BCDE)');
        expect(email.html).not.toMatch(/<script>|<b>|<i>|<0000>|<x>/);
        expect(email.html).toContain('Terima kasih sudah menghubungi Kreasi &lt;b&gt;&quot;Contoh&quot;&lt;/b&gt; &amp; Co');
        expect(email.html).toContain('hubungi langsung O&#39;Brien &lt;i&gt; di +62 811 &lt;0000&gt;.</p>');
        expect(email.html).toContain('<br/>&lt;script&gt;alert(1)&lt;/script&gt;<br/>');
        expect(email.html).toContain(' · contoh.test/&lt;x&gt;</p>');
    });
});
