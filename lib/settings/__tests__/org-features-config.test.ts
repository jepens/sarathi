import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    FEATURE_CONFIG_SCHEMAS,
    FEATURE_KEYS,
    featureConfigProblems,
    isFeatureKey,
} from '@/lib/settings/org-features-config.mjs';

// The config of each optional feature (org_features.config, D40; design
// appendix B), shared by the app and scripts/org-features.mjs. Fake addresses
// and numbers only.

const valid = (key: Parameters<typeof featureConfigProblems>[0], config: unknown) =>
    expect(featureConfigProblems(key, config)).toEqual([]);
const invalid = (key: Parameters<typeof featureConfigProblems>[0], config: unknown) =>
    expect(featureConfigProblems(key, config).length).toBeGreaterThan(0);

describe('feature keys', () => {
    it('match the CHECK constraint of migration 0078 (the list of 0077 plus photo_reading)', () => {
        const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '0078_org_features_photo_reading.sql'), 'utf8');
        const list = /check \(feature in \(([^)]*)\)\)/.exec(sql)?.[1] ?? '';
        const dbKeys = list.split(',').map((k) => k.trim().replace(/'/g, ''));
        expect([...FEATURE_KEYS].sort()).toEqual(dbKeys.sort());
        expect(Object.keys(FEATURE_CONFIG_SCHEMAS).sort()).toEqual(dbKeys.sort());
    });

    it('isFeatureKey knows exactly those', () => {
        expect(FEATURE_KEYS.every(isFeatureKey)).toBe(true);
        expect(isFeatureKey('whatsapp')).toBe(false);
        expect(isFeatureKey('toString')).toBe(false);
        expect(isFeatureKey(undefined)).toBe(false);
    });
});

describe('valid configs', () => {
    it('an empty config is valid for every feature (the 0076 seed)', () => {
        for (const key of FEATURE_KEYS) valid(key, {});
    });

    it("the default org's seeded proposals row is valid", () => {
        valid('proposals', {
            ref_prefix: 'SLDR',
            ai_promise:
                'Siap kak, proposal akan kami siapkan dan kirimkan ke email kakak dalam 24 jam ya. Tim kami review dulu biar penawarannya pas dengan kebutuhan acara.',
        });
        valid('proposals', { ai_promise: null });
    });

    it('a complete tenant config is valid', () => {
        valid('email', { from: 'Contoh Kreatif <halo@mail.contoh.test>', reply_to: 'sales@contoh.test' });
        valid('proposals', { ref_prefix: 'CK1' });
        valid('meetings', {
            duration_min: 40,
            sales_emails: ['sales@contoh.test'],
            notify_wa: ['620000000001'],
            notify_template: 'meeting_notify',
            notify_lang: 'id',
        });
        valid('zoom', { account_id: 'AbC-123_xyz', client_id: 'clientid0001', host_user: 'host@contoh.test' });
        valid('digest', { to: ['620000000002'], hour: 8, template: 'followup_digest', lang: 'en_US' });
        valid('ai_followups', {
            steps: [
                { delay_min: 180, prompt: 'Sapa lagi dengan sopan.' },
                { delay_min: 580, prompt: 'Tawarkan bantuan terakhir.' },
            ],
            handoff_after_last: true,
            send_hours: { start: 8, end: 20 },
        });
        valid('ai_followups', { steps: [{ delay_min: 5, prompt: 'x' }], send_hours: null });
    });
});

describe('invalid configs', () => {
    it('refuses unknown keys (a typo never passes) and non-objects', () => {
        invalid('email', { replyTo: 'sales@contoh.test' });
        invalid('zoom', { client_secret: 'tidak-boleh-di-sini' });
        invalid('digest', []);
        invalid('digest', null);
    });

    it('email: a sender needs a name and an address; reply_to is an address', () => {
        invalid('email', { from: 'halo@mail.contoh.test' });
        invalid('email', { from: 'Contoh <bukan-alamat>' });
        invalid('email', { from: 'Con\ntoh <halo@mail.contoh.test>' });
        invalid('email', { reply_to: 'bukan-alamat' });
    });

    it('proposals: prefix and promise rules', () => {
        invalid('proposals', { ref_prefix: 'ijk' });
        invalid('proposals', { ref_prefix: 'TOOLONG7' });
        invalid('proposals', { ai_promise: '' });
        invalid('proposals', { ai_promise: '   ' });
        invalid('proposals', { ai_promise: 'baris satu\nbaris dua' });
        invalid('proposals', { ai_promise: 'x'.repeat(501) });
        valid('proposals', { ai_promise: 'x'.repeat(500) });
    });

    it('meetings: duration, recipients and template rules', () => {
        invalid('meetings', { duration_min: 10 });
        invalid('meetings', { duration_min: 40.5 });
        invalid('meetings', { sales_emails: Array.from({ length: 6 }, (_, i) => `s${i}@contoh.test`) });
        invalid('meetings', { notify_wa: ['+62 800-0000'] });
        invalid('meetings', { notify_template: 'Meeting Notify' });
        invalid('meetings', { notify_lang: 'indonesia' });
    });

    it('zoom: the host must be an explicit email, never "me"', () => {
        invalid('zoom', { host_user: 'me' });
        invalid('zoom', { account_id: 'ada spasi' });
    });

    it('digest: 1-5 recipients and an hour of the day', () => {
        invalid('digest', { to: [] });
        invalid('digest', { to: ['620000000001', '620000000002', '620000000003', '620000000004', '620000000005', '620000000006'] });
        invalid('digest', { hour: 24 });
    });

    it('ai_followups: at most 2 increasing steps and a sane send window', () => {
        const step = (delay_min: number) => ({ delay_min, prompt: 'p' });
        invalid('ai_followups', { steps: [] });
        invalid('ai_followups', { steps: [step(10), step(20), step(30)] });
        invalid('ai_followups', { steps: [step(580), step(180)] });
        invalid('ai_followups', { steps: [step(180), step(180)] });
        invalid('ai_followups', { steps: [step(4)] });
        invalid('ai_followups', { steps: [step(1381)] });
        invalid('ai_followups', { steps: [{ delay_min: 10, prompt: '' }] });
        invalid('ai_followups', { send_hours: { start: 20, end: 8 } });
        invalid('ai_followups', { send_hours: { start: 8 } });
        invalid('ai_followups', { handoff_after_last: 'ya' });
    });

    it('names the field and the rule, never the value', () => {
        const problems = featureConfigProblems('meetings', {
            sales_emails: ['bukan-alamat-rahasia'],
            notify_wa: ['nomor-rahasia'],
        });
        expect(problems.some((p) => p.startsWith('sales_emails.0:'))).toBe(true);
        expect(problems.some((p) => p.startsWith('notify_wa.0:'))).toBe(true);
        expect(problems.join('\n')).not.toMatch(/rahasia/);
    });
});
