// Pure helpers of scripts/tenant-provision.mjs (task 3.1), unit-tested in
// scripts/lib/__tests__/tenant-provision.test.ts. No I/O here.

import { SEED_ORG_ID } from './legacy-kb.mjs';
import { redact } from './wa-provision.mjs';

export const USAGE =
    'Usage: node --env-file=.env.local scripts/tenant-provision.mjs --expect-ref=<project ref> ' +
    '--slug=<slug> --name="<business name>" --owner-email=<email> [--confirm]';

/** organizations.slug is UNIQUE: it is the idempotency key of a run. */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;
/** An address inside free text (an error message): everything up to a delimiter. */
const EMAIL_IN_TEXT_RE = /[^\s@"'`<>()[\]{},;]+@[^\s@"'`<>()[\]{},;]+/g;

export const SLUG_PROBLEM = '--slug must be 3-40 characters: a-z, 0-9 and single hyphens';
export const NAME_PROBLEM = '--name must be 2-80 characters without control characters';
export const EMAIL_PROBLEM = '--owner-email is not a valid email address';
export const NOTHING_TO_DO = 'Nothing to do. A forgotten password goes through "Lupa password?" on /login.';

/** @param {unknown} v */
export function slugProblem(v) {
    return typeof v === 'string' && v.length >= 3 && v.length <= 40 && SLUG_RE.test(v) ? null : SLUG_PROBLEM;
}

/** @param {unknown} v the trimmed name */
export function nameProblem(v) {
    if (typeof v !== 'string') return NAME_PROBLEM;
    const n = [...v].length;
    return n >= 2 && n <= 80 && !CONTROL_RE.test(v) ? null : NAME_PROBLEM;
}

/** @param {unknown} v */
export function normalizeEmail(v) {
    return String(v ?? '').trim().toLowerCase();
}

/** @param {unknown} v the normalized address */
export function emailProblem(v) {
    return typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v) ? null : EMAIL_PROBLEM;
}

/**
 * Only the `--name=value` form, plus the bare --confirm. Neither an unknown
 * argument nor an invalid value is ever echoed (an email is personal data).
 * @param {string[]} argv
 * @returns {{ opts: { expectRef: string, slug: string, name: string, ownerEmail: string, confirm: boolean },
 *   errors: string[] }}
 */
export function parseArgs(argv) {
    const opts = { expectRef: '', slug: '', name: '', ownerEmail: '', confirm: false };
    /** @type {Record<string, 'expectRef'|'slug'|'name'|'ownerEmail'>} */
    const names = { 'expect-ref': 'expectRef', slug: 'slug', name: 'name', 'owner-email': 'ownerEmail' };
    /** @type {string[]} */
    const errors = [];
    for (const arg of argv) {
        if (arg === '--confirm') {
            opts.confirm = true;
            continue;
        }
        const m = /^--([a-z-]+)=(.*)$/s.exec(arg);
        if (!m || !(m[1] in names)) {
            errors.push('unknown argument (not echoed; see usage)');
            continue;
        }
        opts[names[m[1]]] = m[2];
    }
    opts.name = opts.name.trim();
    opts.ownerEmail = normalizeEmail(opts.ownerEmail);
    if (!opts.expectRef) errors.push('--expect-ref is required');
    for (const problem of [slugProblem(opts.slug), nameProblem(opts.name), emailProblem(opts.ownerEmail)]) {
        if (problem) errors.push(problem);
    }
    return { opts, errors: [...new Set(errors)] };
}

/**
 * `budi@tokoku.co.id` -> `b•••@t•••.co.id`: the first character of the local
 * part and of the domain name, plus the domain suffix (the last label, or the
 * last two when the second to last is at most 3 characters, as in co.id).
 * @param {unknown} email
 */
export function maskEmail(email) {
    const s = String(email ?? '');
    const at = s.lastIndexOf('@');
    if (at < 1 || at === s.length - 1) return '•••';
    /** @param {string} x */
    const keep = (x) => `${[...x][0] ?? ''}•••`;
    const labels = s.slice(at + 1).split('.');
    const suffixLen = labels.length >= 3 && labels[labels.length - 2].length <= 3 ? 2 : labels.length >= 2 ? 1 : 0;
    const head = labels.slice(0, labels.length - suffixLen).join('.');
    const suffix = labels.slice(labels.length - suffixLen).map((l) => `.${l}`).join('');
    return `${keep(s.slice(0, at))}@${keep(head)}${suffix}`;
}

/** Masks every address in a text (maskEmail). @param {unknown} text */
export function maskEmails(text) {
    return String(text ?? '').replace(EMAIL_IN_TEXT_RE, (m) => {
        const trail = /\.+$/.exec(m)?.[0] ?? '';
        return maskEmail(m.slice(0, m.length - trail.length)) + trail;
    });
}

/** Every output line goes through this: no query string, no token, no raw address. @param {unknown} text */
export function scrub(text) {
    return maskEmails(redact(text));
}

/** `2026-12-04 10:12 UTC`, or '-'. @param {unknown} iso */
export function fmtTime(iso) {
    const t = iso instanceof Date ? iso.getTime() : typeof iso === 'string' ? Date.parse(iso) : NaN;
    return Number.isFinite(t) ? `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '-';
}

/**
 * @typedef {{ id: string, name: string }} OrgRow
 * @typedef {{ id: string, email_confirmed_at: string|null, invited_at: string|null, last_sign_in_at: string|null }} AuthUserRow
 * @typedef {{
 *   slug: string, name: string, email: string, defaultOrgId: string,
 *   org: OrgRow|null, user: AuthUserRow|null,
 *   userOrgIds: string[], orgMemberIds: string[],
 * }} OnboardingState
 * @typedef {'create-org'|'create-user'|'add-membership'|'check'|'send-invite'} StepKey
 */

/**
 * What a run does, from the state it read. A refusal writes nothing; every
 * step is skipped when it is already done, so a re-run resumes after any
 * failure. No steps = nothing to do.
 * @param {OnboardingState} s
 * @returns {{ refusal: string|null, steps: { key: StepKey, text: string }[] }}
 */
export function planOnboarding(s) {
    /** @param {string} refusal */
    const refuse = (refusal) => ({ refusal, steps: [] });
    const { org, user } = s;
    if (org && (org.id === s.defaultOrgId || org.id === SEED_ORG_ID)) {
        return refuse(`REFUSED: slug ${s.slug} is the default org; tenant provisioning never adds an owner to it.`);
    }
    if (org && org.name !== s.name) {
        return refuse(
            `REFUSED: slug ${s.slug} already belongs to org ${org.id} "${org.name}"; use another slug, or the same --name to resume.`,
        );
    }
    const otherOrg = user ? s.userOrgIds.find((id) => id !== org?.id) : undefined;
    if (user && otherOrg) {
        // D9: the oldest membership decides the org, so the new one would stay hidden.
        return refuse(`REFUSED: this email's account (user ${user.id}) already belongs to org ${otherOrg}. One user = one org (D9).`);
    }
    if (user && user.email_confirmed_at && s.userOrgIds.length === 0) {
        return refuse(
            `REFUSED: this email has an active account with no org (user ${user.id}). ` +
                'Check it in Supabase → Authentication → Users before provisioning.',
        );
    }
    const others = org ? s.orgMemberIds.filter((id) => id !== user?.id).length : 0;
    if (org && others > 0) {
        return refuse(`REFUSED: org ${org.id} already has ${others} member(s) other than this owner. Adding people is task 3.2.`);
    }

    /** @type {{ key: StepKey, text: string }[]} */
    const steps = [];
    if (!org) steps.push({ key: 'create-org', text: `create org "${s.name}" (slug ${s.slug})` });
    if (!user) steps.push({ key: 'create-user', text: 'create auth user (unconfirmed, no password, no email sent)' });
    if (!(org && user && s.userOrgIds.includes(org.id))) {
        steps.push({ key: 'add-membership', text: 'add membership: owner of this org' });
    }
    if (steps.length) {
        steps.push({ key: 'check', text: 'check: the user has exactly 1 membership, the org exactly 1 member' });
    }
    if (!user || !user.email_confirmed_at) {
        steps.push({
            key: 'send-invite',
            text: user?.invited_at
                ? 're-send the invite (the previous link stops working)'
                : 'Supabase Auth sends the "Undangan ke Sarathi" email',
        });
    }
    return { refusal: null, steps };
}

/** The `Org:` status line. @param {OnboardingState} s */
export function orgLine(s) {
    if (!s.org) return `Org:   new "${s.name}" slug=${s.slug}`;
    const n = s.orgMemberIds.length;
    const own = n === 1 && s.user && s.orgMemberIds[0] === s.user.id ? ' (this owner)' : '';
    return `Org:   ${s.org.id} "${s.org.name}" slug=${s.slug}, ${n} member${n === 1 ? '' : 's'}${own}`;
}

/** The `Owner:` status line (the address masked). @param {OnboardingState} s */
export function ownerLine(s) {
    const who = `Owner: ${maskEmail(s.email)}:`;
    const u = s.user;
    if (!u) return `${who} no account yet`;
    if (u.email_confirmed_at) {
        return `${who} user ${u.id}, accepted, last sign-in ${u.last_sign_in_at ? fmtTime(u.last_sign_in_at) : 'never'}`;
    }
    return u.invited_at
        ? `${who} user ${u.id}, invited ${fmtTime(u.invited_at)}, not accepted yet`
        : `${who} user ${u.id}, not invited yet`;
}

/**
 * The read-back after the writes, on both sides: the user has exactly one
 * membership, as owner of this org, and the org has exactly this member.
 * @param {{ orgId: string, userId: string, userMemberships: { org_id: string, role: string }[], orgMemberIds: string[] }} s
 * @returns {string|null} the STOPPED message, or null
 */
export function invariantProblem(s) {
    const a = s.userMemberships.length;
    const b = s.orgMemberIds.length;
    const m = s.userMemberships[0];
    if (a === 1 && b === 1 && m.org_id === s.orgId && m.role === 'owner' && s.orgMemberIds[0] === s.userId) return null;
    const detail = a === 1 && b === 1 ? ' (but not this user as owner of this org)' : '';
    return `STOPPED: expected 1 membership for the user and 1 member in the org, found ${a} and ${b}${detail}. ` +
        'No email was sent; check in the dashboard.';
}

/** Why the invite was not sent, as a safe hint. @param {any} error an AuthError */
export function inviteErrorHint(error) {
    if (error?.code === 'email_address_not_authorized') return 'Supabase Auth has no custom SMTP (owner step)';
    if (error?.code === 'over_email_send_rate_limit' || error?.status === 429) {
        return 'email rate limit; wait a minute (or up to an hour) and re-run';
    }
    return scrub(error?.message ?? error ?? 'unknown error');
}
