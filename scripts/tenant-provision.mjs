// Provision a tenant: its org, its owner's auth user and the owner membership,
// then Supabase Auth sends the owner the invite email (task 3.1 minimal,
// docs/RUNBOOK_WA_TENANT_ONBOARDING.md). Until the platform-admin UI, the
// Sarathi team runs this script.
//
//   node --env-file=.env.local scripts/tenant-provision.mjs --expect-ref=<project ref> \
//     --slug=<slug> --name="<business name>" --owner-email=<email> [--confirm]
//
// A dry-run without --confirm. The dry-run reads everything, so re-running it
// is the status check (it says "accepted" once the owner opened the invite).
// The slug is the idempotency key: every step is skipped when it is already
// done, so a re-run resumes after any failure, and a --confirm re-run while
// the invite is not accepted sends a new one.
//
// The membership is inserted here with the service role. The 0060 trigger
// never sees an org on users made through the Admin API (it writes the auth
// metadata after its INSERT), and this script sets no auth metadata at all:
// organization_members stays the only source of truth.
//
// Safety rails:
//   * refuses when the project ref of NEXT_PUBLIC_SUPABASE_URL is not
//     --expect-ref, or when the key is not a service-role key;
//   * refuses the default (or seed) org, a slug that names another business,
//     an account that already belongs to an org (D9), an active account with
//     no org, and an org that has other members (task 3.2);
//   * no link, token or password ever passes through the script: the user is
//     created without one, and Supabase Auth mails the invite itself;
//   * every output line goes through scrub(): the owner's address is masked
//     and URL query strings are stripped.
//
// Exit codes: 0 = dry-run, done, or nothing to do; 1 = refused or stopped;
// 2 = usage or a safety rail (nothing was done).

import { createClient } from '@supabase/supabase-js';
import { SEED_ORG_ID, keyRole, projectRefFromUrl } from './lib/legacy-kb.mjs';
import {
    NOTHING_TO_DO,
    USAGE,
    fmtTime,
    invariantProblem,
    inviteErrorHint,
    maskEmail,
    orgLine,
    ownerLine,
    parseArgs,
    planOnboarding,
    scrub,
} from './lib/tenant-provision.mjs';

class Stop extends Error {
    /** @param {number} code @param {string} message */
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}
/** @param {number} code @param {string} message @returns {never} */
function stop(code, message) {
    throw new Stop(code, message);
}

/** @param {unknown} line */
function print(line) {
    console.log(scrub(line));
}
/** @param {unknown} line */
function printErr(line) {
    console.error(scrub(line));
}

/** @param {any} error */
const errText = (error) => scrub(error?.message ?? error ?? 'unknown error');

/** platform_settings.default_org_id, else the seed org. @param {any} db */
async function loadDefaultOrgId(db) {
    const { data, error } = await db.from('platform_settings').select('value').eq('key', 'default_org_id').maybeSingle();
    if (error) stop(1, `STOPPED: could not read platform_settings: ${errText(error)}`);
    return typeof data?.value === 'string' && data.value !== '' ? data.value : SEED_ORG_ID;
}

/** @param {any} db @param {string} slug */
async function loadOrg(db, slug) {
    const { data, error } = await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle();
    if (error) stop(1, `STOPPED: could not read the org: ${errText(error)}`);
    return data;
}

/**
 * The auth user with this address, or null. Pages through the users (pilot
 * scale) until a short page, and keeps only what the plan needs; the list is
 * never printed.
 * @param {any} db @param {string} email
 * @returns {Promise<import('./lib/tenant-provision.mjs').AuthUserRow|null>}
 */
async function findUser(db, email) {
    const perPage = 1000;
    for (let page = 1; ; page++) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage });
        if (error) stop(1, `STOPPED: could not list the auth users: ${errText(error)}`);
        /** @type {any[]} */
        const users = data?.users ?? [];
        const hit = users.find((u) => String(u.email ?? '').toLowerCase() === email);
        if (hit) {
            return {
                id: hit.id,
                email_confirmed_at: hit.email_confirmed_at ?? null,
                invited_at: hit.invited_at ?? null,
                last_sign_in_at: hit.last_sign_in_at ?? null,
            };
        }
        if (users.length < perPage) return null;
    }
}

/** @param {any} db @param {string} userId */
async function loadUserMemberships(db, userId) {
    const { data, error } = await db.from('organization_members').select('org_id, role').eq('user_id', userId);
    if (error) stop(1, `STOPPED: could not read the user's memberships: ${errText(error)}`);
    return /** @type {{ org_id: string, role: string }[]} */ (data ?? []);
}

/** @param {any} db @param {string} orgId */
async function loadOrgMemberIds(db, orgId) {
    const { data, error } = await db.from('organization_members').select('user_id').eq('org_id', orgId);
    if (error) stop(1, `STOPPED: could not read the org's members: ${errText(error)}`);
    return /** @type {{ user_id: string }[]} */ (data ?? []).map((r) => r.user_id);
}

async function main() {
    const { opts, errors } = parseArgs(process.argv.slice(2));
    if (errors.length) stop(2, `${errors.join('; ')}\n${USAGE}`);

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const ref = projectRefFromUrl(url);
    if (!ref || ref !== opts.expectRef) {
        stop(2, `the project ref of NEXT_PUBLIC_SUPABASE_URL (${ref ?? 'not recognised'}) is not --expect-ref`);
    }
    const role = keyRole(key);
    if (role !== 'service_role' && role !== 'secret') stop(2, `SUPABASE_SERVICE_ROLE_KEY is not a service-role key (${role})`);
    print(opts.confirm ? `Project ${ref}: WRITE run.` : `Project ${ref}: dry-run.`);

    const db = createClient(/** @type {string} */ (url), /** @type {string} */ (key), {
        auth: { persistSession: false, autoRefreshToken: false },
    });
    const { slug, name, ownerEmail: email } = opts;
    const defaultOrgId = await loadDefaultOrgId(db);
    let org = await loadOrg(db, slug);
    let user = await findUser(db, email);
    const userOrgIds = user ? (await loadUserMemberships(db, user.id)).map((m) => m.org_id) : [];
    const orgMemberIds = org ? await loadOrgMemberIds(db, org.id) : [];
    const state = { slug, name, email, defaultOrgId, org, user, userOrgIds, orgMemberIds };
    const plan = planOnboarding(state);
    const has = (/** @type {string} */ k) => plan.steps.some((s) => s.key === k);

    if (!opts.confirm || plan.refusal || !plan.steps.length) {
        print(orgLine(state));
        print(ownerLine(state));
        if (plan.refusal) stop(1, plan.refusal);
        if (!plan.steps.length) {
            print(NOTHING_TO_DO);
            return;
        }
        print('Plan:');
        plan.steps.forEach((s, i) => print(`  ${i + 1}. ${s.text}`));
        print('Dry-run: re-run with --confirm to apply.');
        return;
    }

    // 1. The org.
    if (has('create-org')) {
        const { data, error } = await db.from('organizations').insert({ name, slug }).select('id').single();
        if (error?.code === '23505') stop(1, 'STOPPED: the slug was taken meanwhile; re-run.');
        if (error) stop(1, `STOPPED: the org was not created: ${errText(error)}`);
        org = { id: data.id, name };
        print(`Org:   created ${data.id} "${name}" slug=${slug}`);
    } else {
        print(orgLine(state));
    }
    const orgId = /** @type {{ id: string }} */ (org).id;

    // 2. The auth user: unconfirmed, no password (GoTrue sets a random one), no email sent.
    if (has('create-user')) {
        const { data, error } = await db.auth.admin.createUser({ email, email_confirm: false });
        if (error?.code === 'email_exists') stop(1, 'STOPPED: an account with this email appeared meanwhile; re-run.');
        if (error) stop(1, `STOPPED: the org is set up, but the auth user was not created: ${errText(error)}. Re-run with --confirm.`);
        user = { id: data.user.id, email_confirmed_at: null, invited_at: null, last_sign_in_at: null };
        print(`Owner: created user ${user.id} ${maskEmail(email)}`);
    } else {
        print(ownerLine(state));
    }
    const userId = /** @type {{ id: string }} */ (user).id;

    // 3. The owner membership.
    if (has('add-membership')) {
        const { error } = await db
            .from('organization_members')
            .upsert({ org_id: orgId, user_id: userId, role: 'owner' }, { onConflict: 'org_id,user_id', ignoreDuplicates: true });
        if (error) stop(1, `STOPPED: the membership was not added: ${errText(error)}. Re-run with --confirm.`);
        print('Membership: added (owner)');
    }

    // 4. Both sides, read back.
    if (has('check')) {
        const problem = invariantProblem({
            orgId,
            userId,
            userMemberships: await loadUserMemberships(db, userId),
            orgMemberIds: await loadOrgMemberIds(db, orgId),
        });
        if (problem) stop(1, problem);
        print('Check: OK  1 membership for the user, 1 member in the org');
    }

    // 5. The invite, only while the user is unconfirmed. Supabase Auth sends it
    // over the project's SMTP; it re-sends to an existing unconfirmed user.
    if (has('send-invite')) {
        const { error } = await db.auth.admin.inviteUserByEmail(email);
        if (error) {
            stop(1, `STOPPED: org and owner are set up, but the invite was NOT sent: ${inviteErrorHint(error)}. Fix it and re-run with --confirm.`);
        }
        print(
            `Invite: sent to ${maskEmail(email)} at ${fmtTime(new Date())}. ` +
                "The link works once and expires after the project's Email OTP expiration.",
        );
    }
    print(`Org id: ${orgId}`);
    print('Next: when the owner has set a password, re-run this command without --confirm (it must say "accepted"), then:');
    print(`  node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=${ref} --phase=app --org=${orgId} --meta-app-id=<digits>`);
}

main().then(
    () => process.exit(0),
    (error) => {
        if (error instanceof Stop) {
            printErr(error.message);
            process.exit(error.code);
        }
        printErr(`Unexpected error: ${errText(error)}`);
        process.exit(1);
    },
);
