import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    NOTE_PROBLEM,
    PROPOSALS_TENANT_READY,
    SECRET_PHASES,
    TO_PROBLEM,
    WRITE_PHASES,
    configPathProblem,
    emailSender,
    emailTestMessage,
    enableRefusal,
    featureLine,
    maskDigits,
    offboardRefusal,
    orgStatusLines,
    parseArgs,
    parseConfigText,
    planSet,
    secretPhaseRefusal,
    showValue,
    zoomError,
    zoomSecretProblem,
    zoomSetup,
    zoomTestMeeting,
    zoomTokenRequest,
    type FeatureRow,
} from '../org-features.mjs';

// Helpers of the org features script (task 3.10, PR-4). Fake, low-entropy
// values only, so the repo's secret scanner stays quiet.

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const DEFAULT_ORG = 'dddddddd-0000-4000-8000-00000000000d';
const BASE = ['--expect-ref=local-54321', `--org=${ORG}`];
const UPDATED = '2026-12-04T10:12:00Z';

function row(feature: string, over: Partial<FeatureRow> = {}): FeatureRow {
    return { feature, enabled: false, config: {}, secret_id: null, note: '', updated_at: UPDATED, ...over };
}

describe('parseArgs', () => {
    it('reads set with its arguments and flags', () => {
        const { opts, errors } = parseArgs([
            ...BASE, '--phase=set', '--feature=email', '--config=C:/luar/email.json', '--enable', '--note=uji', '--confirm',
        ]);
        expect(errors).toEqual([]);
        expect(opts).toMatchObject({
            phase: 'set', org: ORG, feature: 'email', config: 'C:/luar/email.json', enable: true, disable: false,
            note: 'uji', confirm: true,
        });
    });

    it('status needs no org; every other phase does', () => {
        expect(parseArgs(['--phase=status', '--expect-ref=x']).errors).toEqual([]);
        expect(parseArgs(['--phase=offboard', '--expect-ref=x']).errors).toContain('--org=<uuid> is required');
        expect(parseArgs(['--phase=offboard', '--expect-ref=x', '--org=bukan-uuid']).errors).toContain('--org must be a uuid');
        // The database ids are lower case: status compares them as text.
        expect(parseArgs(['--phase=status', '--expect-ref=x', `--org=${ORG.toUpperCase()}`]).opts.org).toBe(ORG);
        expect(parseArgs(['--phase=status', `--org=${ORG}`]).errors).toContain('--expect-ref is required');
        expect(parseArgs(['--phase=nope', '--expect-ref=x']).errors[0]).toMatch(/^--phase must be one of/);
    });

    it('checks the set arguments', () => {
        const set = (...a: string[]) => parseArgs([...BASE, '--phase=set', ...a]).errors;
        expect(set('--feature=portal', '--enable')).toContain(
            '--feature must be one of email, proposals, zoom, meetings, digest, ai_followups'
        );
        expect(set('--feature=zoom', '--enable', '--disable')).toContain('--enable and --disable cannot be combined');
        expect(set('--feature=zoom')).toContain('--phase=set needs --config=<file>, --enable, --disable or --note');
        expect(set('--feature=zoom', '--config=')).toContain('--config=<file> needs a path');
        expect(set('--feature=zoom', `--note=${'x'.repeat(501)}`)).toContain(NOTE_PROBLEM);
        expect(set('--feature=zoom', '--note=baris\nbaru')).toContain(NOTE_PROBLEM);
        expect(set('--feature=zoom', '--disable')).toEqual([]);
        expect(set('--feature=zoom', '--note=catatan saja')).toEqual([]);
    });

    it('keeps the set-only and email-test-only arguments to their phase', () => {
        expect(parseArgs([...BASE, '--phase=zoom-test', '--enable']).errors).toContain(
            '--feature, --config, --note, --enable and --disable belong to --phase=set'
        );
        expect(parseArgs([...BASE, '--phase=set', '--feature=email', '--enable', '--to=tim@contoh.test']).errors).toContain(
            '--to belongs to --phase=email-test'
        );
    });

    it('email-test needs a valid --to, normalized', () => {
        expect(parseArgs([...BASE, '--phase=email-test']).errors).toContain(TO_PROBLEM);
        expect(parseArgs([...BASE, '--phase=email-test', '--to=bukan-alamat']).errors).toContain(TO_PROBLEM);
        const ok = parseArgs([...BASE, '--phase=email-test', '--to= Tim@Contoh.TEST ']);
        expect(ok.errors).toEqual([]);
        expect(ok.opts.to).toBe('tim@contoh.test');
    });

    it('never echoes an unknown argument (it could be a pasted secret)', () => {
        const { errors } = parseArgs([...BASE, '--phase=status', '--secret=RAHASIA-RAHASIA-RAHASIA', 'RAHASIA-RAHASIA']);
        expect(errors.join(' ')).not.toContain('RAHASIA');
        expect(errors).toContain('unknown argument (not echoed; secrets are never passed as arguments, the script asks for them)');
    });
});

describe('secrets', () => {
    it('takes the Zoom secret only in an interactive terminal', () => {
        expect([...SECRET_PHASES]).toEqual(['zoom-secret']);
        expect(secretPhaseRefusal('zoom-secret', { stdin: false, stdout: true })).toMatch(/interactive terminal/);
        expect(secretPhaseRefusal('zoom-secret', { stdin: true, stdout: false })).toMatch(/interactive terminal/);
        expect(secretPhaseRefusal('zoom-secret', { stdin: true, stdout: true })).toBeNull();
        expect(secretPhaseRefusal('zoom-test', { stdin: false, stdout: false })).toBeNull();
        expect(WRITE_PHASES.has('status')).toBe(false);
        expect([...WRITE_PHASES].sort()).toEqual(['email-test', 'offboard', 'set', 'zoom-secret', 'zoom-test']);
    });

    it('uses the secret shape of org_feature_set_secret (16-256 visible ASCII)', () => {
        expect(zoomSecretProblem('a'.repeat(16))).toBeNull();
        expect(zoomSecretProblem('a'.repeat(256))).toBeNull();
        expect(zoomSecretProblem('a'.repeat(15))).toBe('must be 16-256 characters long');
        expect(zoomSecretProblem('rahasia palsu dengan spasi')).toBe('must be visible ASCII characters without spaces or line breaks');
    });
});

describe('the config file', () => {
    const repo = path.resolve('/kerja/sarathi');
    const exists = (gitDirs: string[]) => (p: string) => gitDirs.map((d) => path.join(path.resolve(d), '.git')).includes(p);

    it('must live outside every working tree', () => {
        expect(configPathProblem(path.join(repo, 'email.json'), repo, exists([repo]))).toMatch(/^--config refused: it is inside the repository/);
        expect(configPathProblem(path.resolve('/kerja/lain/x.json'), repo, exists(['/kerja/lain']))).toMatch(/inside a git working tree/);
        expect(configPathProblem(path.resolve('/rahasia/ijk/email.json'), repo, exists([repo]))).toBeNull();
    });

    it('holds one JSON object; its content is never quoted', () => {
        const bad = parseConfigText('{"from": tim@contoh.test}');
        expect(bad.problem).toBe('--config: the file is not valid JSON (its content is not shown)');
        expect(String(bad.problem)).not.toContain('contoh');
        expect(parseConfigText('[1]').problem).toBe('--config: the file must hold one JSON object');
        expect(parseConfigText('null').problem).toBe('--config: the file must hold one JSON object');
        expect(parseConfigText('\uFEFF{"hour": 8}')).toEqual({ config: { hour: 8 }, problem: null });
    });
});

describe('masking', () => {
    it('masks numbers and addresses in config values, and shows long text whole', () => {
        expect(maskDigits('628110000001')).toBe('••••••••0001');
        expect(maskDigits('jam 8 sampai 20')).toBe('jam 8 sampai 20');
        expect(showValue(['628110000001'])).toBe('["••••••••0001"]');
        expect(showValue('Contoh Kreatif <halo@mail.contoh.test>')).toBe('"Contoh Kreatif <h•••@m•••.test>"');
        expect(showValue(undefined)).toBe('(none)');
        expect(showValue(null)).toBe('null');
        // The owner approves --confirm from the dry-run: a change at the end of a long AI text must show.
        expect(showValue('x'.repeat(100))).toBe(`"${'x'.repeat(100)}"`);
    });
});

describe('status', () => {
    it('shows the switch, validity, completeness, secret and time, never a value', () => {
        expect(featureLine('email', null, false)).toBe('  email        off  no row');
        expect(featureLine('email', row('email', { enabled: true, config: { from: 'Tim <tim@contoh.test>' } }), false)).toBe(
            '  email        ON   complete, updated 2026-12-04 10:12 UTC'
        );
        expect(featureLine('email', row('email', { config: {} }), false)).toBe(
            '  email        off  incomplete, missing from (the app skips what needs them), updated 2026-12-04 10:12 UTC'
        );
        expect(featureLine('email', row('email', { enabled: true }), true)).toContain('env fallback for from (default org, until PR-12)');
        const invalid = featureLine('digest', row('digest', { enabled: true, config: { to: ['0811'] } }), false);
        expect(invalid).toContain('INVALID, treated as off: to.0: must be 8-15 digits');
        expect(invalid).not.toContain('0811');
        expect(featureLine('zoom', row('zoom', { config: { account_id: 'akun', client_id: 'klien', host_user: 'host@contoh.test' } }), false))
            .toContain('incomplete, missing secret (the app skips what needs them), secret no');
        expect(featureLine('zoom', row('zoom', { secret_id: 'x', config: { account_id: 'akun', client_id: 'klien', host_user: 'host@contoh.test' } }), false))
            .toContain('complete, secret yes');
        // ai_followups has no env value, even for the default org.
        expect(featureLine('ai_followups', row('ai_followups'), true)).toContain('incomplete, missing steps');
        expect(featureLine('proposals', row('proposals', { note: 'seed 0076 (D40)' }), true)).toContain('note "seed 0076 (D40)"');
    });

    it('lists every feature of the org in the switch-on order', () => {
        const lines = orgStatusLines({ id: DEFAULT_ORG, name: 'Sailendra' }, [row('proposals', { enabled: true })], true);
        expect(lines[0]).toBe(`org ${DEFAULT_ORG} "Sailendra" (default org)`);
        expect(lines.slice(1).map((l) => l.trim().split(/\s+/)[0])).toEqual([
            'email', 'proposals', 'zoom', 'meetings', 'digest', 'ai_followups',
        ]);
        expect(lines[2]).toContain('proposals    ON   complete');
    });
});

describe('planSet', () => {
    const base = { enable: false, disable: false, note: null, isDefaultOrg: false, displayPhone: null };

    it('a new row needs a config file', () => {
        expect(planSet({ ...base, feature: 'email', row: null, config: undefined, enable: true }).refusal).toBe(
            'the org has no email row yet: give its config with --config=<file>'
        );
    });

    it('prints old → new with masked values and the check, and the row to write', () => {
        const plan = planSet({
            ...base,
            feature: 'email',
            row: row('email', { config: { from: 'Lama <lama@contoh.test>' } }),
            config: { from: 'Baru <baru@contoh.test>', reply_to: 'sales@contoh.test' },
            enable: true,
            note: 'IJK email',
        });
        expect(plan.refusal).toBeNull();
        expect(plan.changed).toBe(true);
        expect(plan.lines).toEqual([
            'Feature email: update the row',
            '  enabled: off → ON',
            '  config (replaced whole):',
            '    from: "Lama <l•••@c•••.test>" → "Baru <b•••@c•••.test>"',
            '    reply_to: (none) → "s•••@c•••.test"',
            '  note: "" → "IJK email"',
            'Check: valid; complete',
        ]);
        expect(plan.next).toEqual({
            enabled: true,
            config: { from: 'Baru <baru@contoh.test>', reply_to: 'sales@contoh.test' },
            note: 'IJK email',
        });
    });

    it('--enable alone keeps the config; an equal config is unchanged whatever its key order', () => {
        const digest = { to: ['628110000002'], hour: 8 };
        const r = row('digest', { config: digest });
        const on = planSet({ ...base, feature: 'digest', row: r, config: undefined, enable: true });
        expect(on.next?.config).toEqual(digest);
        expect(on.lines).toContain('    to: ["••••••••0002"] (unchanged)');
        const same = planSet({ ...base, feature: 'digest', row: r, config: { hour: 8, to: ['628110000002'] } });
        expect(same.changed).toBe(false);
        expect(same.refusal).toBeNull();
    });

    it('refuses an invalid config, naming the field and never the value', () => {
        const plan = planSet({ ...base, feature: 'meetings', row: null, config: { duration_min: 5, sales_emails: ['bukan-alamat'] } });
        expect(plan.refusal).toMatch(/^REFUSED: the config is not valid:\n {2}- duration_min: /);
        expect(plan.refusal).toContain('sales_emails.0:');
        expect(plan.refusal).not.toContain('bukan-alamat');
        expect(plan.next).toBeNull();
        expect(plan.lines).toContain('    sales_emails: (value not shown: config invalid)');
        expect(plan.lines.join('\n')).not.toContain('bukan-alamat');
    });

    it('never prints a value of an invalid config: a pasted secret, an unmasked number', () => {
        const zoom = planSet({
            ...base,
            feature: 'zoom',
            row: null,
            config: { account_id: 'akun-palsu', client_id: 'klien-palsu', client_secret: 'PalsuPalsuPalsuPalsu', host_user: 'host@contoh.test' },
        });
        expect(zoom.refusal).toContain('Unrecognized key');
        expect(zoom.lines).toContain('    client_secret: (value not shown: config invalid)');
        expect(zoom.lines.join('\n')).not.toMatch(/PalsuPalsu|akun-palsu|klien-palsu/);
        const digest = planSet({ ...base, feature: 'digest', row: null, config: { to: [6281100000009, '+62 811-0000-0009'] } });
        expect(digest.refusal).not.toBeNull();
        expect(digest.lines).toContain('    to: (value not shown: config invalid)');
        expect(digest.lines.join('\n')).not.toMatch(/811|0009/);
    });

    it('never prints the old values of a saved config that is invalid (edited in SQL)', () => {
        const plan = planSet({
            ...base,
            feature: 'email',
            row: row('email', { config: { from: 'Tim <tim@contoh.test>', client_secret: 'PalsuPalsuPalsuPalsu' } }),
            config: { from: 'Tim <tim@contoh.test>' },
        });
        expect(plan.refusal).toBeNull();
        expect(plan.lines).toContain('    from: "Tim <t•••@c•••.test>" (unchanged)');
        expect(plan.lines).toContain('    client_secret: (not shown: the saved config is invalid) → (none)');
        expect(plan.lines.join('\n')).not.toContain('Palsu');
        // Keeping the invalid saved config (--enable only) is refused, keys only.
        const keep = planSet({ ...base, feature: 'email', row: row('email', { config: { client_secret: 'PalsuPalsuPalsuPalsu' } }), config: undefined, enable: true });
        expect(keep.refusal).toMatch(/^REFUSED: the config is not valid/);
        expect(keep.lines.join('\n')).not.toContain('Palsu');
    });

    it('refuses the org\'s own business number as a recipient', () => {
        const plan = planSet({
            ...base,
            feature: 'digest',
            row: null,
            config: { to: ['6281100000001'] },
            displayPhone: '+62 811-0000-0001',
        });
        expect(plan.refusal).toContain("to: must not be the org's own WhatsApp business number");
        expect(planSet({ ...base, feature: 'digest', row: null, config: { to: ['628110000002'] }, displayPhone: '+62 811-0000-0001' }).refusal)
            .toBeNull();
    });

    it('says what an incomplete config means', () => {
        const plan = planSet({ ...base, feature: 'zoom', row: null, config: { account_id: 'akun' } });
        expect(plan.lines.at(-1)).toBe(
            'Check: valid; incomplete, missing client_id, host_user, secret (the app skips what needs them)'
        );
    });

    it('keeps proposals off for a tenant until PR-5', () => {
        expect(PROPOSALS_TENANT_READY).toBe(false);
        const tenant = planSet({ ...base, feature: 'proposals', row: null, config: { ref_prefix: 'IJK' }, enable: true });
        expect(tenant.refusal).toMatch(/^REFUSED: proposals cannot be ON for an org other than the default one yet/);
        expect(tenant.next).toBeNull();
        // An already-ON row stays refused unless it is switched off.
        const onRow = row('proposals', { enabled: true });
        expect(planSet({ ...base, feature: 'proposals', row: onRow, config: undefined, note: 'x' }).refusal).not.toBeNull();
        expect(planSet({ ...base, feature: 'proposals', row: onRow, config: undefined, disable: true }).refusal).toBeNull();
        // Its config can be saved switched off, and the default org is not concerned.
        expect(planSet({ ...base, feature: 'proposals', row: null, config: { ref_prefix: 'IJK' } }).refusal).toBeNull();
        expect(planSet({ ...base, feature: 'proposals', row: null, config: {}, enable: true, isDefaultOrg: true }).refusal).toBeNull();
        // PR-5 flips the constant.
        expect(enableRefusal({ feature: 'proposals', enabled: true, isDefaultOrg: false }, true)).toBeNull();
        expect(enableRefusal({ feature: 'email', enabled: true, isDefaultOrg: false })).toBeNull();
    });
});

describe('email-test', () => {
    it('refuses an org without its own valid sender', () => {
        expect(emailSender(null).refusal).toMatch(/^REFUSED: the org has no email config/);
        expect(emailSender(row('email', { config: {} })).refusal).toMatch(/^REFUSED: the org's email config has no from/);
        expect(emailSender(row('email', { config: { from: 'tanpa-nama@contoh.test' } })).refusal).toMatch(
            /^REFUSED: the org's email config is not valid \(from: /
        );
        expect(emailSender(row('email', { config: { from: 'Tim <tim@contoh.test>', reply_to: 'sales@contoh.test' } }))).toEqual({
            refusal: null, from: 'Tim <tim@contoh.test>', replyTo: 'sales@contoh.test',
        });
    });

    it('sends one email from the sender with its reply-to', () => {
        const now = new Date('2026-12-04T10:12:00Z');
        const msg = emailTestMessage({ from: 'Tim <tim@contoh.test>', replyTo: 'sales@contoh.test', to: 'uji@contoh.test', orgName: 'Contoh', now });
        expect(msg).toMatchObject({ from: 'Tim <tim@contoh.test>', to: ['uji@contoh.test'], replyTo: 'sales@contoh.test' });
        expect(msg.subject).toBe('Uji pengirim Sarathi: Contoh');
        expect(msg.text).toContain('2026-12-04 10:12 UTC');
        expect(emailTestMessage({ from: 'Tim <tim@contoh.test>', replyTo: null, to: 'uji@contoh.test', orgName: 'Contoh', now }))
            .not.toHaveProperty('replyTo');
    });
});

describe('zoom-test', () => {
    const cfg = { account_id: 'akun-palsu', client_id: 'klien-palsu', host_user: 'host@contoh.test' };

    it('refuses until the config, the secret and the switch are there', () => {
        expect(zoomSetup(null).refusal).toMatch(/^REFUSED: the org has no zoom config/);
        expect(zoomSetup(row('zoom', { config: { host_user: 'me' } })).refusal).toMatch(/^REFUSED: the org's zoom config is not valid/);
        expect(zoomSetup(row('zoom', { config: { account_id: 'akun-palsu' } })).refusal).toBe(
            "REFUSED: the org's zoom config is missing client_id, host_user: set it first (--phase=set --feature=zoom --config=<file>)"
        );
        expect(zoomSetup(row('zoom', { config: cfg })).refusal).toMatch(/--phase=zoom-secret first/);
        expect(zoomSetup(row('zoom', { config: cfg, secret_id: 'x' })).refusal).toMatch(/only while it is ON/);
        expect(zoomSetup(row('zoom', { config: cfg, secret_id: 'x', enabled: true }))).toEqual({
            refusal: null, accountId: 'akun-palsu', clientId: 'klien-palsu', hostUser: 'host@contoh.test',
        });
    });

    it('mints the token like lib/zoom/client.ts', () => {
        const req = zoomTokenRequest({ accountId: 'akun palsu', clientId: 'klien', clientSecret: 'rahasia' });
        expect(req.url).toBe('https://zoom.us/oauth/token?grant_type=account_credentials&account_id=akun%20palsu');
        expect(req.init.method).toBe('POST');
        expect(req.init.headers.Authorization).toBe(`Basic ${Buffer.from('klien:rahasia').toString('base64')}`);
        expect(req.init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
        const client = fs.readFileSync(path.resolve(__dirname, '../../../lib/zoom/client.ts'), 'utf8');
        expect(client).toContain('https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(cfg.accountId)}');
        expect(client).toContain("Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64')");
    });

    it('creates the meeting 5 minutes ahead, in Zoom\'s GMT format', () => {
        const body = zoomTestMeeting(new Date('2026-12-04T10:12:34.567Z'));
        expect(body.start_time).toBe('2026-12-04T10:17:34Z');
        expect(body).toMatchObject({ type: 2, duration: 15, timezone: 'Asia/Jakarta' });
    });

    it('reports errors without addresses, tokens or query strings', () => {
        expect(zoomError(401, { reason: 'Invalid client_id or client_secret', error: 'invalid_client' })).toBe(
            'HTTP 401 invalid_client Invalid client_id or client_secret'
        );
        expect(zoomError(404, { code: 1001, message: 'User does not exist: host@contoh.test.' })).toBe(
            'HTTP 404 code=1001 User does not exist: h•••@c•••.test.'
        );
        expect(zoomError(0, { message: 'network: fetch failed https://zoom.us/oauth/token?account_id=akun' })).toBe(
            'HTTP 0 network: fetch failed https://zoom.us/oauth/token?<redacted>'
        );
        expect(zoomError(502, null)).toBe('HTTP 502');
    });
});

describe('offboard', () => {
    it('never offboards the default org', () => {
        expect(offboardRefusal(DEFAULT_ORG, DEFAULT_ORG)).toMatch(/^REFUSED: this is the default org/);
        expect(offboardRefusal(ORG, DEFAULT_ORG)).toBeNull();
    });
});

describe('the script', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../org-features.mjs'), 'utf8');

    it('never reads a secret from argv or the environment', () => {
        // The Zoom secret comes only from promptHidden (typed) or org_feature_secret (Vault).
        expect([...src.matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => m[1]).sort()).toEqual([
            'NEXT_PUBLIC_SUPABASE_URL', 'RESEND_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
        ]);
    });

    it('prints through scrub, and never the token or the meeting links', () => {
        const calls = src.match(/console\.(log|error)\(/g) ?? [];
        const safe = src.match(/console\.(log|error)\((scrub\(|`  not accepted: the value \$\{problem\}`\))/g) ?? [];
        expect(calls.length).toBeGreaterThan(0);
        expect(safe.length).toBe(calls.length);
        expect(src).not.toMatch(/join_url|start_url|password/);
        expect(src).toContain('headers: { ...auth, \'Content-Type\': \'application/json\' }');
    });
});
