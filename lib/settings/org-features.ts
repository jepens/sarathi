import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { recordOpsEvent } from '@/lib/ops/events';
import {
    FEATURE_CONFIG_SCHEMAS,
    FEATURE_KEYS,
    featureConfigProblems,
    isFeatureKey,
} from '@/lib/settings/org-features-config.mjs';
import { getDefaultOrgId } from '@/lib/settings/platform-settings';
import { serviceRoleClient } from '@/lib/whatsapp/webhook/service-client';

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
 * The Resend sender of the org's emails (proposals), or null when it has none
 * and the email is skipped. Email off: null. The org's own `from` (with its
 * `reply_to`) comes first. Without it, transitionally, the default org falls
 * back to SAILENDRA_FROM_EMAIL with no reply-to, exactly as before (that env
 * part is deleted in PR-12); every other org gets null (KEA-7).
 */
export async function resolveSender(orgId: string): Promise<{ from: string; replyTo?: string } | null> {
    const email = await getOrgFeature(orgId, 'email');
    if (!email.enabled) return null;
    if (email.config?.from) return { from: email.config.from, replyTo: email.config.reply_to };
    const envFrom = process.env.SAILENDRA_FROM_EMAIL;
    if (envFrom && (await envFallbackAllowed(orgId, 'email'))) return { from: envFrom };
    return null;
}
