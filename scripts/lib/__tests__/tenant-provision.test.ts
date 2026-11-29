import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SEED_ORG_ID } from '../legacy-kb.mjs';
import {
    EMAIL_PROBLEM,
    NAME_PROBLEM,
    NOTHING_TO_DO,
    SLUG_PROBLEM,
    fmtTime,
    invariantProblem,
    inviteErrorHint,
    maskEmail,
    maskEmails,
    orgLine,
    ownerLine,
    parseArgs,
    planOnboarding,
    scrub,
} from '../tenant-provision.mjs';

// Helpers of the tenant provisioning script (task 3.1). Fake, low-entropy
// values only, so the repo's secret scanner stays quiet.

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const OTHER_ORG = 'bbbbbbbb-0000-4000-8000-00000000000b';
const DEFAULT_ORG = 'dddddddd-0000-4000-8000-00000000000d';
const USER = 'cccccccc-0000-4000-8000-00000000000c';
const OTHER_USER = 'eeeeeeee-0000-4000-8000-00000000000e';
const EMAIL = 'owner@tes.local';

const ARGS = ['--expect-ref=local-54321', '--slug=toko-maju', '--name=Toko Maju', `--owner-email=${EMAIL}`];

describe('parseArgs', () => {
    it('reads the four arguments and the --confirm flag', () => {
        const { opts, errors } = parseArgs([...ARGS, '--confirm']);
        expect(errors).toEqual([]);
        expect(opts).toEqual({ expectRef: 'local-54321', slug: 'toko-maju', name: 'Toko Maju', ownerEmail: EMAIL, confirm: true });
        expect(parseArgs(ARGS).opts.confirm).toBe(false);
    });

    it('trims the name and normalizes the address', () => {
        const { opts, errors } = parseArgs([
            '--expect-ref=x', '--slug=toko-maju', '--name=  Toko Maju  ', '--owner-email=  Owner@Tes.LOCAL ',
        ]);
        expect(errors).toEqual([]);
        expect(opts.name).toBe('Toko Maju');
        expect(opts.ownerEmail).toBe(EMAIL);
    });

    it('requires every argument', () => {
        expect(parseArgs([]).errors).toEqual(['--expect-ref is required', SLUG_PROBLEM, NAME_PROBLEM, EMAIL_PROBLEM]);
    });

    it('rejects bad slugs, names and addresses', () => {
        const base = (arg: string) => ARGS.filter((a) => !a.startsWith(arg.split('=')[0] + '=')).concat(arg);
        for (const slug of ['ab', 'Toko', 'toko--maju', '-toko', 'toko-', 'toko_maju', 'a'.repeat(41)]) {
            expect(parseArgs(base(`--slug=${slug}`)).errors).toEqual([SLUG_PROBLEM]);
        }
        expect(parseArgs(base('--slug=abc')).errors).toEqual([]);
        expect(parseArgs(base(`--slug=${'a'.repeat(40)}`)).errors).toEqual([]);
        for (const name of ['A', ' ', 'Toko\nMaju', 'Toko\u0007', 'x'.repeat(81)]) {
            expect(parseArgs(base(`--name=${name}`)).errors).toEqual([NAME_PROBLEM]);
        }
        expect(parseArgs(base(`--name=${'x'.repeat(80)}`)).errors).toEqual([]);
        for (const email of ['owner', 'owner@tes', 'owner@tes.l', 'ow ner@tes.local', '@tes.local', `${'a'.repeat(250)}@tes.local`]) {
            expect(parseArgs(base(`--owner-email=${email}`)).errors).toEqual([EMAIL_PROBLEM]);
        }
    });

    it('never echoes an unknown argument or an invalid value', () => {
        const { errors } = parseArgs([
            '--expect-ref=x', '--slug=toko-maju', '--name=Toko Maju', '--owner-email=budi.palsu@tes',
            '--email=budi.palsu@tes.local', 'budi.palsu@tes.local', '--token=RAHASIA-RAHASIA',
        ]);
        const text = errors.join(' ');
        expect(text).not.toContain('budi');
        expect(text).not.toContain('RAHASIA');
        // De-duplicated.
        expect(errors).toEqual(['unknown argument (not echoed; see usage)', EMAIL_PROBLEM]);
    });

    it('accepts --confirm only as a bare flag', () => {
        const { opts, errors } = parseArgs([...ARGS, '--confirm=yes']);
        expect(opts.confirm).toBe(false);
        expect(errors).toEqual(['unknown argument (not echoed; see usage)']);
    });
});

describe('masking', () => {
    it('keeps the first character of the local part and of the domain name, and the suffix', () => {
        expect(maskEmail('budi@tokoku.co.id')).toBe('b•••@t•••.co.id');
        expect(maskEmail(EMAIL)).toBe('o•••@t•••.local');
        expect(maskEmail('a@b.io')).toBe('a•••@b•••.io');
        expect(maskEmail('budi@mail.tokoku.co.id')).toBe('b•••@m•••.co.id');
        expect(maskEmail('budi@sub.contoh.com')).toBe('b•••@s•••.com');
        expect(maskEmail('budi@localhost')).toBe('b•••@l•••');
    });

    it('masks odd input completely', () => {
        for (const odd of ['', 'tanpa-at', '@tes.local', 'owner@', null, undefined]) {
            expect(maskEmail(odd)).toBe('•••');
        }
    });

    it('masks every address inside an error sentence', () => {
        const gotrue = maskEmails('A user with this email address owner@tes.local has already been registered.');
        expect(gotrue).toBe('A user with this email address o•••@t•••.local has already been registered.');
        const pgrst = maskEmails('Key (email)=(owner@tes.local) already exists; also "staf@tokoku.co.id", ok');
        expect(pgrst).toBe('Key (email)=(o•••@t•••.local) already exists; also "s•••@t•••.co.id", ok');
        expect(maskEmails('mailto:owner@tes.local')).not.toContain('owner');
    });

    it('is idempotent, so a masked line survives scrub unchanged', () => {
        const line = `Owner: ${maskEmail('budi@tokoku.co.id')}: no account yet`;
        expect(scrub(line)).toBe(line);
    });

    it('scrub also strips URL query strings', () => {
        const text = scrub('fetch failed http://127.0.0.1:54321/auth/v1/admin/users?page=1&email=owner@tes.local for owner@tes.local');
        expect(text).toBe('fetch failed http://127.0.0.1:54321/auth/v1/admin/users?<redacted> for o•••@t•••.local');
    });

    it('keeps uuids readable', () => {
        expect(scrub(`org ${ORG} user ${USER}`)).toBe(`org ${ORG} user ${USER}`);
    });
});

describe('planOnboarding', () => {
    const state = (over: Partial<Parameters<typeof planOnboarding>[0]> = {}) => ({
        slug: 'toko-maju',
        name: 'Toko Maju',
        email: EMAIL,
        defaultOrgId: DEFAULT_ORG,
        org: null,
        user: null,
        userOrgIds: [],
        orgMemberIds: [],
        ...over,
    });
    const org = { id: ORG, name: 'Toko Maju' };
    const invited = { id: USER, email_confirmed_at: null, invited_at: '2026-12-04T10:12:00Z', last_sign_in_at: null };
    const confirmed = { ...invited, email_confirmed_at: '2026-12-05T08:00:00Z', last_sign_in_at: '2026-12-05T08:01:00Z' };
    const keys = (s: ReturnType<typeof state>) => planOnboarding(s).steps.map((x) => x.key);

    it('a new tenant: every step', () => {
        const plan = planOnboarding(state());
        expect(plan.refusal).toBeNull();
        expect(plan.steps.map((s) => s.text)).toEqual([
            'create org "Toko Maju" (slug toko-maju)',
            'create auth user (unconfirmed, no password, no email sent)',
            'add membership: owner of this org',
            'check: the user has exactly 1 membership, the org exactly 1 member',
            'Supabase Auth sends the "Undangan ke Sarathi" email',
        ]);
    });

    it('resumes after the org, then after the user', () => {
        expect(keys(state({ org }))).toEqual(['create-user', 'add-membership', 'check', 'send-invite']);
        const user = { ...invited, invited_at: null };
        expect(keys(state({ org, user }))).toEqual(['add-membership', 'check', 'send-invite']);
    });

    it('adopts an unconfirmed user without a membership', () => {
        expect(keys(state({ user: invited }))).toEqual(['create-org', 'add-membership', 'check', 'send-invite']);
        expect(keys(state({ org, user: invited }))).toEqual(['add-membership', 'check', 'send-invite']);
    });

    it('an unconfirmed member: only a new invite', () => {
        const plan = planOnboarding(state({ org, user: invited, userOrgIds: [ORG], orgMemberIds: [USER] }));
        expect(plan).toEqual({
            refusal: null,
            steps: [{ key: 'send-invite', text: 're-send the invite (the previous link stops working)' }],
        });
    });

    it('a confirmed member: nothing to do', () => {
        expect(planOnboarding(state({ org, user: confirmed, userOrgIds: [ORG], orgMemberIds: [USER] }))).toEqual({
            refusal: null,
            steps: [],
        });
    });

    it('refuses the default org and the seed org', () => {
        for (const id of [DEFAULT_ORG, SEED_ORG_ID]) {
            const plan = planOnboarding(state({ org: { id, name: 'Toko Maju' } }));
            expect(plan.refusal).toBe('REFUSED: slug toko-maju is the default org; tenant provisioning never adds an owner to it.');
            expect(plan.steps).toEqual([]);
        }
    });

    it('refuses a slug of another business', () => {
        expect(planOnboarding(state({ org: { id: ORG, name: 'Toko Lain' } })).refusal).toBe(
            `REFUSED: slug toko-maju already belongs to org ${ORG} "Toko Lain"; use another slug, or the same --name to resume.`,
        );
    });

    it('refuses an account in another org (D9)', () => {
        const expected = `REFUSED: this email's account (user ${USER}) already belongs to org ${OTHER_ORG}. One user = one org (D9).`;
        expect(planOnboarding(state({ user: confirmed, userOrgIds: [OTHER_ORG] })).refusal).toBe(expected);
        expect(planOnboarding(state({ org, user: invited, userOrgIds: [OTHER_ORG] })).refusal).toBe(expected);
        expect(planOnboarding(state({ org, user: invited, userOrgIds: [ORG, OTHER_ORG], orgMemberIds: [USER] })).refusal).toBe(expected);
    });

    it('refuses an active account with no org', () => {
        const expected =
            `REFUSED: this email has an active account with no org (user ${USER}). ` +
            'Check it in Supabase → Authentication → Users before provisioning.';
        expect(planOnboarding(state({ user: confirmed })).refusal).toBe(expected);
        expect(planOnboarding(state({ org, user: confirmed })).refusal).toBe(expected);
    });

    it('refuses an org with other members', () => {
        expect(planOnboarding(state({ org, orgMemberIds: [OTHER_USER] })).refusal).toBe(
            `REFUSED: org ${ORG} already has 1 member(s) other than this owner. Adding people is task 3.2.`,
        );
        expect(
            planOnboarding(state({ org, user: invited, userOrgIds: [ORG], orgMemberIds: [USER, OTHER_USER, ORG] })).refusal,
        ).toBe(`REFUSED: org ${ORG} already has 2 member(s) other than this owner. Adding people is task 3.2.`);
    });
});

describe('status lines', () => {
    const base = { slug: 'toko-maju', name: 'Toko Maju', email: 'budi@tokoku.co.id', defaultOrgId: DEFAULT_ORG };
    const org = { id: ORG, name: 'Toko Maju' };

    it('a new tenant', () => {
        const s = { ...base, org: null, user: null, userOrgIds: [], orgMemberIds: [] };
        expect(orgLine(s)).toBe('Org:   new "Toko Maju" slug=toko-maju');
        expect(ownerLine(s)).toBe('Owner: b•••@t•••.co.id: no account yet');
    });

    it('an invite not accepted yet', () => {
        const user = { id: USER, email_confirmed_at: null, invited_at: '2026-12-04T10:12:34Z', last_sign_in_at: null };
        const s = { ...base, org, user, userOrgIds: [ORG], orgMemberIds: [USER] };
        expect(orgLine(s)).toBe(`Org:   ${ORG} "Toko Maju" slug=toko-maju, 1 member (this owner)`);
        expect(ownerLine(s)).toBe(`Owner: b•••@t•••.co.id: user ${USER}, invited 2026-12-04 10:12 UTC, not accepted yet`);
        expect(ownerLine({ ...s, user: { ...user, invited_at: null } })).toBe(`Owner: b•••@t•••.co.id: user ${USER}, not invited yet`);
        expect(orgLine({ ...s, user: null, orgMemberIds: [] })).toBe(`Org:   ${ORG} "Toko Maju" slug=toko-maju, 0 members`);
    });

    it('an accepted invite', () => {
        const user = { id: USER, email_confirmed_at: '2026-12-05T08:00:00Z', invited_at: null, last_sign_in_at: '2026-12-05T08:01:00Z' };
        expect(ownerLine({ ...base, org, user, userOrgIds: [ORG], orgMemberIds: [USER] })).toBe(
            `Owner: b•••@t•••.co.id: user ${USER}, accepted, last sign-in 2026-12-05 08:01 UTC`,
        );
        expect(NOTHING_TO_DO).toBe('Nothing to do. A forgotten password goes through "Lupa password?" on /login.');
    });

    it('formats times in UTC', () => {
        expect(fmtTime('2026-12-04T17:12:59+07:00')).toBe('2026-12-04 10:12 UTC');
        expect(fmtTime(new Date('2026-12-04T10:12:00Z'))).toBe('2026-12-04 10:12 UTC');
        expect(fmtTime('bukan waktu')).toBe('-');
        expect(fmtTime(null)).toBe('-');
    });
});

describe('invariantProblem', () => {
    const ok = { orgId: ORG, userId: USER, userMemberships: [{ org_id: ORG, role: 'owner' }], orgMemberIds: [USER] };

    it('passes exactly one owner membership on both sides', () => {
        expect(invariantProblem(ok)).toBeNull();
    });

    it('stops on anything else', () => {
        expect(invariantProblem({ ...ok, userMemberships: [...ok.userMemberships, { org_id: OTHER_ORG, role: 'staff' }] })).toBe(
            'STOPPED: expected 1 membership for the user and 1 member in the org, found 2 and 1. No email was sent; check in the dashboard.',
        );
        expect(invariantProblem({ ...ok, orgMemberIds: [] })).toMatch(/found 1 and 0\./);
        expect(invariantProblem({ ...ok, userMemberships: [{ org_id: ORG, role: 'staff' }] })).toMatch(
            /found 1 and 1 \(but not this user as owner of this org\)\./,
        );
        expect(invariantProblem({ ...ok, orgMemberIds: [OTHER_USER] })).toMatch(/found 1 and 1 \(but not/);
    });
});

describe('inviteErrorHint', () => {
    it('maps the owner-step and rate-limit errors', () => {
        expect(inviteErrorHint({ code: 'email_address_not_authorized', status: 400 })).toBe('Supabase Auth has no custom SMTP (owner step)');
        expect(inviteErrorHint({ code: 'over_email_send_rate_limit', status: 429 })).toBe(
            'email rate limit; wait a minute (or up to an hour) and re-run',
        );
        expect(inviteErrorHint({ status: 429, message: 'x' })).toBe('email rate limit; wait a minute (or up to an hour) and re-run');
    });

    it('scrubs anything else', () => {
        expect(inviteErrorHint({ code: 'unexpected_failure', message: 'Error sending invite email to owner@tes.local' })).toBe(
            'Error sending invite email to o•••@t•••.local',
        );
        expect(inviteErrorHint(null)).toBe('unknown error');
    });
});

describe('the script', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../tenant-provision.mjs'), 'utf8');

    it('reads only the Supabase URL and key from the environment', () => {
        expect([...src.matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => m[1]).sort()).toEqual([
            'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
        ]);
    });

    it('never makes a link, sends a reset, redirects or sets auth metadata', () => {
        for (const word of ['generateLink', 'resetPasswordForEmail', 'redirectTo', 'app_metadata', 'action_link', 'hashed_token']) {
            expect(src).not.toContain(word);
        }
    });

    it('invites with the address only', () => {
        const calls = [...src.matchAll(/inviteUserByEmail\(([^)]*)\)/g)].map((m) => m[1]);
        expect(calls).toEqual(['email']);
    });

    it('prints only through print() and printErr(), which scrub', () => {
        expect([...src.matchAll(/console\./g)]).toHaveLength(2);
        expect(src).toMatch(/function print\(line\) \{\s*console\.log\(scrub\(line\)\);\s*\}/);
        expect(src).toMatch(/function printErr\(line\) \{\s*console\.error\(scrub\(line\)\);\s*\}/);
    });
});
