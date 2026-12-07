import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { generateRAGResponse, type ChatMessage } from '@/lib/ai/rag';
import { describeErrorForOps, isWhatsAppTokenError, recordOpsEvent } from '@/lib/ops/events';
import { consumeOrgQuota } from '@/lib/quota/org-quota';
import { listOrgsWithFeature, type OrgFeatureConfig } from '@/lib/settings/org-features';
import { whatsappLogger } from '@/lib/utils/logger';
import { sendWhatsAppMessage } from '@/lib/whatsapp/client';
import { getOrgWhatsAppCreds, type WaCreds } from '@/lib/whatsapp/credentials';
import { logSystemMessage } from '@/lib/whatsapp/history';
import { HANDOFF_MANUAL_MODE_NOTICE } from '@/lib/whatsapp/queue-db';
import { resolveSendTarget } from '@/lib/whatsapp/recipient';

// AI follow-ups, per org with the `ai_followups` feature on (org_features,
// D40/D41; design docs/ORG_FEATURES_DESIGN.md, appendix F). When a lead has
// not answered the AI's last reply, the AI writes up to 2 short messages from
// the team's prompt of each step, `delay_min` after that reply (cumulative),
// only inside Meta's 24-hour window (less a 10-minute margin) and, with
// `send_hours`, only in those WIB hours (D45; 08.00–20.00 when left out, any
// hour only when set to null): a step due outside them waits for the next
// opening, or is skipped when that falls after the window.
// Triggered by the every-minute queue cron (/api/queue/process).
//
// A sequence belongs to one AI reply (the anchor: the latest assistant row
// with metadata.source 'ai' after the chat's last inbound message) and stops
// as soon as anything else follows it: a customer message, or an operator's
// text, media or template, or the Flow confirmation (assistant rows without a
// source). Each step is claimed once, before anything is generated or sent,
// with a system note under a synthetic wamid: the unique index
// (org_id, wa_message_id, role) turns the claim of an overlapping tick into
// 'duplicate', so a step goes out at most once. A claimed step is never
// retried: a refusal, an error or a crash after the claim leaves it unsent,
// with a note for the operators.

type FollowupConfig = OrgFeatureConfig<'ai_followups'>;
type FollowupStep = NonNullable<FollowupConfig['steps']>[number];

/** At most this many steps reach the model per tick, across all orgs. */
const MAX_PER_TICK = 5;
const CANDIDATE_LIMIT = 200;
/** The rows after the last inbound message read to find the anchor. */
const ROWS_AFTER_INBOUND = 50;
/** The conversation rows the model sees, as the queue reads them (queue-db.ts). */
const HISTORY_ROWS = 30;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Meta's customer service window less a margin for a slow tick and send. */
const WINDOW_MS = DAY_MS - 10 * MINUTE_MS;
/** WIB is UTC+7, without daylight saving. */
const WIB_OFFSET_MS = 7 * HOUR_MS;
/** D45: the send hours when an org's config leaves `send_hours` out. */
const DEFAULT_SEND_HOURS = { start: 8, end: 20 };
const OPEN_STAGES = ['new', 'qualifying', 'quoted', 'scheduled'];
/**
 * The model's answer when a follow-up does not fit (rag.ts, follow-up frame),
 * also quoted, in markdown or with a reason after it: never sent.
 */
const SKIP_RE = /^\W*skip\b/i;

interface Chat {
    phone_number: string;
    last_inbound_at: string;
}

interface Row {
    id: string;
    role: string;
    wa_message_id: string | null;
    metadata: unknown;
    created_at: string;
}

interface OrgRun {
    supabase: SupabaseClient;
    orgId: string;
    config: FollowupConfig;
    steps: FollowupStep[];
    /** The org's own number, read once per tick when a step is due. */
    creds: () => Promise<WaCreds>;
    now: number;
    /** Steps that may still reach the model this tick (shared by every org). */
    budget: { left: number };
}

export async function maybeSendAiFollowups(supabase: SupabaseClient): Promise<void> {
    const budget = { left: MAX_PER_TICK };
    // Each org on its own: one org's failure never stops another org's follow-ups.
    for (const { orgId, config } of await listOrgsWithFeature('ai_followups')) {
        if (budget.left <= 0) return;
        try {
            await runOrg(supabase, orgId, config, budget);
        } catch (err) {
            whatsappLogger.error('AI follow-ups failed', err);
        }
    }
}

async function runOrg(
    supabase: SupabaseClient,
    orgId: string,
    config: FollowupConfig,
    budget: { left: number },
): Promise<void> {
    const steps = config.steps ?? [];
    if (steps.length === 0) return; // no steps: nothing to send

    // Leads whose AI may still write, with a customer message in the last
    // 24 hours; the oldest first, as they are nearest the end of the window.
    const now = Date.now();
    const { data, error } = await supabase
        .from('whatsapp_chats')
        .select('phone_number, last_inbound_at')
        .eq('org_id', orgId)
        .eq('ai_enabled', true)
        .eq('contact_type', 'lead')
        .or(`lead_stage.is.null,lead_stage.in.(${OPEN_STAGES.join(',')})`)
        .gt('last_inbound_at', new Date(now - DAY_MS).toISOString())
        .order('last_inbound_at', { ascending: true })
        .limit(CANDIDATE_LIMIT);
    if (error) throw error;
    const chats = (data ?? []) as Chat[];
    if (chats.length === 0) return;

    let creds: Promise<WaCreds> | null = null;
    const run: OrgRun = {
        supabase,
        orgId,
        config,
        steps,
        creds: () => (creds ??= getOrgWhatsAppCreds(orgId, supabase)),
        now,
        budget,
    };

    // Each chat on its own: one chat's failure never stops the next.
    for (const chat of chats) {
        if (budget.left <= 0) return;
        try {
            await runChat(run, chat);
        } catch (err) {
            whatsappLogger.error('AI follow-up check of a chat failed', err);
        }
    }
}

async function runChat(run: OrgRun, chat: Chat): Promise<void> {
    const { supabase, orgId, steps, config } = run;
    const phone = chat.phone_number;

    // The rows after the last inbound message, newest first, without
    // messages to another number of the WABA and placeholders of messages
    // the webhook could not process (as the queue's history, queue-db.ts).
    const { data, error } = await supabase
        .from('whatsapp_messages')
        .select('id, role, wa_message_id, metadata, created_at')
        .eq('org_id', orgId)
        .eq('phone_number', phone)
        .gt('created_at', chat.last_inbound_at)
        .is('metadata->>other_number', null)
        .is('metadata->>unprocessable', null)
        .order('created_at', { ascending: false })
        .limit(ROWS_AFTER_INBOUND);
    if (error) throw error;
    const sequence = findAnchor((data ?? []) as Row[]);
    if (!sequence) return;
    const { anchor, after } = sequence;

    // The next step: the first one this anchor has no claim (or follow-up) for.
    const claimKey = claimPrefix(orgId, phone, anchor);
    const decided = (n: number) =>
        after.find(
            (row) =>
                (row.role === 'system' && row.wa_message_id === `${claimKey}.${n}`) ||
                (row.role === 'assistant' && metaField(row.metadata, 'step') === n),
        );
    let n = 1;
    while (n <= steps.length && decided(n)) n++;
    if (n > steps.length) return; // every step decided
    const step = steps[n - 1];

    // Due delay_min after the anchor (cumulative), and never sooner after the
    // previous step than the gap between their delays, unless that gap would
    // push this step past the window: a previous step that went late
    // (deferred to the send hours) does not pull this one onto it.
    const cutoff = Date.parse(chat.last_inbound_at) + WINDOW_MS;
    const sendHours = config.send_hours === undefined ? DEFAULT_SEND_HOURS : config.send_hours;
    const windowAt = (t: number) => (sendHours ? nextSendTime(t, sendHours) : t);
    let due = Date.parse(anchor.created_at) + step.delay_min * MINUTE_MS;
    const previous = n > 1 ? decided(n - 1) : undefined;
    if (previous) {
        const gapped = Math.max(due, Date.parse(previous.created_at) + (step.delay_min - steps[n - 2].delay_min) * MINUTE_MS);
        if (windowAt(gapped) <= cutoff) due = gapped;
    }
    // The send hours and the window hold for the moment it would go out, not
    // only for the due time: a late tick (missed minutes, the per-tick limit)
    // waits for the next opening or skips, never sends outside them.
    const earliest = Math.max(due, run.now);
    const sendAt = windowAt(earliest);
    const claimId = `${claimKey}.${n}`;

    if (sendAt > cutoff) {
        // Decided once: the skip note is the step's claim.
        const reason = earliest > cutoff ? 'di luar jendela 24 jam WhatsApp' : 'di luar jam kirim dan jendela 24 jam WhatsApp';
        await logSystemMessage(orgId, phone, `Follow-up AI ke-${n} dilewati: ${reason}.`, { touchChat: false, waMessageId: claimId });
        return;
    }
    if (run.now < sendAt) return; // not yet
    if (run.budget.left <= 0) return;

    // From the org's own number, read before the claim: an org without one
    // (or a read error) claims and sends nothing (thrown to the chat's log).
    const creds = await run.creds();

    // The claim: 'duplicate' means an overlapping tick has this step, and
    // 'failed' that it is not claimed (the next tick tries again); either
    // way nothing is generated or sent here.
    const claim = await logSystemMessage(orgId, phone, `Follow-up AI ke-${n} diproses.`, {
        touchChat: false,
        waMessageId: claimId,
    });
    if (claim.status !== 'stored') return;
    run.budget.left--;
    await sendStep(run, creds, chat, n, step);
}

/** One claimed step: quota, the message, a last check, the send. Never retried. */
async function sendStep(run: OrgRun, creds: WaCreds, chat: Chat, n: number, step: FollowupStep): Promise<void> {
    const { supabase, orgId } = run;
    const phone = chat.phone_number;
    // Notes for the operators; the chat stays as answered as it was.
    const note = (text: string) => logSystemMessage(orgId, phone, `Follow-up AI ke-${n} ${text}`, { touchChat: false });

    const quota = await consumeOrgQuota(supabase, orgId, 'ai_reply_day');
    if (!quota.allowed) {
        await note(`tidak dikirim: batas ${quota.limit} balasan AI per hari untuk organisasi ini sudah tercapai.`);
        return;
    }

    // The conversation as the queue gives it to the model, searched by the
    // customer's last message (none: no search), with the team's prompt.
    let text: string;
    try {
        const history = await readHistory(supabase, orgId, phone);
        const lastCustomerMessage = [...history].reverse().find((m) => m.role === 'user')?.content ?? '';
        const ai = await generateRAGResponse(lastCustomerMessage, history, phone, {
            orgId,
            followupInstruction: step.prompt,
        });
        text = ai.message.trim();
    } catch (err) {
        whatsappLogger.error('AI follow-up could not be written', err);
        await note('tidak dikirim: AI gagal membuat pesannya.');
        return;
    }
    if (!text || SKIP_RE.test(text)) {
        await note('tidak dikirim: AI menilai follow-up tidak cocok untuk percakapan ini.');
        return;
    }

    // The customer may have written, or an operator taken over, meanwhile.
    const abort = await recheck(run, chat);
    if (abort) {
        await note(`dibatalkan: ${abort}.`);
        return;
    }

    let waMessageId: string | null;
    try {
        const target = await resolveSendTarget(supabase, orgId, phone);
        ({ waMessageId } = await sendWhatsAppMessage(creds, target, text));
    } catch (err) {
        whatsappLogger.error('AI follow-up could not be sent', err);
        // Team alert (3.5): an invalid or expired token stops every message.
        if (isWhatsAppTokenError(err)) {
            await recordOpsEvent(supabase, 'whatsapp_token_invalid', { orgId, detail: 'saat mengirim follow-up AI' });
        }
        await note(`gagal dikirim (${describeErrorForOps(err)}).`);
        return;
    }

    // Best-effort writes, as after the queue's replies: log, never resend.
    try {
        const at = new Date().toISOString();
        const { error: chatError } = await supabase.from('whatsapp_chats').upsert(
            { org_id: orgId, phone_number: phone, last_message: text, last_message_at: at, updated_at: at },
            { onConflict: 'org_id,phone_number' },
        );
        if (chatError) whatsappLogger.error('Chat summary write failed after an AI follow-up (NOT resending)', chatError);
        const { error: rowError } = await supabase.from('whatsapp_messages').insert({
            org_id: orgId,
            phone_number: phone,
            role: 'assistant',
            content: text,
            wa_message_id: waMessageId,
            status: 'sent',
            status_updated_at: at,
            metadata: { source: 'ai_followup', step: n },
        });
        if (rowError) whatsappLogger.error('AI follow-up history write failed (NOT resending)', rowError);
    } catch (err) {
        whatsappLogger.error('History write failed after an AI follow-up (NOT resending)', err);
    }

    // Handoff after the last step, once it was sent (queue-db.ts pattern).
    if (n === run.steps.length && run.config.handoff_after_last) {
        try {
            const { error: offError } = await supabase
                .from('whatsapp_chats')
                .update({ ai_enabled: false, updated_at: new Date().toISOString() })
                .eq('org_id', orgId)
                .eq('phone_number', phone);
            if (offError) throw offError;
            await logSystemMessage(orgId, phone, HANDOFF_MANUAL_MODE_NOTICE);
        } catch (err) {
            whatsappLogger.error('Failed to switch AI off after the last AI follow-up (message already sent)', err);
        }
    }
}

/**
 * The anchor (the latest AI reply) and the rows after it, from the rows after
 * the last inbound message, newest first. Null when no sequence runs: no AI
 * reply after the last inbound (the AI never answered it), or a customer
 * message or an assistant row other than a follow-up after it.
 */
function findAnchor(rows: Row[]): { anchor: Row; after: Row[] } | null {
    const after: Row[] = [];
    for (const row of rows) {
        if (row.role === 'user') return null;
        if (row.role === 'assistant') {
            const source = metaField(row.metadata, 'source');
            if (source === 'ai') return { anchor: row, after };
            if (source !== 'ai_followup') return null;
        }
        after.push(row);
    }
    return null;
}

function metaField(metadata: unknown, key: string): unknown {
    return metadata !== null && typeof metadata === 'object' ? (metadata as Record<string, unknown>)[key] : undefined;
}

/**
 * The synthetic wamid of the anchor's claims without the step: 'syn.aifu.'
 * and 24 hex of sha256(org|phone|anchor), where the anchor is its wamid, or
 * its row id when it was stored without one. Step n's claim adds '.n'.
 */
function claimPrefix(orgId: string, phone: string, anchor: Row): string {
    const key = anchor.wa_message_id ?? anchor.id;
    return `syn.aifu.${createHash('sha256').update(`${orgId}|${phone}|${key}`).digest('hex').slice(0, 24)}`;
}

/** The first moment at or after `at` within the WIB send hours (start <= hour < end). */
function nextSendTime(at: number, hours: { start: number; end: number }): number {
    const wib = at + WIB_OFFSET_MS;
    const midnight = wib - (wib % DAY_MS);
    const hour = (wib - midnight) / HOUR_MS;
    if (hour >= hours.start && hour < hours.end) return at;
    return midnight + hours.start * HOUR_MS + (hour >= hours.end ? DAY_MS : 0) - WIB_OFFSET_MS;
}

/** Why the step must not go out now (the check right before sending), or null. */
async function recheck(run: OrgRun, chat: Chat): Promise<string | null> {
    const { supabase, orgId } = run;
    const { data: current, error } = await supabase
        .from('whatsapp_chats')
        .select('ai_enabled, last_inbound_at')
        .eq('org_id', orgId)
        .eq('phone_number', chat.phone_number)
        .maybeSingle();
    if (error || !current) return 'status chat tidak terbaca';
    if (current.ai_enabled !== true) return 'AI dimatikan untuk chat ini';
    if (current.last_inbound_at !== chat.last_inbound_at) return 'pelanggan mengirim pesan baru';
    const { data: jobs, error: jobsError } = await supabase
        .from('message_queue')
        .select('id')
        .eq('org_id', orgId)
        .eq('phone_number', chat.phone_number)
        .in('status', ['pending', 'processing']);
    if (jobsError) return 'antrean pesan tidak terbaca';
    if ((jobs ?? []).length > 0) return 'pesan pelanggan sedang diproses AI';
    return null;
}

/** The conversation turns the model sees, oldest first, as the queue reads them. */
async function readHistory(supabase: SupabaseClient, orgId: string, phone: string): Promise<ChatMessage[]> {
    const { data, error } = await supabase
        .from('whatsapp_messages')
        .select('role, content')
        .eq('org_id', orgId)
        .eq('phone_number', phone)
        .is('metadata->>other_number', null)
        .is('metadata->>unprocessable', null)
        .order('created_at', { ascending: false })
        .limit(HISTORY_ROWS);
    if (error) throw error;
    return ((data ?? []) as Array<{ role: string; content: string | null }>)
        .reverse()
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && !!m.content?.trim())
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content as string }));
}
