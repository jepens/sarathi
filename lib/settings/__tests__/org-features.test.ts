import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase, type FakeSupabase, type Resolver } from '@/lib/whatsapp/__tests__/fakeSupabase';

// The org_features reader (D40, design appendix C): one select per org, a 60 s
// cache, and OFF for no row, a read error or an invalid config (with one ops
// event per process). Fake ids only.

const DEFAULT_ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const OTHER_ORG = 'bbbbbbbb-0000-4000-8000-00000000000b';
const PROMISE = 'Siap kak, proposal akan kami siapkan ya.';

const h = vi.hoisted(() => ({
    svc: null as unknown,
    record: vi.fn(async () => undefined),
}));

vi.mock('@/lib/whatsapp/webhook/service-client', () => ({ serviceRoleClient: () => h.svc }));
vi.mock('@/lib/ops/events', () => ({ recordOpsEvent: h.record }));

import {
    envFallbackAllowed,
    getOrgFeature,
    getOrgFeatures,
    listOrgsWithFeature,
    resetOrgFeaturesCache,
    resolveDigest,
    resolveMeetings,
    resolveSender,
    resolveZoom,
} from '@/lib/settings/org-features';

type Row = { org_id: string; feature: string; enabled: boolean; config: unknown };

const SEED: Row[] = ['email', 'proposals', 'meetings', 'zoom', 'digest'].map((feature) => ({
    org_id: DEFAULT_ORG,
    feature,
    enabled: true,
    config: feature === 'proposals' ? { ref_prefix: 'SLDR', ai_promise: PROMISE } : {},
}));

let fake: FakeSupabase;
let rows: Row[];
let readError: unknown;
// What org_feature_secret (Vault) answers.
let secretResult: { data?: unknown; error?: unknown } | Error;

const eqValue = (filters: Array<[string, string, unknown]>, col: string) => filters.find(([op, c]) => op === 'eq' && c === col)?.[2];

const resolve: Resolver = (call) => {
    if (call.table === 'platform_settings') return { data: { value: DEFAULT_ORG }, error: null };
    if (call.table !== 'org_features') return { data: null, error: null };
    if (readError) return { data: null, error: readError };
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
};

const featureReads = () => fake.calls.filter((c) => c.table === 'org_features').length;

beforeEach(() => {
    vi.clearAllMocks();
    resetOrgFeaturesCache();
    rows = [...SEED];
    readError = null;
    secretResult = { data: null, error: null };
    fake = makeFakeSupabase({
        resolve,
        rpc: () => {
            if (secretResult instanceof Error) throw secretResult;
            return secretResult;
        },
    });
    h.svc = fake.client;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('getOrgFeatures', () => {
    it("reads the default org's seeded rows: five features on, ai_followups off", async () => {
        const features = await getOrgFeatures(DEFAULT_ORG);
        expect(features.email).toEqual({ enabled: true, config: {} });
        expect(features.proposals).toEqual({ enabled: true, config: { ref_prefix: 'SLDR', ai_promise: PROMISE } });
        expect(features.meetings.enabled && features.zoom.enabled && features.digest.enabled).toBe(true);
        expect(features.ai_followups).toEqual({ enabled: false, config: null });
        const read = fake.calls.find((c) => c.table === 'org_features')!;
        expect(read.select).toBe('feature, enabled, config');
        expect(read.filters).toEqual([['eq', 'org_id', DEFAULT_ORG]]);
    });

    it('an org without rows has everything off', async () => {
        const features = await getOrgFeatures(OTHER_ORG);
        for (const f of Object.values(features)) expect(f).toEqual({ enabled: false, config: null });
    });

    it('a switched-off row is off, with its config kept', async () => {
        rows = [{ org_id: OTHER_ORG, feature: 'digest', enabled: false, config: { hour: 7 } }];
        await expect(getOrgFeature(OTHER_ORG, 'digest')).resolves.toEqual({ enabled: false, config: { hour: 7 } });
    });

    it('caches per org for 60 s', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-07T09:00:00Z'));
        await getOrgFeature(DEFAULT_ORG, 'email');
        await getOrgFeature(DEFAULT_ORG, 'zoom');
        expect(featureReads()).toBe(1);
        await getOrgFeature(OTHER_ORG, 'zoom');
        expect(featureReads()).toBe(2);

        rows = rows.map((r) => (r.feature === 'zoom' ? { ...r, enabled: false } : r));
        vi.setSystemTime(new Date('2026-12-07T09:00:59Z'));
        expect((await getOrgFeature(DEFAULT_ORG, 'zoom')).enabled).toBe(true);
        vi.setSystemTime(new Date('2026-12-07T09:01:01Z'));
        expect((await getOrgFeature(DEFAULT_ORG, 'zoom')).enabled).toBe(false);
        expect(featureReads()).toBe(3);
    });

    it('a read error is OFF, logged and not cached', async () => {
        readError = { code: '57014', message: 'canceling statement due to statement timeout' };
        const features = await getOrgFeatures(DEFAULT_ORG);
        expect(Object.values(features).every((f) => !f.enabled)).toBe(true);
        expect(console.error).toHaveBeenCalled();

        readError = null;
        expect((await getOrgFeature(DEFAULT_ORG, 'email')).enabled).toBe(true);
        expect(featureReads()).toBe(2);
    });

    it('a read error after the cache expired keeps the last value read, and the next call reads again', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-07T09:00:00Z'));
        expect((await getOrgFeature(DEFAULT_ORG, 'meetings')).enabled).toBe(true);

        rows = rows.map((r) => (r.feature === 'meetings' ? { ...r, enabled: false } : r));
        readError = { code: '57014', message: 'canceling statement due to statement timeout' };
        vi.setSystemTime(new Date('2026-12-07T09:01:01Z'));
        const kept = await getOrgFeatures(DEFAULT_ORG);
        expect(kept.meetings.enabled).toBe(true);
        expect(kept.proposals).toEqual({ enabled: true, config: { ref_prefix: 'SLDR', ai_promise: PROMISE } });
        expect(featureReads()).toBe(2);

        readError = null;
        expect((await getOrgFeature(DEFAULT_ORG, 'meetings')).enabled).toBe(false);
        expect(featureReads()).toBe(3);
    });

    it('without a service-role client everything is off', async () => {
        h.svc = null;
        expect((await getOrgFeature(DEFAULT_ORG, 'email')).enabled).toBe(false);
    });

    it('an invalid config is OFF and reported once per process (no value in the report)', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-07T09:00:00Z'));
        rows = rows.map((r) => (r.feature === 'zoom' ? { ...r, config: { host_user: 'me', secret: 'rahasia-palsu' } } : r));

        const features = await getOrgFeatures(DEFAULT_ORG);
        expect(features.zoom).toEqual({ enabled: false, config: null });
        expect(features.email.enabled).toBe(true);
        expect(h.record).toHaveBeenCalledTimes(1);
        expect(h.record).toHaveBeenCalledWith(fake.client, 'feature_config_invalid', { orgId: DEFAULT_ORG, detail: 'zoom' });
        expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('rahasia-palsu');

        vi.setSystemTime(new Date('2026-12-07T09:02:00Z'));
        expect((await getOrgFeature(DEFAULT_ORG, 'zoom')).enabled).toBe(false);
        expect(featureReads()).toBe(2);
        expect(h.record).toHaveBeenCalledTimes(1);
    });
});

describe('listOrgsWithFeature', () => {
    it('lists the orgs with the feature on and a valid config, uncached', async () => {
        rows = [
            ...SEED,
            { org_id: OTHER_ORG, feature: 'digest', enabled: true, config: { to: ['620000000001'], hour: 7 } },
            { org_id: 'cccccccc-0000-4000-8000-00000000000c', feature: 'digest', enabled: true, config: { hour: 99 } },
            { org_id: 'dddddddd-0000-4000-8000-00000000000d', feature: 'digest', enabled: false, config: {} },
        ];
        await expect(listOrgsWithFeature('digest')).resolves.toEqual([
            { orgId: DEFAULT_ORG, config: {} },
            { orgId: OTHER_ORG, config: { to: ['620000000001'], hour: 7 } },
        ]);
        expect(h.record).toHaveBeenCalledWith(fake.client, 'feature_config_invalid', {
            orgId: 'cccccccc-0000-4000-8000-00000000000c',
            detail: 'digest',
        });
        await listOrgsWithFeature('digest');
        expect(featureReads()).toBe(2);
        expect(fake.calls[0].filters).toEqual([
            ['eq', 'feature', 'digest'],
            ['eq', 'enabled', true],
        ]);
    });

    it('a read error lists no org', async () => {
        readError = { code: '57014' };
        await expect(listOrgsWithFeature('digest')).resolves.toEqual([]);
    });
});

describe('envFallbackAllowed (transitional, KEA-7)', () => {
    it('only the default org, and only while its feature is on', async () => {
        await expect(envFallbackAllowed(DEFAULT_ORG, 'zoom')).resolves.toBe(true);
        await expect(envFallbackAllowed(DEFAULT_ORG, 'ai_followups')).resolves.toBe(false);

        rows = ['email', 'meetings', 'zoom', 'digest'].map((feature) => ({ org_id: OTHER_ORG, feature, enabled: true, config: {} }));
        for (const key of ['email', 'meetings', 'zoom', 'digest'] as const) {
            await expect(envFallbackAllowed(OTHER_ORG, key)).resolves.toBe(false);
        }
    });

    it('the default org with a feature switched off does not use its env either', async () => {
        rows = rows.map((r) => (r.feature === 'email' ? { ...r, enabled: false } : r));
        await expect(envFallbackAllowed(DEFAULT_ORG, 'email')).resolves.toBe(false);
    });
});

describe('resolveSender (the env part transitional, KEA-7)', () => {
    const ENV_FROM = 'Pengirim Default <halo@default.test>';
    const TENANT = { from: 'Tim Contoh <tim@mail.contoh.test>', reply_to: 'sales@contoh.test' };

    beforeEach(() => vi.stubEnv('SAILENDRA_FROM_EMAIL', ENV_FROM));
    afterEach(() => vi.unstubAllEnvs());

    it('email off: no sender, even for the default org with the env set', async () => {
        rows = rows.map((r) => (r.feature === 'email' ? { ...r, enabled: false } : r));
        await expect(resolveSender(DEFAULT_ORG)).resolves.toBeNull();
        rows = [{ org_id: OTHER_ORG, feature: 'email', enabled: false, config: TENANT }];
        await expect(resolveSender(OTHER_ORG)).resolves.toBeNull();
    });

    it("the org's own from, with its reply_to", async () => {
        rows = [{ org_id: OTHER_ORG, feature: 'email', enabled: true, config: TENANT }];
        await expect(resolveSender(OTHER_ORG)).resolves.toEqual({ from: TENANT.from, replyTo: TENANT.reply_to });
    });

    it('the default org without a from: the env sender and no reply-to, as before', async () => {
        await expect(resolveSender(DEFAULT_ORG)).resolves.toStrictEqual({ from: ENV_FROM });
        vi.stubEnv('SAILENDRA_FROM_EMAIL', '');
        await expect(resolveSender(DEFAULT_ORG)).resolves.toBeNull();
    });

    it('the default org with its own from no longer uses the env', async () => {
        rows = rows.map((r) => (r.feature === 'email' ? { ...r, config: { from: TENANT.from } } : r));
        await expect(resolveSender(DEFAULT_ORG)).resolves.toEqual({ from: TENANT.from });
    });

    it('another org with email on and an empty config gets no sender, even with the env set', async () => {
        rows = [{ org_id: OTHER_ORG, feature: 'email', enabled: true, config: {} }];
        await expect(resolveSender(OTHER_ORG)).resolves.toBeNull();
    });
});

describe('resolveZoom (the env part transitional, KEA-7)', () => {
    const TENANT_ZOOM = { account_id: 'acct-contoh', client_id: 'cid-contoh', host_user: 'host@contoh.test' };
    const secretReads = () => fake.rpcCalls.filter((c) => c.name === 'org_feature_secret');

    beforeEach(() => {
        vi.stubEnv('ZOOM_ACCOUNT_ID', 'acct-palsu');
        vi.stubEnv('ZOOM_CLIENT_ID', 'cid-palsu');
        vi.stubEnv('ZOOM_CLIENT_SECRET', 'secret-palsu');
        vi.stubEnv('ZOOM_HOST_USER', '');
    });
    afterEach(() => vi.unstubAllEnvs());

    it('zoom off: null, without reading Vault, even for the default org with the env set', async () => {
        rows = rows.map((r) => (r.feature === 'zoom' ? { ...r, enabled: false } : r));
        await expect(resolveZoom(DEFAULT_ORG)).resolves.toBeNull();
        rows = [{ org_id: OTHER_ORG, feature: 'zoom', enabled: false, config: TENANT_ZOOM }];
        await expect(resolveZoom(OTHER_ORG)).resolves.toBeNull();
        expect(secretReads()).toEqual([]);
    });

    it("the org's own config with its Vault secret", async () => {
        rows = [{ org_id: OTHER_ORG, feature: 'zoom', enabled: true, config: TENANT_ZOOM }];
        secretResult = { data: 'rahasia-contoh', error: null };
        await expect(resolveZoom(OTHER_ORG)).resolves.toEqual({
            accountId: 'acct-contoh',
            clientId: 'cid-contoh',
            clientSecret: 'rahasia-contoh',
            hostUser: 'host@contoh.test',
            source: 'org',
        });
        expect(secretReads()).toEqual([{ name: 'org_feature_secret', args: { p_org: OTHER_ORG, p_feature: 'zoom' } }]);
    });

    it('another org without its secret, or with an incomplete config, gets null even with the ZOOM_* env set', async () => {
        rows = [{ org_id: OTHER_ORG, feature: 'zoom', enabled: true, config: TENANT_ZOOM }];
        await expect(resolveZoom(OTHER_ORG)).resolves.toBeNull();
        secretResult = { data: '', error: null };
        await expect(resolveZoom(OTHER_ORG)).resolves.toBeNull();

        resetOrgFeaturesCache();
        fake.rpcCalls.length = 0;
        rows = [{ org_id: OTHER_ORG, feature: 'zoom', enabled: true, config: { account_id: 'acct-contoh', client_id: 'cid-contoh' } }];
        secretResult = { data: 'rahasia-contoh', error: null };
        await expect(resolveZoom(OTHER_ORG)).resolves.toBeNull();
        expect(secretReads()).toEqual([]);
    });

    it("the default org without its own config: the ZOOM_* env as before, host 'me' when unset", async () => {
        await expect(resolveZoom(DEFAULT_ORG)).resolves.toEqual({
            accountId: 'acct-palsu',
            clientId: 'cid-palsu',
            clientSecret: 'secret-palsu',
            hostUser: 'me',
            source: 'env',
        });
        expect(secretReads()).toEqual([]);
        vi.stubEnv('ZOOM_HOST_USER', 'host@default.test');
        await expect(resolveZoom(DEFAULT_ORG)).resolves.toMatchObject({ hostUser: 'host@default.test', source: 'env' });
        vi.stubEnv('ZOOM_CLIENT_SECRET', ' ');
        await expect(resolveZoom(DEFAULT_ORG)).resolves.toBeNull();
    });

    it('the default org with its own config and secret no longer uses the env', async () => {
        rows = rows.map((r) => (r.feature === 'zoom' ? { ...r, config: TENANT_ZOOM } : r));
        secretResult = { data: 'rahasia-contoh', error: null };
        await expect(resolveZoom(DEFAULT_ORG)).resolves.toMatchObject({ accountId: 'acct-contoh', source: 'org' });
    });

    it('a failed secret read is logged and answers null, never the env', async () => {
        rows = rows.map((r) => (r.feature === 'zoom' ? { ...r, config: TENANT_ZOOM } : r));
        secretResult = { data: null, error: { code: '42501', message: 'permission denied' } };
        await expect(resolveZoom(DEFAULT_ORG)).resolves.toBeNull();
        secretResult = new Error('network down');
        await expect(resolveZoom(DEFAULT_ORG)).resolves.toBeNull();
        expect(console.error).toHaveBeenCalledTimes(2);
    });
});

describe('resolveMeetings (the env part transitional, KEA-7)', () => {
    const DEFAULTS = { durationMin: 40, salesEmails: [], notifyWa: [], notifyTemplate: 'meeting_notify', notifyLang: 'id' };

    afterEach(() => vi.unstubAllEnvs());

    it("another org's own settings", async () => {
        rows = [
            {
                org_id: OTHER_ORG,
                feature: 'meetings',
                enabled: true,
                config: {
                    duration_min: 60,
                    sales_emails: ['sales@contoh.test'],
                    notify_wa: ['620000000001'],
                    notify_template: 'rapat_baru',
                    notify_lang: 'en_US',
                },
            },
        ];
        await expect(resolveMeetings(OTHER_ORG)).resolves.toEqual({
            durationMin: 60,
            salesEmails: ['sales@contoh.test'],
            notifyWa: ['620000000001'],
            notifyTemplate: 'rapat_baru',
            notifyLang: 'en_US',
        });
    });

    it('another org with an empty config gets the defaults, never the env', async () => {
        vi.stubEnv('MEETING_DURATION_MIN', '60');
        vi.stubEnv('SALES_NOTIFY_EMAIL', 'sales@default.test');
        vi.stubEnv('MEETING_NOTIFY_WHATSAPP', '620000000009');
        vi.stubEnv('MEETING_NOTIFY_TEMPLATE', 'env_template');
        vi.stubEnv('MEETING_NOTIFY_LANG', 'en');
        rows = [{ org_id: OTHER_ORG, feature: 'meetings', enabled: true, config: {} }];
        await expect(resolveMeetings(OTHER_ORG)).resolves.toEqual(DEFAULTS);
        // Nor the old hard-coded sales address.
        vi.stubEnv('SALES_NOTIFY_EMAIL', '');
        await expect(resolveMeetings(OTHER_ORG)).resolves.toEqual(DEFAULTS);
    });

    it('the default org gets the env values exactly as read before', async () => {
        vi.stubEnv('MEETING_DURATION_MIN', '60');
        vi.stubEnv('SALES_NOTIFY_EMAIL', 'sales@default.test');
        vi.stubEnv('MEETING_NOTIFY_WHATSAPP', '+62 812-0000-0001, 620000000002');
        vi.stubEnv('MEETING_NOTIFY_TEMPLATE', ' rapat_env ');
        vi.stubEnv('MEETING_NOTIFY_LANG', '');
        await expect(resolveMeetings(DEFAULT_ORG)).resolves.toEqual({
            durationMin: 60,
            salesEmails: ['sales@default.test'],
            notifyWa: ['6281200000001', '620000000002'],
            notifyTemplate: 'rapat_env',
            notifyLang: 'id',
        });
    });

    it('the default org with the env unset: 40 minutes and the old sales address, as before', async () => {
        for (const key of ['MEETING_DURATION_MIN', 'SALES_NOTIFY_EMAIL', 'MEETING_NOTIFY_WHATSAPP', 'MEETING_NOTIFY_TEMPLATE', 'MEETING_NOTIFY_LANG']) {
            vi.stubEnv(key, '');
        }
        await expect(resolveMeetings(DEFAULT_ORG)).resolves.toEqual({ ...DEFAULTS, salesEmails: ['sales@sailendra.co.id'] });
        // Out of range (10..240) or not a number: 40, as before.
        for (const value of ['5', '300', 'empat puluh']) {
            vi.stubEnv('MEETING_DURATION_MIN', value);
            expect((await resolveMeetings(DEFAULT_ORG)).durationMin).toBe(40);
        }
    });

    it("the default org's own config wins field by field", async () => {
        vi.stubEnv('MEETING_DURATION_MIN', '60');
        vi.stubEnv('SALES_NOTIFY_EMAIL', 'sales@default.test');
        rows = rows.map((r) => (r.feature === 'meetings' ? { ...r, config: { sales_emails: [] } } : r));
        await expect(resolveMeetings(DEFAULT_ORG)).resolves.toMatchObject({ durationMin: 60, salesEmails: [] });
    });

    it('the default org with meetings off does not use the env either', async () => {
        vi.stubEnv('SALES_NOTIFY_EMAIL', 'sales@default.test');
        rows = rows.map((r) => (r.feature === 'meetings' ? { ...r, enabled: false } : r));
        await expect(resolveMeetings(DEFAULT_ORG)).resolves.toEqual(DEFAULTS);
    });
});

describe('resolveDigest (the env part transitional, KEA-7)', () => {
    const DEFAULTS = { to: [], hour: 8, template: 'followup_digest', lang: 'id' };
    const stubDigestEnv = () => {
        vi.stubEnv('FOLLOWUP_DIGEST_TO', '620000000009');
        vi.stubEnv('FOLLOWUP_DIGEST_HOUR', '6');
        vi.stubEnv('FOLLOWUP_DIGEST_TEMPLATE', 'env_digest');
        vi.stubEnv('FOLLOWUP_DIGEST_LANG', 'en');
    };

    afterEach(() => vi.unstubAllEnvs());

    it("another org's own settings", async () => {
        stubDigestEnv();
        rows = [
            {
                org_id: OTHER_ORG,
                feature: 'digest',
                enabled: true,
                config: { to: ['620000000001', '620000000002'], hour: 7, template: 'ringkasan_pagi', lang: 'en_US' },
            },
        ];
        await expect(resolveDigest(OTHER_ORG)).resolves.toEqual({
            to: ['620000000001', '620000000002'],
            hour: 7,
            template: 'ringkasan_pagi',
            lang: 'en_US',
        });
    });

    it('another org with an empty config gets the defaults and no recipients, never the env', async () => {
        stubDigestEnv();
        rows = [{ org_id: OTHER_ORG, feature: 'digest', enabled: true, config: {} }];
        await expect(resolveDigest(OTHER_ORG)).resolves.toEqual(DEFAULTS);
    });

    it('the default org gets the env values exactly as read before', async () => {
        vi.stubEnv('FOLLOWUP_DIGEST_TO', ' 620000000009 ');
        vi.stubEnv('FOLLOWUP_DIGEST_HOUR', '6');
        vi.stubEnv('FOLLOWUP_DIGEST_TEMPLATE', ' env_digest ');
        vi.stubEnv('FOLLOWUP_DIGEST_LANG', '');
        await expect(resolveDigest(DEFAULT_ORG)).resolves.toEqual({
            to: ['620000000009'],
            hour: 6,
            template: 'env_digest',
            lang: 'id',
        });
        // One number, as before: a comma is not split.
        vi.stubEnv('FOLLOWUP_DIGEST_TO', '620000000009,620000000008');
        expect((await resolveDigest(DEFAULT_ORG)).to).toEqual(['620000000009,620000000008']);
    });

    it('the default org with the env unset: no recipients (no digest) and 08:00, as before', async () => {
        for (const key of ['FOLLOWUP_DIGEST_TO', 'FOLLOWUP_DIGEST_HOUR', 'FOLLOWUP_DIGEST_TEMPLATE', 'FOLLOWUP_DIGEST_LANG']) {
            vi.stubEnv(key, '');
        }
        await expect(resolveDigest(DEFAULT_ORG)).resolves.toEqual(DEFAULTS);
        vi.stubEnv('FOLLOWUP_DIGEST_TO', '  ');
        expect((await resolveDigest(DEFAULT_ORG)).to).toEqual([]);
        // Not a number: 8, as before (no new clamping of a number).
        vi.stubEnv('FOLLOWUP_DIGEST_HOUR', 'jam delapan');
        expect((await resolveDigest(DEFAULT_ORG)).hour).toBe(8);
        vi.stubEnv('FOLLOWUP_DIGEST_HOUR', '25');
        expect((await resolveDigest(DEFAULT_ORG)).hour).toBe(25);
    });

    it("the default org's own config wins field by field", async () => {
        stubDigestEnv();
        rows = rows.map((r) => (r.feature === 'digest' ? { ...r, config: { to: ['620000000001'], hour: 7 } } : r));
        await expect(resolveDigest(DEFAULT_ORG)).resolves.toEqual({
            to: ['620000000001'],
            hour: 7,
            template: 'env_digest',
            lang: 'en',
        });
    });

    it('the default org with digest off does not use the env either', async () => {
        stubDigestEnv();
        rows = rows.map((r) => (r.feature === 'digest' ? { ...r, enabled: false } : r));
        await expect(resolveDigest(DEFAULT_ORG)).resolves.toEqual(DEFAULTS);
    });
});
