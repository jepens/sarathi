import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { parseNotifyRecipients } from '@/lib/meetings/notify-whatsapp';
import { recordOpsEvent } from '@/lib/ops/events';
import {
    FEATURE_CONFIG_SCHEMAS,
    FEATURE_KEYS,
    featureConfigProblems,
    isFeatureKey,
} from '@/lib/settings/org-features-config.mjs';
import { getDefaultOrgId } from '@/lib/settings/platform-settings';
import { serviceRoleClient } from '@/lib/whatsapp/webhook/service-client';
import type { ZoomConfig } from '@/lib/zoom/client';

// The optional features of each org (org_features, migration 0076, owner
// decision D40): a switch per org and feature, plus its non-secret config
// (lib/settings/org-features-config.mjs). Server only: the table is the
// service role's alone, so tenants can neither read nor switch anything on.
// Pages pass the booleans they need to client components as props.
//
// No row or an invalid config means OFF: a broken row never turns a feature
// on, and the team hears about an invalid config through an ops event (once per
// process per org and feature). A read error keeps the last value read for the
// org (OFF when there is none), so a database blip does not switch a working
// org's features off mid-reply. The Sarathi team changes rows with
// scripts/org-features.mjs; a change takes effect within the 60 s cache below.
// Design: docs/ORG_FEATURES_DESIGN.md, appendix C.

export type OrgFeatureKey = keyof typeof FEATURE_CONFIG_SCHEMAS;
export type OrgFeatureConfig<K extends OrgFeatureKey> = z.infer<(typeof FEATURE_CONFIG_SCHEMAS)[K]>;

export interface OrgFeature<K extends OrgFeatureKey = OrgFeatureKey> {
    enabled: boolean;
    /** The validated config; null when the org has no valid row. */
    config: OrgFeatureConfig<K> | null;
}

export type OrgFeatures = { [K in OrgFeatureKey]: OrgFeature<K> };

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { expiresAt: number; features: OrgFeatures }>();
const reportedInvalid = new Set<string>();

/** For tests: forget the cached rows and the reported invalid configs. */
export function resetOrgFeaturesCache(): void {
    cache.clear();
    reportedInvalid.clear();
}

function allOff(): OrgFeatures {
    return Object.fromEntries(FEATURE_KEYS.map((key) => [key, { enabled: false, config: null }])) as OrgFeatures;
}

/** Logs an invalid config and records one ops event per process for it. */
function reportInvalid(svc: SupabaseClient, orgId: string, key: OrgFeatureKey, problems: string[]): void {
    const id = `${orgId}:${key}`;
    if (reportedInvalid.has(id)) return;
    reportedInvalid.add(id);
    console.error(`org feature ${key} of org ${orgId} has an invalid config, treated as off:`, problems);
    void recordOpsEvent(svc, 'feature_config_invalid', { orgId, detail: key });
}

/**
 * Every feature of the org, from one select, cached for 60 s per org. A read
 * error answers the last value read for the org, or all OFF when there is
 * none, and caches nothing, so the next call reads again.
 */
export async function getOrgFeatures(orgId: string): Promise<OrgFeatures> {
    const hit = cache.get(orgId);
    if (hit && hit.expiresAt > Date.now()) return hit.features;

    const svc = serviceRoleClient();
    if (!svc) {
        console.error('org features cannot be read: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set');
        return allOff();
    }
    let rows: Array<{ feature: unknown; enabled: unknown; config: unknown }>;
    try {
        const { data, error } = await svc.from('org_features').select('feature, enabled, config').eq('org_id', orgId);
        if (error) {
            console.error('org features could not be read, last value kept (off when none)', { orgId, code: error.code });
            return hit?.features ?? allOff();
        }
        rows = data ?? [];
    } catch (err) {
        console.error('org features could not be read, last value kept (off when none)', { orgId, err });
        return hit?.features ?? allOff();
    }

    const features = allOff();
    for (const row of rows) {
        if (!isFeatureKey(row.feature)) continue;
        const problems = featureConfigProblems(row.feature, row.config);
        if (problems.length > 0) {
            reportInvalid(svc, orgId, row.feature, problems);
            continue;
        }
        (features as Record<OrgFeatureKey, OrgFeature>)[row.feature] = {
            enabled: row.enabled === true,
            config: row.config as OrgFeatureConfig<typeof row.feature>,
        };
    }
    cache.set(orgId, { expiresAt: Date.now() + CACHE_TTL_MS, features });
    return features;
}

/** One feature of the org: `{ enabled, config }` (cached, see getOrgFeatures). */
export async function getOrgFeature<K extends OrgFeatureKey>(orgId: string, key: K): Promise<OrgFeature<K>> {
    return (await getOrgFeatures(orgId))[key];
}

/**
 * The orgs with `key` switched on and a valid config, for the crons. Not
 * cached. A read error answers [] (logged): the cron tries again next tick.
 */
export async function listOrgsWithFeature<K extends OrgFeatureKey>(
    key: K,
): Promise<Array<{ orgId: string; config: OrgFeatureConfig<K> }>> {
    const svc = serviceRoleClient();
    if (!svc) {
        console.error('org features cannot be read: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set');
        return [];
    }
    try {
        const { data, error } = await svc
            .from('org_features')
            .select('org_id, config')
            .eq('feature', key)
            .eq('enabled', true);
        if (error) {
            console.error(`orgs with feature ${key} could not be read`, { code: error.code });
            return [];
        }
        const orgs: Array<{ orgId: string; config: OrgFeatureConfig<K> }> = [];
        for (const row of (data ?? []) as Array<{ org_id: string; config: unknown }>) {
            const problems = featureConfigProblems(key, row.config);
            if (problems.length > 0) {
                reportInvalid(svc, row.org_id, key, problems);
                continue;
            }
            orgs.push({ orgId: row.org_id, config: row.config as OrgFeatureConfig<K> });
        }
        return orgs;
    } catch (err) {
        console.error(`orgs with feature ${key} could not be read`, err);
        return [];
    }
}

/**
 * Transitional, until each feature reads its own config (PR-5 to PR-7) and
 * deleted with the env values in PR-12: may `orgId` use the env-configured
 * integration behind `key` (the Resend sender, the Zoom account, the meeting
 * and digest recipients)? Those are the default org's (Sailendra's), so only
 * the default org may, and only while its feature is ON. Every other org gets
 * false, which its caller treats as "skip" or "link menyusul" (KEA-7).
 */
export async function envFallbackAllowed(orgId: string, key: OrgFeatureKey): Promise<boolean> {
    if (!(await getOrgFeature(orgId, key)).enabled) return false;
    const svc = serviceRoleClient();
    if (!svc) return false;
    return orgId === (await getDefaultOrgId(svc));
}

/**
 * The Resend sender of the org's emails (proposals, meeting invites), or null
 * when it has none and the email is skipped. Email off: null. The org's own
 * `from` (with its `reply_to`) comes first. Without it, transitionally, the
 * default org falls back to SAILENDRA_FROM_EMAIL with no reply-to, exactly as
 * before (that env part is deleted in PR-12); every other org gets null (KEA-7).
 */
export async function resolveSender(orgId: string): Promise<{ from: string; replyTo?: string } | null> {
    const email = await getOrgFeature(orgId, 'email');
    if (!email.enabled) return null;
    if (email.config?.from) return { from: email.config.from, replyTo: email.config.reply_to };
    const envFrom = process.env.SAILENDRA_FROM_EMAIL;
    if (envFrom && (await envFallbackAllowed(orgId, 'email'))) return { from: envFrom };
    return null;
}

/** A Zoom account the org books with, and where it came from (zoom-check reports it). */
export type ResolvedZoom = ZoomConfig & { source: 'org' | 'env' };

/**
 * The Zoom account the org's bookings use, or null, which keeps the booking
 * "pending-link". Zoom off: null. The org's own config (account_id, client_id,
 * host_user) with its client secret from Vault (org_feature_secret, migration
 * 0076: only while zoom is ON) comes first. Without it, transitionally, the
 * default org falls back to the ZOOM_* env exactly as before, host 'me' when
 * ZOOM_HOST_USER is unset (that env part is deleted in PR-12); every other org
 * gets null (KEA-7). A failed secret read is logged and answers null: it never
 * throws into the booking.
 */
export async function resolveZoom(orgId: string): Promise<ResolvedZoom | null> {
    const zoom = await getOrgFeature(orgId, 'zoom');
    if (!zoom.enabled) return null;
    const cfg = zoom.config;
    if (cfg?.account_id && cfg.client_id && cfg.host_user) {
        const svc = serviceRoleClient();
        if (!svc) return null;
        try {
            const { data, error } = await svc.rpc('org_feature_secret', { p_org: orgId, p_feature: 'zoom' });
            if (error) {
                console.error('Zoom secret could not be read', { orgId, code: error.code });
                return null;
            }
            if (typeof data === 'string' && data.trim() !== '') {
                return { accountId: cfg.account_id, clientId: cfg.client_id, clientSecret: data, hostUser: cfg.host_user, source: 'org' };
            }
        } catch (err) {
            console.error('Zoom secret could not be read', { orgId, err });
            return null;
        }
    }
    if (!(await envFallbackAllowed(orgId, 'zoom'))) return null;
    const accountId = (process.env.ZOOM_ACCOUNT_ID ?? '').trim();
    const clientId = (process.env.ZOOM_CLIENT_ID ?? '').trim();
    const clientSecret = (process.env.ZOOM_CLIENT_SECRET ?? '').trim();
    if (!accountId || !clientId || !clientSecret) return null;
    return { accountId, clientId, clientSecret, hostUser: (process.env.ZOOM_HOST_USER ?? '').trim() || 'me', source: 'env' };
}

export interface MeetingSettings {
    durationMin: number;
    /** Who gets the invite email besides the customer; [] = the customer only. */
    salesEmails: string[];
    /** The sales WhatsApp numbers told of each new booking; [] = nobody. */
    notifyWa: string[];
    notifyTemplate: string;
    notifyLang: string;
}

/**
 * The org's meeting settings. Each field is the org's config value; without
 * one, transitionally, the default org (meetings ON) gets today's env value
 * (that env part is deleted in PR-12), and every other org the default:
 * 40 minutes, no sales email, no sales WhatsApp, template meeting_notify in
 * language id (KEA-7).
 */
export async function resolveMeetings(orgId: string): Promise<MeetingSettings> {
    const cfg = (await getOrgFeature(orgId, 'meetings')).config ?? {};
    const env = (await envFallbackAllowed(orgId, 'meetings')) ? envMeetingSettings() : null;
    return {
        durationMin: cfg.duration_min ?? env?.durationMin ?? 40,
        salesEmails: cfg.sales_emails ?? env?.salesEmails ?? [],
        notifyWa: cfg.notify_wa ?? env?.notifyWa ?? [],
        notifyTemplate: cfg.notify_template ?? env?.notifyTemplate ?? 'meeting_notify',
        notifyLang: cfg.notify_lang ?? env?.notifyLang ?? 'id',
    };
}

/** The default org's meeting settings from env, exactly as read before PR-6. */
function envMeetingSettings(): MeetingSettings {
    // MEETING_DURATION_MIN: 40 (the cap of a free Zoom account) unless 10..240.
    const n = parseInt(process.env.MEETING_DURATION_MIN ?? '', 10);
    return {
        durationMin: Number.isFinite(n) && n >= 10 && n <= 240 ? n : 40,
        salesEmails: [process.env.SALES_NOTIFY_EMAIL || 'sales@sailendra.co.id'],
        notifyWa: parseNotifyRecipients(process.env.MEETING_NOTIFY_WHATSAPP),
        notifyTemplate: process.env.MEETING_NOTIFY_TEMPLATE?.trim() || 'meeting_notify',
        notifyLang: process.env.MEETING_NOTIFY_LANG?.trim() || 'id',
    };
}

export interface DigestSettings {
    /** The WhatsApp numbers the morning digest goes to; [] = no digest. */
    to: string[];
    /** The WIB hour from which the day's digest may go out. */
    hour: number;
    template: string;
    lang: string;
}

/**
 * The org's morning digest settings. Each field is the org's config value;
 * without one, transitionally, the default org (digest ON) gets today's env
 * value (that env part is deleted in PR-12), and every other org the default:
 * no recipients (so no digest), 08:00 WIB, template followup_digest in
 * language id (KEA-7).
 */
export async function resolveDigest(orgId: string): Promise<DigestSettings> {
    const cfg = (await getOrgFeature(orgId, 'digest')).config ?? {};
    const env = (await envFallbackAllowed(orgId, 'digest')) ? envDigestSettings() : null;
    return {
        to: cfg.to ?? env?.to ?? [],
        hour: cfg.hour ?? env?.hour ?? 8,
        template: cfg.template ?? env?.template ?? 'followup_digest',
        lang: cfg.lang ?? env?.lang ?? 'id',
    };
}

/** The default org's digest settings from env, exactly as read before PR-7. */
function envDigestSettings(): DigestSettings {
    // FOLLOWUP_DIGEST_TO is one number (empty: no digest); the hour is 8 unless a number.
    const to = process.env.FOLLOWUP_DIGEST_TO?.trim();
    const hour = Number.parseInt(process.env.FOLLOWUP_DIGEST_HOUR ?? '', 10);
    return {
        to: to ? [to] : [],
        hour: Number.isFinite(hour) ? hour : 8,
        template: process.env.FOLLOWUP_DIGEST_TEMPLATE?.trim() || 'followup_digest',
        lang: process.env.FOLLOWUP_DIGEST_LANG?.trim() || 'id',
    };
}
