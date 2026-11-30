// Switch the optional features of an org on or off and fill their config
// (org_features, migration 0076; task 3.10, PR-4; owner decision D40). Until
// the platform-admin UI, the Sarathi team runs this script.
// Design: docs/ORG_FEATURES_DESIGN.md (section 3, appendix G).
//
//   node --env-file=.env.local scripts/org-features.mjs --expect-ref=<project ref> --phase=...
//
//   --phase=status [--org=<uuid>]       read-only: per org and feature, the
//                                        switch, valid/complete, Zoom secret
//                                        yes/no, last update (no config value)
//   --phase=set --org=<uuid> --feature=<key> [--config=<file>] [--enable|--disable]
//               [--note="<text>"] [--confirm]
//                                        replaces the config whole with the JSON
//                                        object in <file> (outside the repo),
//                                        validated like the app does; the dry-run
//                                        prints old -> new, masked. Without
//                                        --config the row keeps its config.
//   --phase=zoom-secret --org=<uuid> [--confirm]
//                                        SECRET: asks for the Zoom client secret
//                                        in a hidden prompt (org_feature_set_secret)
//   --phase=zoom-test --org=<uuid> [--confirm]
//                                        mints a token with the org's Zoom config
//                                        and Vault secret, creates a meeting 5
//                                        minutes ahead and deletes it; prints ok
//                                        and the meeting id only
//   --phase=email-test --org=<uuid> --to=<team address> [--confirm]
//                                        one email from the org's own sender, with
//                                        its reply-to (RESEND_API_KEY, the
//                                        platform account, D44)
//   --phase=offboard --org=<uuid> [--confirm]
//                                        deletes the org's rows and its Zoom
//                                        secret (org_features_offboard), next to
//                                        wa-provision --phase=offboard
//
// Every writing phase is a dry-run without --confirm.
//
// Safety rails:
//   * refuses when the project ref of NEXT_PUBLIC_SUPABASE_URL is not
//     --expect-ref, or when the key is not a service-role key;
//   * the Zoom secret is never an argument, a file or an environment
//     variable: zoom-secret refuses to run without an interactive terminal,
//     so it cannot run through a pipe, CI or an AI agent (the owner runs it);
//   * a config file inside a git working tree is refused (it holds emails
//     and numbers), and its content is never echoed;
//   * proposals stays off for every org but the default one until PR-5
//     (PROPOSALS_TENANT_READY in scripts/lib/org-features.mjs);
//   * nothing secret is printed; every output line goes through scrub()
//     (addresses masked, URL query strings and token-like runs redacted) and
//     config values also mask numbers.
//
// Exit codes: 0 = ok, dry-run or nothing to do; 1 = refused, a check failed
// or the run stopped; 2 = usage or a safety rail (nothing was done).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { SEED_ORG_ID, keyRole, projectRefFromUrl } from './lib/legacy-kb.mjs';
import {
    USAGE,
    WRITE_PHASES,
    configPathProblem,
    emailSender,
    emailTestMessage,
    offboardRefusal,
    orgStatusLines,
    parseArgs,
    parseConfigText,
    planSet,
    secretPhaseRefusal,
    zoomError,
    zoomSecretProblem,
    zoomSetup,
    zoomTestMeeting,
    zoomTokenRequest,
} from './lib/org-features.mjs';
import { fmtTime, scrub } from './lib/tenant-provision.mjs';

/** @typedef {import('./lib/org-features.mjs').FeatureRow} FeatureRow */
/** @typedef {import('./lib/org-features.mjs').FeatureKey} FeatureKey */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROW_COLUMNS = 'feature, enabled, config, secret_id, note, updated_at';
const ZOOM_API = 'https://api.zoom.us/v2';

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

/**
 * Read a line without echoing it (raw mode). Only reached in an interactive
 * terminal (secretPhaseRefusal). Copied from scripts/wa-provision.mjs.
 * @param {string} label
 * @returns {Promise<string>}
 */
function promptHidden(label) {
    return new Promise((resolve, reject) => {
        const stdin = process.stdin;
        process.stdout.write(label);
        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding('utf8');
        let value = '';
        const cleanup = () => {
            stdin.removeListener('data', onData);
            stdin.setRawMode(false);
            stdin.pause();
        };
        /** @param {string} chunk */
        function onData(chunk) {
            for (const ch of chunk) {
                if (ch === '\r' || ch === '\n') {
                    cleanup();
                    process.stdout.write(`\n  (received ${value.length} characters)\n`);
                    resolve(value);
                    return;
                }
                if (ch === '\u0003') {
                    cleanup();
                    process.stdout.write('\n');
                    reject(new Stop(1, 'cancelled'));
                    return;
                }
                if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
                else value += ch;
            }
        }
        stdin.on('data', onData);
    });
}

/** Ask for the Zoom secret until it has the right shape (3 tries). @param {string} label */
async function askZoomSecret(label) {
    for (let i = 0; i < 3; i++) {
        const value = await promptHidden(`${label}: `);
        const problem = zoomSecretProblem(value);
        if (!problem) return value;
        console.log(`  not accepted: the value ${problem}`);
    }
    return stop(1, `no valid ${label} after 3 tries`);
}

/**
 * The --config file's JSON object. Refused inside a git working tree; its
 * content is never echoed.
 * @param {string} file
 */
function readConfigFile(file) {
    const abs = path.resolve(file);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) stop(2, '--config: the file does not exist or is not a file');
    const real = fs.realpathSync.native(abs);
    const repo = fs.existsSync(REPO_ROOT) ? fs.realpathSync.native(REPO_ROOT) : REPO_ROOT;
    const problem = configPathProblem(real, repo, (p) => fs.existsSync(p));
    if (problem) stop(2, problem);
    const parsed = parseConfigText(fs.readFileSync(real, 'utf8'));
    if (parsed.problem || !parsed.config) return stop(2, parsed.problem ?? '--config: the file must hold one JSON object');
    return parsed.config;
}

/** platform_settings.default_org_id, else the seed org (as getDefaultOrgId). @param {any} db */
async function loadDefaultOrgId(db) {
    const { data, error } = await db.from('platform_settings').select('value').eq('key', 'default_org_id').maybeSingle();
    if (error) stop(1, `could not read platform_settings: ${errText(error)}`);
    return typeof data?.value === 'string' && data.value !== '' ? data.value : SEED_ORG_ID;
}

/** @param {any} db @param {string} orgId @returns {Promise<{ id: string, name: string }>} */
async function loadOrg(db, orgId) {
    const { data, error } = await db.from('organizations').select('id, name').eq('id', orgId).maybeSingle();
    if (error) stop(1, `could not read the org: ${errText(error)}`);
    if (!data) stop(1, `org ${orgId} does not exist`);
    return data;
}

/** @param {any} db @param {string} orgId @param {FeatureKey} feature @returns {Promise<FeatureRow|null>} */
async function loadRow(db, orgId, feature) {
    const { data, error } = await db.from('org_features').select(ROW_COLUMNS).eq('org_id', orgId).eq('feature', feature).maybeSingle();
    if (error) stop(1, `could not read org_features: ${errText(error)}`);
    return data;
}

/** The org's WhatsApp business number, or null. @param {any} db @param {string} orgId */
async function loadDisplayPhone(db, orgId) {
    const { data, error } = await db.from('whatsapp_integrations').select('display_phone').eq('org_id', orgId).maybeSingle();
    if (error) stop(1, `could not read whatsapp_integrations: ${errText(error)}`);
    return typeof data?.display_phone === 'string' ? data.display_phone : null;
}

/**
 * A Zoom call. Never throws; the body is parsed when there is one (204 has none).
 * @param {string} url @param {RequestInit} init
 */
async function zoomCall(url, init) {
    try {
        const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
        /** @type {any} */
        let body = null;
        try {
            body = await res.json();
        } catch {
            body = null;
        }
        return { ok: res.ok, status: res.status, body };
    } catch (error) {
        return { ok: false, status: 0, body: { message: `network: ${errText(error)}` } };
    }
}

// ---------------------------------------------------------------------------
// Phases
// ---------------------------------------------------------------------------

/** @param {any} db @param {string|null} orgId */
async function phaseStatus(db, orgId) {
    let rowsQuery = db.from('org_features').select(`org_id, ${ROW_COLUMNS}`);
    if (orgId) rowsQuery = rowsQuery.eq('org_id', orgId);
    const [r, o] = await Promise.all([rowsQuery, db.from('organizations').select('id, name')]);
    for (const x of [r, o]) if (x.error) stop(1, `read failed: ${errText(x.error)}`);
    const defaultOrgId = await loadDefaultOrgId(db);
    /** @type {Map<string, string>} */
    const names = new Map((o.data ?? []).map((/** @type {any} */ x) => [x.id, x.name]));
    /** @type {Map<string, FeatureRow[]>} */
    const byOrg = new Map();
    for (const row of r.data ?? []) byOrg.set(row.org_id, [...(byOrg.get(row.org_id) ?? []), row]);
    if (orgId) {
        if (!names.has(orgId)) stop(1, `org ${orgId} does not exist`);
        if (!byOrg.has(orgId)) byOrg.set(orgId, []);
    }
    if (!byOrg.size) {
        print('No org has an org_features row yet.');
        return;
    }
    const ids = [...byOrg.keys()].sort((a, b) => Number(b === defaultOrgId) - Number(a === defaultOrgId));
    for (const id of ids) {
        const org = { id, name: names.get(id) ?? '?' };
        orgStatusLines(org, byOrg.get(id) ?? [], id === defaultOrgId).forEach(print);
    }
}

/** @param {any} db @param {ReturnType<typeof parseArgs>['opts']} opts @param {Record<string, unknown>|undefined} fileConfig */
async function phaseSet(db, opts, fileConfig) {
    const feature = /** @type {FeatureKey} */ (opts.feature);
    const org = await loadOrg(db, /** @type {string} */ (opts.org));
    const defaultOrgId = await loadDefaultOrgId(db);
    const isDefaultOrg = org.id === defaultOrgId;
    const row = await loadRow(db, org.id, feature);
    const displayPhone = feature === 'digest' || feature === 'meetings' ? await loadDisplayPhone(db, org.id) : null;
    const plan = planSet({
        feature,
        row,
        config: fileConfig,
        enable: opts.enable,
        disable: opts.disable,
        note: opts.note,
        isDefaultOrg,
        displayPhone,
    });
    print(`Org: ${org.id} "${org.name}"${isDefaultOrg ? ' (default org)' : ''}`);
    plan.lines.forEach(print);
    if (plan.refusal || !plan.next) return stop(1, plan.refusal ?? 'refused');
    if (!plan.changed) {
        print('Nothing to change.');
        return;
    }
    if (!opts.confirm) {
        print('Dry-run: re-run with --confirm to apply.');
        return;
    }
    const { enabled, config, note } = plan.next;
    const write = row
        ? db.from('org_features').update({ enabled, config, note }).eq('org_id', org.id).eq('feature', feature)
        : db.from('org_features').insert({ org_id: org.id, feature, enabled, config, note });
    const { data, error } = await write.select('updated_at').single();
    if (error?.code === '23505') stop(1, 'STOPPED: the row appeared meanwhile; re-run.');
    if (error) stop(1, `STOPPED: the row was not saved: ${errText(error)}`);
    print(`Saved: ${feature} ${enabled ? 'ON' : 'off'} at ${fmtTime(data?.updated_at)}. The app picks it up within 60 s.`);
    if (feature === 'zoom' && row?.secret_id == null) {
        print('Next: the owner runs --phase=zoom-secret in his own terminal.');
    }
}

/** @param {any} db @param {ReturnType<typeof parseArgs>['opts']} opts */
async function phaseZoomSecret(db, opts) {
    const org = await loadOrg(db, /** @type {string} */ (opts.org));
    const row = await loadRow(db, org.id, 'zoom');
    if (!row) stop(1, 'the org has no zoom row: set its config first (--phase=set --feature=zoom --config=<file>)');
    print(`Org: ${org.id} "${org.name}"; Zoom secret in Vault: ${row.secret_id != null ? 'yes (this replaces it)' : 'none yet'}`);
    if (!opts.confirm) {
        print('Dry-run: with --confirm the script asks for the Zoom Client Secret (hidden input) and stores it in Vault.');
        return;
    }
    const secret = await askZoomSecret('Zoom Client Secret (Zoom App Marketplace > the Server-to-Server app > App Credentials)');
    const { error } = await db.rpc('org_feature_set_secret', { p_org: org.id, p_feature: 'zoom', p_secret: secret });
    if (error) stop(1, `org_feature_set_secret failed: ${errText(error)}`);
    print(`Stored in Vault. Next: --phase=zoom-test --confirm${row.enabled ? '' : ' (after switching zoom ON with --phase=set --enable)'}.`);
}

/** @param {any} db @param {ReturnType<typeof parseArgs>['opts']} opts */
async function phaseZoomTest(db, opts) {
    const org = await loadOrg(db, /** @type {string} */ (opts.org));
    const setup = zoomSetup(await loadRow(db, org.id, 'zoom'));
    print(`Org: ${org.id} "${org.name}"`);
    if (setup.refusal !== null) return stop(1, setup.refusal);
    print(`Zoom host: ${setup.hostUser}`);
    print('Plan: mint a token, create a meeting 5 minutes ahead, delete it at once.');
    if (!opts.confirm) {
        print('Dry-run: re-run with --confirm.');
        return;
    }
    const sec = await db.rpc('org_feature_secret', { p_org: org.id, p_feature: 'zoom' });
    if (sec.error) stop(1, `org_feature_secret failed: ${errText(sec.error)}`);
    if (typeof sec.data !== 'string' || sec.data === '') stop(1, 'org_feature_secret returned no secret (is zoom still ON?)');

    const req = zoomTokenRequest({ accountId: setup.accountId, clientId: setup.clientId, clientSecret: sec.data });
    const token = await zoomCall(req.url, req.init);
    if (!token.ok || typeof token.body?.access_token !== 'string') stop(1, `FAIL token: ${zoomError(token.status, token.body)}`);
    print('OK   token minted (account_credentials)');
    const auth = { Authorization: `Bearer ${token.body.access_token}` };

    const created = await zoomCall(`${ZOOM_API}/users/${encodeURIComponent(setup.hostUser)}/meetings`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(zoomTestMeeting(new Date())),
    });
    if (!created.ok || created.body?.id == null) stop(1, `FAIL create meeting: ${zoomError(created.status, created.body)}`);
    const meetingId = String(created.body.id);
    print(`OK   meeting created: id ${meetingId}`);

    const del = await zoomCall(`${ZOOM_API}/meetings/${encodeURIComponent(meetingId)}?schedule_for_reminder=false`, {
        method: 'DELETE',
        headers: auth,
    });
    if (!del.ok) {
        stop(1, `FAIL delete: ${zoomError(del.status, del.body)}. Meeting ${meetingId} still exists: delete it in Zoom (Meetings > Upcoming).`);
    }
    print(`OK   meeting ${meetingId} deleted`);
    print('Zoom works for this org.');
}

/** @param {any} db @param {ReturnType<typeof parseArgs>['opts']} opts */
async function phaseEmailTest(db, opts) {
    const org = await loadOrg(db, /** @type {string} */ (opts.org));
    const sender = emailSender(await loadRow(db, org.id, 'email'));
    print(`Org: ${org.id} "${org.name}"`);
    if (sender.refusal !== null) return stop(1, sender.refusal);
    const to = /** @type {string} */ (opts.to);
    print(`From: ${sender.from}; reply-to: ${sender.replyTo ?? '(none)'}; to: ${to}`);
    if (!opts.confirm) {
        print('Dry-run: re-run with --confirm to send one email.');
        return;
    }
    const key = process.env.RESEND_API_KEY;
    if (!key) stop(2, 'RESEND_API_KEY is not set');
    const message = emailTestMessage({ from: sender.from, replyTo: sender.replyTo, to, orgName: org.name, now: new Date() });
    /** @type {{ id: string|null, error: string|null }} */
    let result;
    try {
        const { data, error } = await new Resend(key).emails.send(message);
        result = { id: data?.id ?? null, error: error ? errText(error) : null };
    } catch (error) {
        result = { id: null, error: errText(error) };
    }
    if (result.error !== null) stop(1, `FAIL send: ${result.error}`);
    print(`OK   sent (Resend id ${result.id ?? '-'}). In the inbox: SPF and DKIM "pass", and a reply goes to the reply-to.`);
}

/** @param {any} db @param {ReturnType<typeof parseArgs>['opts']} opts */
async function phaseOffboard(db, opts) {
    const org = await loadOrg(db, /** @type {string} */ (opts.org));
    const refusal = offboardRefusal(org.id, await loadDefaultOrgId(db));
    print(`Org: ${org.id} "${org.name}"`);
    if (refusal) stop(1, refusal);
    const { data, error } = await db.from('org_features').select('feature, enabled, secret_id').eq('org_id', org.id);
    if (error) stop(1, `could not read org_features: ${errText(error)}`);
    /** @type {{ feature: string, enabled: boolean, secret_id: string|null }[]} */
    const rows = data ?? [];
    if (!rows.length) {
        print('Nothing to offboard: the org has no org_features row.');
        return;
    }
    print(`Rows: ${rows.map((r) => `${r.feature} ${r.enabled ? 'ON' : 'off'}`).join(', ')}; Zoom secret in Vault: ${rows.some((r) => r.secret_id != null) ? 'yes' : 'no'}`);
    print('This deletes the rows and the Zoom secret: every optional feature of the org stops within 60 s.');
    if (!opts.confirm) {
        print('Dry-run: re-run with --confirm.');
        return;
    }
    const res = await db.rpc('org_features_offboard', { p_org: org.id });
    if (res.error) stop(1, `org_features_offboard failed: ${errText(res.error)}`);
    print('Offboarded.');
}

async function main() {
    const { opts, errors } = parseArgs(process.argv.slice(2));
    if (errors.length) stop(2, `${errors.join('; ')}\n${USAGE}`);
    const refusal = secretPhaseRefusal(opts.phase, {
        stdin: Boolean(process.stdin.isTTY),
        stdout: Boolean(process.stdout.isTTY),
    });
    if (refusal) stop(2, refusal);

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const ref = projectRefFromUrl(url);
    if (!ref || ref !== opts.expectRef) {
        stop(2, `the project ref of NEXT_PUBLIC_SUPABASE_URL (${ref ?? 'not recognised'}) is not --expect-ref`);
    }
    const role = keyRole(key);
    if (role !== 'service_role' && role !== 'secret') stop(2, `SUPABASE_SERVICE_ROLE_KEY is not a service-role key (${role})`);
    // Read the config file before anything else: a refused path stops with nothing done.
    const fileConfig = opts.phase === 'set' && opts.config !== null ? readConfigFile(opts.config) : undefined;
    if (WRITE_PHASES.has(opts.phase)) print(opts.confirm ? `Project ${ref}: WRITE run.` : `Project ${ref}: dry-run.`);

    const db = createClient(/** @type {string} */ (url), /** @type {string} */ (key), {
        auth: { persistSession: false, autoRefreshToken: false },
    });
    switch (opts.phase) {
        case 'status':
            return phaseStatus(db, opts.org);
        case 'set':
            return phaseSet(db, opts, fileConfig);
        case 'zoom-secret':
            return phaseZoomSecret(db, opts);
        case 'zoom-test':
            return phaseZoomTest(db, opts);
        case 'email-test':
            return phaseEmailTest(db, opts);
        case 'offboard':
            return phaseOffboard(db, opts);
        default:
            return stop(2, USAGE);
    }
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
