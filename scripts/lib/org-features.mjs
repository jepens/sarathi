// Pure helpers of scripts/org-features.mjs (task 3.10, PR-4; owner decision
// D40), unit-tested in scripts/lib/__tests__/org-features.test.ts. No I/O
// here. Design: docs/ORG_FEATURES_DESIGN.md, appendix G.

import path from 'node:path';
import { FEATURE_KEYS, featureConfigProblems, isFeatureKey } from '../../lib/settings/org-features-config.mjs';
import { UUID_RE, outDirProblem } from './legacy-kb.mjs';
import { fmtTime, scrub } from './tenant-provision.mjs';
import { secretProblem } from './wa-provision.mjs';

/** @typedef {import('../../lib/settings/org-features-config.mjs').FeatureKey} FeatureKey */
/**
 * An org_features row as the script reads it (secret_id is only tested for
 * null, never printed).
 * @typedef {{ feature: string, enabled: boolean, config: unknown, secret_id: string|null, note: string,
 *   updated_at: string }} FeatureRow
 */

/**
 * May proposals be switched on for an org other than the default one? Not
 * yet: the proposal email and the legacy PDF path still carry Sailendra's
 * identity (sender, subject, signature; PR #79), so a tenant's customers would
 * get a Sailendra proposal. PR-5 (proposals per org) flips this to true.
 */
export const PROPOSALS_TENANT_READY = false;

export const PHASES = ['status', 'set', 'zoom-secret', 'zoom-test', 'email-test', 'offboard'];
/** Phases that take a secret typed by a human: never through Claude. */
export const SECRET_PHASES = new Set(['zoom-secret']);
/** Phases that change the database, Zoom or a mailbox; a dry-run without --confirm. */
export const WRITE_PHASES = new Set(['set', 'zoom-secret', 'zoom-test', 'email-test', 'offboard']);

/**
 * The fields an org other than the default one must fill before the app does
 * more than skip the feature (or answer "link menyusul"). Zoom also needs its
 * Vault secret. Proposals works on its defaults.
 * @type {Record<FeatureKey, string[]>}
 */
export const REQUIRED_FIELDS = {
    email: ['from'],
    proposals: [],
    zoom: ['account_id', 'client_id', 'host_user'],
    meetings: ['sales_emails'],
    digest: ['to'],
    ai_followups: ['steps'],
};
/** The features whose missing fields the default org still reads from env until PR-12 (appendix B). */
const ENV_FALLBACK = new Set(['email', 'zoom', 'meetings', 'digest']);

export const USAGE =
    'Usage: node --env-file=.env.local scripts/org-features.mjs --expect-ref=<project ref> --phase=<' +
    PHASES.join('|') +
    '> [--org=<uuid>] [--feature=<' +
    FEATURE_KEYS.join('|') +
    '>] [--config=<file outside the repo>] [--enable|--disable] [--note="<text>"] [--to=<team address>] [--confirm]';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;
export const NOTE_PROBLEM = '--note must be at most 500 characters without control characters';
export const TO_PROBLEM = '--to=<address> is required: the team inbox that receives the test email';
const SET_ONLY = '--feature, --config, --note, --enable and --disable belong to --phase=set';

/** @param {unknown} v */
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

/**
 * Only the `--name=value` form, plus the bare flags. Neither an unknown
 * argument nor a value is ever echoed (a pasted secret, an email).
 * @param {string[]} argv
 * @returns {{ opts: { phase: string, expectRef: string|null, org: string|null, feature: string|null,
 *   config: string|null, note: string|null, to: string|null, enable: boolean, disable: boolean, confirm: boolean },
 *   errors: string[] }}
 */
export function parseArgs(argv) {
    const opts = {
        phase: '',
        expectRef: /** @type {string|null} */ (null),
        org: /** @type {string|null} */ (null),
        feature: /** @type {string|null} */ (null),
        config: /** @type {string|null} */ (null),
        note: /** @type {string|null} */ (null),
        to: /** @type {string|null} */ (null),
        enable: false,
        disable: false,
        confirm: false,
    };
    /** @type {Record<string, 'phase'|'expectRef'|'org'|'feature'|'config'|'note'|'to'>} */
    const names = { phase: 'phase', 'expect-ref': 'expectRef', org: 'org', feature: 'feature', config: 'config', note: 'note', to: 'to' };
    /** @type {Record<string, 'enable'|'disable'|'confirm'>} */
    const flags = { '--enable': 'enable', '--disable': 'disable', '--confirm': 'confirm' };
    /** @type {string[]} */
    const errors = [];
    for (const arg of argv) {
        if (arg in flags) {
            opts[flags[arg]] = true;
            continue;
        }
        const m = /^--([a-z-]+)=(.*)$/s.exec(arg);
        if (!m || !(m[1] in names)) {
            errors.push('unknown argument (not echoed; secrets are never passed as arguments, the script asks for them)');
            continue;
        }
        opts[names[m[1]]] = m[2];
    }
    if (opts.to !== null) opts.to = opts.to.trim().toLowerCase();
    // The ids in the database are lower case (status compares them as text).
    if (opts.org !== null) opts.org = opts.org.toLowerCase();

    if (!PHASES.includes(opts.phase)) errors.push(`--phase must be one of ${PHASES.join(', ')}`);
    if (!opts.expectRef) errors.push('--expect-ref is required');
    if (opts.phase !== 'status' && opts.org === null) errors.push('--org=<uuid> is required');
    if (opts.org !== null && !isUuid(opts.org)) errors.push('--org must be a uuid');
    if (opts.phase === 'set') {
        if (!isFeatureKey(opts.feature)) errors.push(`--feature must be one of ${FEATURE_KEYS.join(', ')}`);
        if (opts.enable && opts.disable) errors.push('--enable and --disable cannot be combined');
        if (opts.config === '') errors.push('--config=<file> needs a path');
        if (opts.config === null && !opts.enable && !opts.disable && opts.note === null) {
            errors.push('--phase=set needs --config=<file>, --enable, --disable or --note');
        }
        if (opts.note !== null && (opts.note.length > 500 || CONTROL_RE.test(opts.note))) errors.push(NOTE_PROBLEM);
    } else if (opts.feature !== null || opts.config !== null || opts.note !== null || opts.enable || opts.disable) {
        errors.push(SET_ONLY);
    }
    if (opts.phase === 'email-test') {
        if (!opts.to || opts.to.length > 254 || !EMAIL_RE.test(opts.to)) errors.push(TO_PROBLEM);
    } else if (opts.to !== null) {
        errors.push('--to belongs to --phase=email-test');
    }
    return { opts, errors: [...new Set(errors)] };
}

/**
 * Why a secret-taking phase may not run here, or null. A secret is only ever
 * typed by a human into a hidden prompt: never through a non-interactive shell
 * (an agent, CI, a pipe), so it cannot land in a transcript or a log.
 * @param {string} phase @param {{ stdin: boolean, stdout: boolean }} tty
 */
export function secretPhaseRefusal(phase, tty) {
    if (!SECRET_PHASES.has(phase)) return null;
    if (tty.stdin && tty.stdout) return null;
    return `--phase=${phase} asks for a secret: run it yourself in an interactive terminal, not through a pipe, CI or an AI agent`;
}

/**
 * Why a Zoom client secret is not acceptable, or null: the rule of
 * org_feature_set_secret (migration 0076), which is the app secret rule of 0073.
 * @param {unknown} value
 */
export function zoomSecretProblem(value) {
    return secretProblem('app_secret', value);
}

/**
 * Why the --config file may not be used, or null. A config holds recipients'
 * emails and numbers, so the file never lives in a working tree where it could
 * be committed (outDirProblem: the repository, anything inside it, any
 * directory inside a git working tree).
 * @param {string} fileAbs the resolved file (symlinks resolved by the caller)
 * @param {string} repoRoot
 * @param {(p: string) => boolean} exists
 */
export function configPathProblem(fileAbs, repoRoot, exists) {
    const problem = outDirProblem(path.dirname(path.resolve(fileAbs)), repoRoot, exists);
    return problem
        ? `--config refused: ${problem}. A config holds emails and numbers: keep the file outside every repository.`
        : null;
}

/**
 * The config file's JSON object, or why not. The content is never quoted
 * (JSON.parse's message would show part of it).
 * @param {string} text
 * @returns {{ config: Record<string, unknown>|null, problem: string|null }}
 */
export function parseConfigText(text) {
    let config;
    try {
        config = JSON.parse(String(text).replace(/^﻿/, ''));
    } catch {
        return { config: null, problem: '--config: the file is not valid JSON (its content is not shown)' };
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
        return { config: null, problem: '--config: the file must hold one JSON object' };
    }
    return { config, problem: null };
}

/** Digit runs of 8 or more (WhatsApp numbers) keep only their last 4 digits. @param {unknown} text */
export function maskDigits(text) {
    return String(text ?? '').replace(/\d{8,}/g, (d) => '•'.repeat(d.length - 4) + d.slice(-4));
}

/**
 * A config value as one display token, emails and numbers masked. Text is
 * shown whole: the owner approves --confirm from this dry-run, so a change
 * anywhere in a long AI text must be visible. planSet shows config values
 * only for a schema-valid config, whose strings are bounded.
 * @param {unknown} v
 */
export function showValue(v) {
    if (v === undefined) return '(none)';
    return JSON.stringify(v, (_k, x) => (typeof x === 'string' ? maskDigits(scrub(x)) : x));
}

/** JSON with sorted keys, to compare jsonb (key order not kept) with a file. @param {unknown} v @returns {string} */
function stableJson(v) {
    if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
    if (v && typeof v === 'object') {
        const o = /** @type {Record<string, unknown>} */ (v);
        return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`;
    }
    return JSON.stringify(v ?? null);
}

/**
 * The required fields (REQUIRED_FIELDS) the config leaves empty, plus `secret`
 * for zoom without a Vault secret.
 * @param {FeatureKey} key @param {unknown} config @param {boolean} hasSecret
 */
export function missingFields(key, config, hasSecret) {
    const c = /** @type {Record<string, unknown>} */ (config && typeof config === 'object' ? config : {});
    const missing = REQUIRED_FIELDS[key].filter((f) => {
        const v = c[f];
        return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
    });
    if (key === 'zoom' && !hasSecret) missing.push('secret');
    return missing;
}

/**
 * "complete", "incomplete, missing …", or the default org's env fallback, for
 * a valid config.
 * @param {FeatureKey} key @param {unknown} config @param {boolean} hasSecret @param {boolean} isDefaultOrg
 */
export function completeness(key, config, hasSecret, isDefaultOrg) {
    const missing = missingFields(key, config, hasSecret);
    if (!missing.length) return 'complete';
    if (isDefaultOrg && ENV_FALLBACK.has(key)) return `env fallback for ${missing.join(', ')} (default org, until PR-12)`;
    return `incomplete, missing ${missing.join(', ')} (the app skips what needs them)`;
}

/** @param {boolean|undefined} on */
const onOff = (on) => (on ? 'ON' : 'off');

/**
 * One status line per feature: the switch, valid or not, complete or not, the
 * secret (zoom), the update time and the note. Never a config value.
 * @param {FeatureKey} key @param {FeatureRow|null} row @param {boolean} isDefaultOrg
 */
export function featureLine(key, row, isDefaultOrg) {
    const name = key.padEnd(12);
    if (!row) return `  ${name} off  no row`;
    const problems = featureConfigProblems(key, row.config);
    const parts = [
        problems.length
            ? `INVALID, treated as off: ${problems.join('; ')}`
            : completeness(key, row.config, row.secret_id != null, isDefaultOrg),
    ];
    if (key === 'zoom') parts.push(`secret ${row.secret_id != null ? 'yes' : 'no'}`);
    parts.push(`updated ${fmtTime(row.updated_at)}`);
    if (row.note) parts.push(`note ${showValue(row.note)}`);
    return `  ${name} ${onOff(row.enabled).padEnd(3)}  ${parts.join(', ')}`;
}

/**
 * The status block of one org: its name, then every feature (a missing row is off).
 * @param {{ id: string, name: string }} org @param {FeatureRow[]} rows @param {boolean} isDefaultOrg
 */
export function orgStatusLines(org, rows, isDefaultOrg) {
    const byKey = new Map(rows.map((r) => [r.feature, r]));
    return [
        `org ${org.id} "${org.name}"${isDefaultOrg ? ' (default org)' : ''}`,
        ...FEATURE_KEYS.map((key) => featureLine(key, byKey.get(key) ?? null, isDefaultOrg)),
    ];
}

/**
 * digest.to and meetings.notify_wa must not hold the org's own business
 * number (a template sent to itself fails, and nobody would read it).
 * @param {FeatureKey} key @param {unknown} config @param {unknown} displayPhone
 */
export function ownNumberProblems(key, config, displayPhone) {
    const own = String(displayPhone ?? '').replace(/\D/g, '');
    const field = key === 'digest' ? 'to' : key === 'meetings' ? 'notify_wa' : null;
    if (!own || !field) return [];
    const list = /** @type {Record<string, unknown>} */ (config && typeof config === 'object' ? config : {})[field];
    return Array.isArray(list) && list.some((n) => String(n) === own)
        ? [`${field}: must not be the org's own WhatsApp business number`]
        : [];
}

/**
 * Why the feature may not be ON for this org, or null: proposals stays off for
 * every org but the default one until PR-5 (PROPOSALS_TENANT_READY).
 * @param {{ feature: string, enabled: boolean, isDefaultOrg: boolean }} s
 * @param {boolean} [ready]
 */
export function enableRefusal(s, ready = PROPOSALS_TENANT_READY) {
    if (s.feature !== 'proposals' || !s.enabled || s.isDefaultOrg || ready) return null;
    return (
        'REFUSED: proposals cannot be ON for an org other than the default one yet: the proposal email and its PDF ' +
        "still carry Sailendra's identity until PR-5 (PROPOSALS_TENANT_READY in scripts/lib/org-features.mjs). " +
        'Save its config switched off (without --enable, or with --disable) and switch it on after PR-5 is deployed.'
    );
}

/**
 * What `set` does, from the row it read: the dry-run lines (old → new, values
 * masked), the validation, and the row to write. `config` undefined keeps the
 * row's config (--enable/--disable/--note only). A refusal writes nothing.
 * Values are shown only for a config that passes the schema: an invalid one
 * (an unknown key such as a pasted client_secret, a number with + and spaces)
 * lists its key names only. The same holds for a saved config that is invalid
 * (edited in SQL).
 * @param {{ feature: FeatureKey, row: FeatureRow|null, config: unknown, enable: boolean, disable: boolean,
 *   note: string|null, isDefaultOrg: boolean, displayPhone: string|null }} s
 * @returns {{ refusal: string|null, changed: boolean, lines: string[],
 *   next: { enabled: boolean, config: unknown, note: string }|null }}
 */
export function planSet(s) {
    const old = s.row;
    if (!old && s.config === undefined) {
        return {
            refusal: `the org has no ${s.feature} row yet: give its config with --config=<file>`,
            changed: false,
            lines: [],
            next: null,
        };
    }
    const next = {
        enabled: s.enable ? true : s.disable ? false : (old?.enabled ?? false),
        config: s.config === undefined ? old?.config : s.config,
        note: s.note ?? old?.note ?? '',
    };
    const oldCfg = /** @type {Record<string, unknown>} */ (old?.config && typeof old.config === 'object' ? old.config : {});
    const newCfg = /** @type {Record<string, unknown>} */ (next.config && typeof next.config === 'object' ? next.config : {});
    const problems = [
        ...featureConfigProblems(s.feature, next.config),
        ...ownNumberProblems(s.feature, next.config, s.displayPhone),
    ];
    const oldInvalid = old != null && featureConfigProblems(s.feature, old.config).length > 0;
    const lines = [`Feature ${s.feature}: ${old ? 'update the row' : 'new row'}`];
    lines.push(
        old?.enabled === next.enabled
            ? `  enabled: ${onOff(next.enabled)} (unchanged)`
            : `  enabled: ${old ? onOff(old.enabled) : '(none)'} → ${onOff(next.enabled)}`,
    );
    const keys = [...new Set([...Object.keys(newCfg), ...Object.keys(oldCfg)])];
    lines.push(keys.length ? '  config (replaced whole):' : '  config: {} (empty)');
    for (const k of keys) {
        if (problems.length) {
            lines.push(`    ${k}: (value not shown: config invalid)`);
        } else if (stableJson(oldCfg[k]) === stableJson(newCfg[k]) && (k in oldCfg) === (k in newCfg)) {
            lines.push(`    ${k}: ${showValue(newCfg[k])} (unchanged)`);
        } else {
            const before = oldInvalid ? '(not shown: the saved config is invalid)' : showValue(oldCfg[k]);
            lines.push(`    ${k}: ${before} → ${showValue(newCfg[k])}`);
        }
    }
    if ((old?.note ?? '') !== next.note) lines.push(`  note: ${showValue(old?.note ?? '')} → ${showValue(next.note)}`);

    const changed =
        !old || old.enabled !== next.enabled || stableJson(old.config) !== stableJson(next.config) || old.note !== next.note;
    if (problems.length) {
        return {
            refusal: `REFUSED: the config is not valid:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
            changed,
            lines,
            next: null,
        };
    }
    lines.push(`Check: valid; ${completeness(s.feature, next.config, old?.secret_id != null, s.isDefaultOrg)}`);
    const refusal = enableRefusal({ feature: s.feature, enabled: next.enabled, isDefaultOrg: s.isDefaultOrg });
    return { refusal, changed, lines, next: refusal ? null : next };
}

/**
 * The org's own sender for email-test, or why there is none. Never the
 * default org's env sender: the test proves the org's config.
 * @param {FeatureRow|null} row
 * @returns {{ refusal: string, from?: undefined, replyTo?: undefined } | { refusal: null, from: string, replyTo: string|null }}
 */
export function emailSender(row) {
    const setFirst = 'set it first (--phase=set --feature=email --config=<file>)';
    if (!row) return { refusal: `REFUSED: the org has no email config: ${setFirst}` };
    const problems = featureConfigProblems('email', row.config);
    if (problems.length) return { refusal: `REFUSED: the org's email config is not valid (${problems.join('; ')}): fix it first` };
    const c = /** @type {{ from?: string, reply_to?: string }} */ (row.config);
    if (!c.from) return { refusal: `REFUSED: the org's email config has no from: ${setFirst}` };
    return { refusal: null, from: c.from, replyTo: c.reply_to ?? null };
}

/**
 * The org's Zoom setup for zoom-test, or why it cannot run. The secret is read
 * through org_feature_secret, which answers only while the row is ON.
 * @param {FeatureRow|null} row
 * @returns {{ refusal: string, accountId?: undefined, clientId?: undefined, hostUser?: undefined }
 *   | { refusal: null, accountId: string, clientId: string, hostUser: string }}
 */
export function zoomSetup(row) {
    const setFirst = 'set it first (--phase=set --feature=zoom --config=<file>)';
    if (!row) return { refusal: `REFUSED: the org has no zoom config: ${setFirst}` };
    const problems = featureConfigProblems('zoom', row.config);
    if (problems.length) return { refusal: `REFUSED: the org's zoom config is not valid (${problems.join('; ')}): fix it first` };
    const missing = missingFields('zoom', row.config, row.secret_id != null).filter((f) => f !== 'secret');
    if (missing.length) return { refusal: `REFUSED: the org's zoom config is missing ${missing.join(', ')}: ${setFirst}` };
    if (row.secret_id == null) {
        return { refusal: 'REFUSED: the org has no Zoom secret in Vault: the owner runs --phase=zoom-secret first' };
    }
    if (!row.enabled) {
        return {
            refusal:
                'REFUSED: zoom is off, and org_feature_secret hands out the secret only while it is ON (migration 0076). ' +
                'Switch zoom on first (--phase=set --feature=zoom --enable; the AI books nothing while meetings is off), then re-run.',
        };
    }
    const c = /** @type {{ account_id: string, client_id: string, host_user: string }} */ (row.config);
    return { refusal: null, accountId: c.account_id, clientId: c.client_id, hostUser: c.host_user };
}

/**
 * The Server-to-Server OAuth token request of lib/zoom/client.ts
 * (account_credentials grant, client id and secret in Basic auth).
 * @param {{ accountId: string, clientId: string, clientSecret: string }} cfg
 */
export function zoomTokenRequest(cfg) {
    return {
        url: `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(cfg.accountId)}`,
        init: {
            method: 'POST',
            headers: {
                Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64')}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
        },
    };
}

/**
 * The test meeting: 5 minutes ahead, with the app's settings
 * (lib/zoom/client.ts), deleted right after it is created.
 * @param {Date} now
 */
export function zoomTestMeeting(now) {
    const start = new Date(now.getTime() + 5 * 60_000);
    return {
        topic: 'Uji Sarathi (zoom-test, langsung dihapus)',
        type: 2,
        start_time: start.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        duration: 15,
        timezone: 'Asia/Jakarta',
        settings: {
            join_before_host: true,
            waiting_room: false,
            mute_upon_entry: true,
            host_video: false,
            participant_video: false,
            approval_type: 2,
        },
    };
}

/**
 * A Zoom error as one safe line: status, code and message only (never a URL
 * query, a token or an address).
 * @param {number} status @param {any} body
 */
export function zoomError(status, body) {
    const b = body && typeof body === 'object' ? body : {};
    const detail = [b.code != null ? `code=${b.code}` : '', typeof b.error === 'string' ? b.error : '', b.message ?? b.reason ?? '']
        .filter(Boolean)
        .join(' ');
    return scrub(`HTTP ${status}${detail ? ` ${detail}` : ''}`).slice(0, 300);
}

/**
 * The email-test message: from the org's sender, with its reply-to.
 * @param {{ from: string, replyTo: string|null, to: string, orgName: string, now: Date }} s
 */
export function emailTestMessage(s) {
    return {
        from: s.from,
        to: [s.to],
        ...(s.replyTo ? { replyTo: s.replyTo } : {}),
        subject: `Uji pengirim Sarathi: ${s.orgName}`,
        text: [
            `Email uji dari scripts/org-features.mjs (email-test) untuk org ${s.orgName}, ${fmtTime(s.now)}.`,
            'Cek di header asli: SPF dan DKIM "pass".',
            s.replyTo
                ? 'Balas email ini: balasannya harus masuk ke alamat reply-to org.'
                : 'Org ini tidak punya reply-to: balasan masuk ke alamat pengirim.',
        ].join('\n'),
    };
}

/**
 * Why the org's features may not be offboarded here, or null: never the
 * default org (every Sailendra feature would stop; switch one off with set).
 * @param {string} orgId @param {string} defaultOrgId
 */
export function offboardRefusal(orgId, defaultOrgId) {
    return orgId === defaultOrgId
        ? 'REFUSED: this is the default org; its features are never offboarded. Switch one off with --phase=set --disable.'
        : null;
}
