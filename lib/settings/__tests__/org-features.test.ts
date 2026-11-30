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
    resolveSender,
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
    fake = makeFakeSupabase({ resolve });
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
