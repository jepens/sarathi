import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

// The digest's last-sent date is a tenant setting (tracker 1.5 / 1.7): every
// read/write is scoped to the org, and the upsert targets the org-scoped key
// app_settings (org_id, key) from migration 0061 — never the global 'key'.

vi.mock('@/lib/whatsapp/templates', () => ({ sendTemplateMessage: vi.fn() }));
vi.mock('@/lib/settings/org-features', () => ({ listOrgsWithFeature: vi.fn(), resolveDigest: vi.fn() }));
vi.mock('@/lib/followup/compute', () => ({ computeFollowup: vi.fn() }));
vi.mock('@/lib/utils/logger', () => ({ whatsappLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/whatsapp/credentials', async () => {
    const { WhatsAppNotConfiguredError } = await import('@/lib/whatsapp/wa-creds');
    return { getOrgWhatsAppCreds: vi.fn(), WhatsAppNotConfiguredError };
});

import { claimToday, getLastSent, maybeSendFollowupDigest } from '@/lib/followup/digest';
import { sendTemplateMessage } from '@/lib/whatsapp/templates';
import { listOrgsWithFeature, resolveDigest, type DigestSettings } from '@/lib/settings/org-features';
import { computeFollowup } from '@/lib/followup/compute';
import { getOrgWhatsAppCreds, WhatsAppNotConfiguredError } from '@/lib/whatsapp/credentials';
import { whatsappLogger } from '@/lib/utils/logger';

const ORG = '0b0e6c1e-1111-4222-8333-444455556666';

function recorder(result: { data: unknown; error: unknown }) {
    const log: Array<[string, ...unknown[]]> = [];
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'neq', 'update', 'upsert']) {
        q[m] = (...args: unknown[]) => {
            log.push([m, ...args]);
            return q;
        };
    }
    q.maybeSingle = async () => result;
    q.then = (resolve: (v: unknown) => unknown) => resolve(result);
    const client = { from: (t: string) => (log.push(['from', t]), q) } as unknown as SupabaseClient;
    return { client, log };
}

describe('digest last-sent setting', () => {
    it('getLastSent reads the org-scoped row', async () => {
        const { client, log } = recorder({ data: { value: '2026-10-16' }, error: null });
        expect(await getLastSent(client, ORG)).toBe('2026-10-16');
        expect(log).toContainEqual(['eq', 'org_id', ORG]);
        expect(log).toContainEqual(['eq', 'key', 'followup_digest_last_sent']);
    });

    it('claimToday upserts on (org_id, key) and flips only this org\'s row', async () => {
        const { client, log } = recorder({ data: [{ id: 'x' }], error: null });
        expect(await claimToday(client, ORG, '2026-10-16')).toBe(true);
        const upsert = log.find((c) => c[0] === 'upsert');
        expect(upsert?.[1]).toMatchObject({ org_id: ORG, key: 'followup_digest_last_sent' });
        expect(upsert?.[2]).toEqual({ onConflict: 'org_id,key', ignoreDuplicates: true });
        expect(log.filter((c) => c[0] === 'eq' && c[1] === 'org_id')).toHaveLength(1);
        expect(log).toContainEqual(['neq', 'value', '2026-10-16']);
    });

    it('claimToday returns false when another tick already claimed the day', async () => {
        const { client } = recorder({ data: [], error: null });
        expect(await claimToday(client, ORG, '2026-10-16')).toBe(false);
    });
});

// The digest goes out per org with the digest feature on (D40, PR-7), each
// with its own settings (resolveDigest, pinned in org-features.test.ts) and
// from the org's own number (Fase 2 task 2.2b), resolved with the cron's
// service-role client. Fake numbers and ids only.
describe('digest send', () => {
    const ORG_B = '0b0e6c1e-2222-4222-8333-444455556666';
    const ORG_C = '0b0e6c1e-3333-4222-8333-444455556666';
    const CREDS = {
        orgId: ORG,
        integrationId: null,
        phoneNumberId: '100000000000001',
        wabaId: '200000000000001',
        accessToken: 'token-palsu',
        graphVersion: 'v25.0',
    };
    const SETTINGS: DigestSettings = { to: ['620000000009'], hour: 0, template: 'followup_digest', lang: 'id' };
    // The orgs listed with the digest on, and what resolveDigest answers for each.
    let settings: Record<string, DigestSettings>;

    const sends = () => vi.mocked(sendTemplateMessage).mock.calls;
    const claimedOrgs = (log: Array<[string, ...unknown[]]>) =>
        log.filter((c) => c[0] === 'upsert').map((c) => (c[1] as { org_id: string }).org_id);

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2030-06-01T09:30:00+07:00'));
        settings = { [ORG]: SETTINGS };
        vi.mocked(listOrgsWithFeature).mockImplementation(
            async () => Object.keys(settings).map((orgId) => ({ orgId, config: {} })) as never
        );
        vi.mocked(resolveDigest).mockImplementation(async (orgId: string) => settings[orgId]);
        vi.mocked(computeFollowup).mockResolvedValue({ counts: { leads: 2, bookings: 1, total: 3 } } as never);
        vi.mocked(getOrgWhatsAppCreds).mockImplementation(async (orgId: string) => ({ ...CREDS, orgId }));
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("sends with the org's credentials, read with the cron's client", async () => {
        // Not sent today yet, and this tick wins the claim.
        const { client } = recorder({ data: [{ id: 'x' }], error: null });
        await maybeSendFollowupDigest(client);
        expect(listOrgsWithFeature).toHaveBeenCalledWith('digest');
        expect(getOrgWhatsAppCreds).toHaveBeenCalledWith(ORG, client);
        expect(sendTemplateMessage).toHaveBeenCalledTimes(1);
        expect(sends()[0][0]).toEqual(CREDS);
        expect(sends()[0][1]).toEqual({
            to: '620000000009',
            templateName: 'followup_digest',
            language: 'id',
            variables: ['1 Juni 2030', '2', '1'],
        });
    });

    it('credentials that cannot be read: the day is NOT claimed, so the next tick tries again', async () => {
        const readError = Object.assign(new Error('platform setting default_org_id could not be read (HTTP 503)'), { name: 'PlatformSettingReadError' });
        vi.mocked(getOrgWhatsAppCreds).mockRejectedValue(readError);
        const { client, log } = recorder({ data: [{ id: 'x' }], error: null });
        await maybeSendFollowupDigest(client);
        expect(log.some((c) => c[0] === 'upsert' || c[0] === 'update')).toBe(false);
        expect(sendTemplateMessage).not.toHaveBeenCalled();
        expect(whatsappLogger.error).toHaveBeenCalledWith('Follow-up digest failed', readError);
    });

    it('an org without a number: the day is claimed and the failure logged once, nothing is sent', async () => {
        vi.mocked(getOrgWhatsAppCreds).mockRejectedValue(new WhatsAppNotConfiguredError());
        const { client, log } = recorder({ data: [{ id: 'x' }], error: null });
        await maybeSendFollowupDigest(client);
        expect(log.some((c) => c[0] === 'update')).toBe(true);
        expect(sendTemplateMessage).not.toHaveBeenCalled();
        expect(whatsappLogger.error).toHaveBeenCalledTimes(1);
        expect(whatsappLogger.error).toHaveBeenCalledWith('Follow-up digest failed', expect.any(WhatsAppNotConfiguredError));
    });

    it('a tick that loses the claim to an overlapping tick sends nothing', async () => {
        settings = { [ORG]: { ...SETTINGS, to: ['620000000001', '620000000002'] } };
        const { client } = recorder({ data: [], error: null }); // the update returns no row
        await maybeSendFollowupDigest(client);
        expect(sendTemplateMessage).not.toHaveBeenCalled();
        expect(whatsappLogger.error).not.toHaveBeenCalled();
    });

    it('already sent today: nothing is computed or sent', async () => {
        const { client } = recorder({ data: { value: '2030-06-01' }, error: null });
        await maybeSendFollowupDigest(client);
        expect(computeFollowup).not.toHaveBeenCalled();
        expect(sendTemplateMessage).not.toHaveBeenCalled();
    });

    it('two orgs each send to their own recipients with their own template, language and number, and claim their own day', async () => {
        settings = {
            [ORG]: { to: ['620000000009'], hour: 8, template: 'followup_digest', lang: 'id' },
            [ORG_B]: { to: ['620000000008'], hour: 9, template: 'ringkasan_pagi', lang: 'en' },
        };
        const { client, log } = recorder({ data: [{ id: 'x' }], error: null });
        await maybeSendFollowupDigest(client);
        expect(computeFollowup).toHaveBeenCalledWith(client, ORG);
        expect(computeFollowup).toHaveBeenCalledWith(client, ORG_B);
        expect(getOrgWhatsAppCreds).toHaveBeenCalledWith(ORG_B, client);
        expect(sends()).toHaveLength(2);
        expect(sends()[0][0]).toEqual(CREDS);
        expect(sends()[0][1]).toMatchObject({ to: '620000000009', templateName: 'followup_digest', language: 'id' });
        expect(sends()[1][0]).toEqual({ ...CREDS, orgId: ORG_B });
        expect(sends()[1][1]).toMatchObject({ to: '620000000008', templateName: 'ringkasan_pagi', language: 'en' });
        expect(claimedOrgs(log)).toEqual([ORG, ORG_B]);
        expect(whatsappLogger.error).not.toHaveBeenCalled();
    });

    it('an org before its hour, or without recipients, is skipped while another org sends', async () => {
        settings = {
            [ORG]: { ...SETTINGS, hour: 10 }, // it is 09:30 WIB
            [ORG_B]: { ...SETTINGS, to: ['620000000008'], hour: 9 },
            [ORG_C]: { ...SETTINGS, to: [] },
        };
        const { client, log } = recorder({ data: [{ id: 'x' }], error: null });
        await maybeSendFollowupDigest(client);
        expect(computeFollowup).toHaveBeenCalledTimes(1);
        expect(computeFollowup).toHaveBeenCalledWith(client, ORG_B);
        expect(sends()).toHaveLength(1);
        expect(sends()[0][1]).toMatchObject({ to: '620000000008' });
        expect(claimedOrgs(log)).toEqual([ORG_B]);
    });

    it("one org's failure does not stop the next org's digest", async () => {
        const boom = new Error('compute failed');
        settings = { [ORG]: SETTINGS, [ORG_B]: { ...SETTINGS, to: ['620000000008'] } };
        vi.mocked(computeFollowup).mockImplementation(async (_client, orgId) => {
            if (orgId === ORG) throw boom;
            return { counts: { leads: 2, bookings: 1, total: 3 } } as never;
        });
        const { client, log } = recorder({ data: [{ id: 'x' }], error: null });
        await maybeSendFollowupDigest(client);
        expect(whatsappLogger.error).toHaveBeenCalledWith('Follow-up digest failed', boom);
        expect(sends()).toHaveLength(1);
        expect(sends()[0][0]).toEqual({ ...CREDS, orgId: ORG_B });
        expect(claimedOrgs(log)).toEqual([ORG_B]);
    });

    it('every recipient gets one send, and a failed send does not stop the next (the day is claimed once)', async () => {
        const sendError = new Error('Meta refused');
        settings = { [ORG]: { ...SETTINGS, to: ['620000000001', '620000000002', '620000000003'] } };
        vi.mocked(sendTemplateMessage).mockImplementation(async (_creds, msg) => {
            if (msg.to === '620000000002') throw sendError;
            return { waMessageId: 'wamid.palsu', raw: {} } as never;
        });
        const { client, log } = recorder({ data: [{ id: 'x' }], error: null });
        await maybeSendFollowupDigest(client);
        expect(sends().map((c) => c[1].to)).toEqual(['620000000001', '620000000002', '620000000003']);
        expect(whatsappLogger.error).toHaveBeenCalledTimes(1);
        expect(whatsappLogger.error).toHaveBeenCalledWith('Follow-up digest failed', sendError);
        expect(log.filter((c) => c[0] === 'update')).toHaveLength(1);
    });
});
