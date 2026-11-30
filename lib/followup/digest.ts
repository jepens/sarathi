import { SupabaseClient } from '@supabase/supabase-js';
import { computeFollowup } from '@/lib/followup/compute';
import { listOrgsWithFeature, resolveDigest } from '@/lib/settings/org-features';
import { sendTemplateMessage } from '@/lib/whatsapp/templates';
import { getOrgWhatsAppCreds, WhatsAppNotConfiguredError, type WaCreds } from '@/lib/whatsapp/credentials';
import { whatsappLogger } from '@/lib/utils/logger';

// Daily WhatsApp follow-up digest, per org with the `digest` feature on
// (org_features, D40). Triggered by the existing every-minute queue cron
// (/api/queue/process) but SELF-GUARDED so each org gets it at most once per
// WIB day, after its hour, and only when there's something to report.
//
// Config per org (resolveDigest, the `digest` config): `to` (1..5 numbers; none
// means no digest), `hour` (WIB, default 8), `template` (default
// 'followup_digest'), `lang` (default 'id'). Until PR-12 the default org falls
// back to its env per field: FOLLOWUP_DIGEST_TO (one number), _HOUR, _TEMPLATE
// and _LANG; no other org ever gets the env. The template must be an APPROVED
// Meta template in the org's WABA with 3 body variables: {{1}} date, {{2}}
// lead count, {{3}} booking count.

const LAST_SENT_KEY = 'followup_digest_last_sent';

function wibDateHour(d: Date): { date: string; hour: number } {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const date = `${get('year')}-${get('month')}-${get('day')}`;
    let hour = Number.parseInt(get('hour'), 10);
    if (!Number.isFinite(hour) || hour === 24) hour = 0; // Intl quirk in some runtimes
    return { date, hour };
}

// The last-sent date is a TENANT setting: app_settings row (org_id, key) of the
// org the digest reports on (tracker 1.7 — platform keys live in
// platform_settings).
export async function getLastSent(supabase: SupabaseClient, orgId: string): Promise<string | null> {
    const { data } = await supabase
        .from('app_settings')
        .select('value')
        .eq('org_id', orgId)
        .eq('key', LAST_SENT_KEY)
        .maybeSingle();
    return (data?.value as string | undefined) ?? null;
}

// Atomically claim today for this tick. Returns true only for the single tick
// that flips the stored value to `today` — so overlapping every-minute cron
// ticks can never both send. Relies on app_settings (org_id, key) being UNIQUE
// (app_settings_org_key_key, migration 0061).
export async function claimToday(supabase: SupabaseClient, orgId: string, today: string): Promise<boolean> {
    // Make sure the row exists (idempotent: ON CONFLICT DO NOTHING — concurrent
    // inserts don't error, and an existing value is preserved).
    await supabase
        .from('app_settings')
        .upsert(
            {
                org_id: orgId,
                key: LAST_SENT_KEY,
                value: '',
                description: 'Last WIB date the follow-up digest was sent',
            },
            { onConflict: 'org_id,key', ignoreDuplicates: true }
        );
    // Flip to today only if it isn't already today. Postgres applies the WHERE
    // atomically, so exactly one concurrent tick gets a returned row.
    const { data, error } = await supabase
        .from('app_settings')
        .update({ value: today })
        .eq('org_id', orgId)
        .eq('key', LAST_SENT_KEY)
        .neq('value', today)
        .select('id');
    if (error) throw error;
    return Array.isArray(data) && data.length > 0;
}

export async function maybeSendFollowupDigest(supabase: SupabaseClient): Promise<void> {
    const now = new Date();
    const { date: today, hour: nowHour } = wibDateHour(now);

    // Each org on its own: one org's failure never stops another org's digest.
    for (const { orgId } of await listOrgsWithFeature('digest')) {
        try {
            await sendOrgDigest(supabase, orgId, now, today, nowHour);
        } catch (err) {
            whatsappLogger.error('Follow-up digest failed', err);
        }
    }
}

async function sendOrgDigest(
    supabase: SupabaseClient,
    orgId: string,
    now: Date,
    today: string,
    nowHour: number
): Promise<void> {
    const settings = await resolveDigest(orgId);
    if (settings.to.length === 0) return; // no recipients: no digest
    if (nowHour < settings.hour) return; // too early today

    // Cheap early-out for the rest of the day once a digest has been sent.
    if ((await getLastSent(supabase, orgId)) === today) return;

    const data = await computeFollowup(supabase, orgId);
    // Nothing to report yet — DON'T claim the day, so a later tick (once a
    // lead crosses the staleness threshold / a booking nears) can still send.
    if (data.counts.total === 0) return;

    // From the org's own number (Fase 2 task 2.2b), read BEFORE the day is
    // claimed: a read error throws to the caller's log without claiming, so
    // the next minute's tick tries again. An org without a number claims the
    // day and fails once (logged once a day, not every minute).
    let creds: WaCreds | null = null;
    try {
        creds = await getOrgWhatsAppCreds(orgId, supabase);
    } catch (credsError) {
        if (!(credsError instanceof WhatsAppNotConfiguredError)) throw credsError;
    }

    // Claim atomically; only the winning tick proceeds to send.
    if (!(await claimToday(supabase, orgId, today))) return;
    if (!creds) throw new WhatsAppNotConfiguredError();

    const dateLabel = now.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
    });

    // One send per recipient. A failed send is logged and the next recipient
    // still gets theirs; the day stays claimed, so nobody gets it twice.
    for (const to of settings.to) {
        try {
            await sendTemplateMessage(creds, {
                to,
                templateName: settings.template,
                language: settings.lang,
                variables: [dateLabel, String(data.counts.leads), String(data.counts.bookings)],
            });
            whatsappLogger.info(
                `Follow-up digest sent to ${to}: ${data.counts.leads} leads, ${data.counts.bookings} bookings`
            );
        } catch (err) {
            whatsappLogger.error('Follow-up digest failed', err);
        }
    }
}
