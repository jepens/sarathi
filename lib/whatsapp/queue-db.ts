import { createClient } from '@/lib/supabase/server';
import { sendWhatsAppMessage } from './client';
import { resolveSendTarget } from './recipient';
import { getOrgWhatsAppCreds, WhatsAppNotConfiguredError, type WaCreds } from './credentials';
import { generateRAGResponse } from '@/lib/ai/rag';
import { MAX_OFF_TOPIC_REPLIES } from '@/lib/ai/guardrails';
import { whatsappLogger } from '@/lib/utils/logger';
import { logSystemMessage } from '@/lib/whatsapp/history';
import { describeErrorForOps, isWhatsAppTokenError, recordOpsEvent } from '@/lib/ops/events';
import { consumeOrgQuota } from '@/lib/quota/org-quota';
import { isOtherNumberRow } from '@/lib/whatsapp/other-number';
import { teamQuestionMetadata, teamQuestionNotice } from '@/lib/whatsapp/team-question';

import { SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase-based message queue
 * Works across multiple instances
 */

export interface QueueJob {
    id: string;
    org_id: string;
    phone_number: string;
    message_text: string;
    status: 'pending' | 'processing' | 'completed' | 'failed';
    retries: number;
    max_retries: number;
    error_message?: string;
    wa_message_id?: string | null;
    /** Counted against the org's daily AI quota already (tracker 3.4, 0071). */
    ai_quota_counted?: boolean;
    created_at: string;
}

// Debounce window: how long to wait for the customer to finish a burst of
// messages before the bot answers. Humans fire several short WhatsApp messages
// in a row; without this, each fragment triggers its own AI reply (the
// "double chat" bug). Configurable via env (default 60s), clamped so a typo
// can't set it to hours or to a negative value.
export function getDebounceSeconds(): number {
    const raw = Number.parseInt(process.env.WHATSAPP_DEBOUNCE_SECONDS ?? '', 10);
    if (!Number.isFinite(raw)) return 60;
    return Math.min(Math.max(raw, 0), 300);
}

const nowIso = (): string => new Date().toISOString();

/**
 * Whether a stored whatsapp_messages row is a placeholder the webhook wrote
 * for a message it could not process (metadata.unprocessable = its type).
 */
function isUnprocessableRow(metadata: unknown): boolean {
    return (
        metadata !== null &&
        typeof metadata === 'object' &&
        (metadata as Record<string, unknown>).unprocessable !== undefined &&
        (metadata as Record<string, unknown>).unprocessable !== null
    );
}

// Operator-facing note logged when a handoff switches the chat to manual mode.
export const HANDOFF_MANUAL_MODE_NOTICE =
    'Handoff ke tim: balasan otomatis AI dimatikan untuk chat ini. Balas customer secara manual, atau nyalakan lagi lewat switch "AI aktif".';

// Operator-facing note logged for a question the AI passed to the team
// (ask_team). Its text and the mark on its row: team-question.ts.
export { teamQuestionNotice };

// Operator-facing notes of the off-topic rule (owner decision 2026-12-08): a
// contact whose messages are not about the business leaves the leads, and
// comes back with its first message that is.
export const NOT_A_PROSPECT_NOTICE = `AI menandai kontak ini "Lainnya" (bukan prospek): ${MAX_OFF_TOPIC_REPLIES} pesan berturut-turut darinya tidak berkaitan dengan layanan. Kontak tidak masuk Leads, laporan dan follow-up, dan AI tidak membalas pesan seperti itu lagi sampai ada pesan tentang layanan. Bila keliru, ubah tipe kontak di halaman Kontak.`;
export const BACK_TO_LEAD_NOTICE = 'Pesan terbaru kontak ini sudah tentang layanan: AI mengembalikan tipenya menjadi Lead.';

/**
 * How many of the AI's latest replies in a row answered a message that was not
 * about the business (metadata.off_topic on the reply row). `rows` are the
 * chat's messages, newest first; only the AI's own replies count.
 */
export function offTopicStreak(rows: ReadonlyArray<{ role: string; metadata?: unknown }>): number {
    let streak = 0;
    for (const row of rows) {
        const meta = row.metadata !== null && typeof row.metadata === 'object' ? (row.metadata as Record<string, unknown>) : {};
        if (row.role !== 'assistant' || meta.source !== 'ai') continue;
        if (meta.off_topic !== true) break;
        streak++;
    }
    return streak;
}

// Operator-facing note logged when the org has no WhatsApp number to reply from.
export const WHATSAPP_NOT_CONFIGURED_NOTICE =
    'Pesan ini tidak dibalas AI: WhatsApp belum dikonfigurasi untuk organisasi ini (hubungi tim Qissah).';

// Operator-facing note logged when the org's daily AI quota stops a reply.
export function aiQuotaReachedNotice(limit: number): string {
    return `Batas ${limit} balasan AI per hari untuk organisasi ini sudah tercapai, jadi pesan ini tidak dibalas AI. Balas customer secara manual; AI membalas lagi mulai pukul 00.00 WIB.`;
}

/**
 * The queue could not be claimed at all (database down, a broken migration of
 * claim_queue_jobs, a wrong key): no conversation of any org can be answered.
 * Thrown on, unlike the failure of one conversation, so the cron endpoint can
 * answer 5xx and stop counting the tick as healthy (audit 2026-12-11, KUA-102).
 */
export class QueueClaimError extends Error {
    readonly dbError: unknown;
    constructor(dbError: unknown) {
        super('claim_queue_jobs failed');
        this.name = 'QueueClaimError';
        this.dbError = dbError;
    }
}

/**
 * Process pending messages.
 *
 * Claims SETTLED conversations (debounced — see claim_queue_jobs), then
 * coalesces each conversation's queued messages into a single AI turn so a
 * burst of customer messages gets exactly one reply. Call from the inline
 * webhook drainer and/or a cron worker.
 *
 * A failed claim throws QueueClaimError (the inline drainer's runInBackground
 * logs it); any other error is logged here and swallowed, as before.
 */
export async function processQueue(client?: SupabaseClient): Promise<void> {
    try {
        // Use provided client, or create one with Service Role if available (for cron jobs), or fall back to standard createClient
        let supabase = client;
        if (!supabase) {
            if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
                const { createClient: createSupabaseClient } = await import('@supabase/supabase-js');
                supabase = createSupabaseClient(
                    process.env.NEXT_PUBLIC_SUPABASE_URL!,
                    process.env.SUPABASE_SERVICE_ROLE_KEY
                );
            } else {
                supabase = await createClient();
            }
        }

        // Atomically claim settled conversations. claim_queue_jobs also reclaims
        // jobs stranded in 'processing' by a crashed worker, and only releases a
        // conversation once its burst has settled (no new message within the
        // debounce window). Concurrent drainers (inline webhook + cron) take
        // disjoint conversations — a customer never gets a double reply.
        // p_stale_seconds is deliberately well above the worst-case job latency
        // (AI generation + send). A merely SLOW job must not be reclaimed
        // mid-flight by a concurrent drainer — that would re-answer a burst whose
        // reply is already on its way. Reclaim only exists to recover genuinely
        // crashed workers (rare), so a long window is the safe trade.
        const { data: jobs, error } = await supabase.rpc('claim_queue_jobs', {
            p_limit: 10,
            p_stale_seconds: 600,
            p_debounce_seconds: getDebounceSeconds(),
        });

        if (error) throw new QueueClaimError(error);
        if (!jobs || jobs.length === 0) return;

        // Group the claimed rows by conversation so a burst becomes ONE reply.
        const groups = new Map<string, QueueJob[]>();
        for (const job of jobs as QueueJob[]) {
            const key = `${job.org_id}::${job.phone_number}`;
            const bucket = groups.get(key);
            if (bucket) bucket.push(job);
            else groups.set(key, [job]);
        }

        whatsappLogger.info(`Processing ${jobs.length} message(s) across ${groups.size} conversation(s)`);

        for (const group of groups.values()) {
            // Stable chronological order so the coalesced turn reads correctly.
            // Tie-break on id so same-millisecond messages keep a deterministic
            // order instead of reshuffling between runs.
            group.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
            await processConversation(group, supabase);
        }

    } catch (error) {
        whatsappLogger.error('Queue processing error', error);
        if (error instanceof QueueClaimError) throw error;
    }
}

/**
 * Mark a set of queue jobs as completed in one statement. `note` (kept in
 * error_message) says why jobs were closed without a reply.
 */
async function markJobsCompleted(supabase: SupabaseClient, ids: string[], note?: string): Promise<unknown> {
    const { error } = await supabase
        .from('message_queue')
        .update({ status: 'completed', processed_at: nowIso(), updated_at: nowIso(), ...(note ? { error_message: note } : {}) })
        .in('id', ids);
    return error ?? null;
}

/**
 * Process all queued messages for ONE conversation as a single AI turn.
 *
 * `jobs` are the pending rows for one (org_id, phone_number), already sorted by
 * created_at. They are coalesced into one prompt and answered with one message.
 */
async function processConversation(jobs: QueueJob[], supabase: SupabaseClient): Promise<void> {
    const { org_id: orgId, phone_number: phoneNumber } = jobs[0];
    const ids = jobs.map((j) => j.id);

    // The credentials of the org's own number (Fase 2 task 2.2b), set below
    // before the quota is counted and the model called; the catch block's
    // fallback message uses them too (none if they were never resolved).
    let creds: WaCreds | null = null;
    try {
        whatsappLogger.info(`Processing ${jobs.length} message(s) for ${phoneNumber}`);

        // Respect the per-chat AI switch. The webhook already skips enqueue when
        // ai_enabled = false, but re-check here so ANY processQueue trigger
        // (incl. the /api/queue/process drainer) honours a takeover that
        // happened between enqueue and processing.
        const { data: chatRow } = await supabase
            .from('whatsapp_chats')
            .select('ai_enabled, contact_type, contact_type_locked, lead_stage')
            .eq('org_id', orgId)
            .eq('phone_number', phoneNumber)
            .maybeSingle();
        if (chatRow?.ai_enabled === false) {
            const closeError = await markJobsCompleted(supabase, ids);
            if (closeError) whatsappLogger.error(`Closing the jobs of ${phoneNumber} in manual mode failed`, closeError);
            whatsappLogger.info(`Conversation ${phoneNumber} skipped — AI disabled (manual mode)`);
            return;
        }

        // An org without a WhatsApp number of its own gets no reply from any
        // other number: its jobs fail at once, without retries (they cannot
        // succeed), with a note for the operators and a team alert of its own
        // (no attempt was made). A read error is thrown to the catch block and
        // retried like any failure.
        try {
            creds = await getOrgWhatsAppCreds(orgId, supabase);
        } catch (credsError) {
            if (!(credsError instanceof WhatsAppNotConfiguredError)) throw credsError;
            const { error: failError } = await supabase
                .from('message_queue')
                .update({ status: 'failed', error_message: 'whatsapp_not_configured', processed_at: nowIso(), updated_at: nowIso() })
                .in('id', ids);
            if (failError) whatsappLogger.error(`Failing the jobs of ${phoneNumber} (WhatsApp not configured) failed`, failError);
            whatsappLogger.error(`Conversation ${phoneNumber} not answered — the org has no WhatsApp number configured`);
            await recordOpsEvent(supabase, 'whatsapp_not_configured', {
                orgId,
                detail: `${jobs.length} pesan tanpa balasan AI: WhatsApp belum dikonfigurasi untuk org ini`,
            });
            // The customer still needs a reply: the note must not mark the chat answered.
            await logSystemMessage(orgId, phoneNumber, WHATSAPP_NOT_CONFIGURED_NOTICE, { touchChat: false });
            return;
        }

        // Org quota (tracker 3.4, migration 0071): at most N AI replies a day
        // per org, 00:00 to 00:00 WIB. A burst is counted when it holds a job
        // not counted before (message_queue.ai_quota_counted): its first
        // attempt, a message that joined it after a failure, or a burst a
        // crashed worker claimed but never counted. A plain retry of a counted
        // burst is not counted again, so an outage does not use up the day's
        // quota (one unit can then cost up to max_retries model calls). Over the
        // limit the burst gets no AI reply (hard stop, owner decision
        // 2026-10-18): the jobs are closed with the reason, the chat shows a note
        // for the operators, and the team is alerted on the first refusal after
        // a call that was let through (once a day, and again when a raised limit
        // is reached).
        const uncounted = jobs.filter((j) => !j.ai_quota_counted);
        const quota = uncounted.length > 0 ? await consumeOrgQuota(supabase, orgId, 'ai_reply_day') : null;
        if (quota && !quota.allowed) {
            const closeError = await markJobsCompleted(supabase, ids, 'quota: ai_reply_day');
            if (closeError) whatsappLogger.error(`Closing the jobs of ${phoneNumber} over the daily AI quota failed`, closeError);
            // The customer still needs a reply: the note must not mark the chat answered.
            await logSystemMessage(orgId, phoneNumber, aiQuotaReachedNotice(quota.limit), { touchChat: false });
            whatsappLogger.warn(`Conversation ${phoneNumber} not answered — daily AI quota of the org reached (${quota.limit})`);
            return;
        }
        if (quota) {
            // Counted: a retry, a reclaim or a later burst with these jobs does
            // not count them again. Best-effort: a failure only means they may
            // be counted once more.
            const { error: countedError } = await supabase
                .from('message_queue')
                .update({ ai_quota_counted: true })
                .in('id', uncounted.map((j) => j.id));
            if (countedError) whatsappLogger.error(`Marking the jobs of ${phoneNumber} as counted failed`, countedError);
        }

        // Coalesce the burst into one user turn, preserving order.
        const combinedMessage = jobs.map((j) => j.message_text).join('\n').trim();

        // Fetch recent conversation history (last 30 messages). generateRAGResponse
        // keeps the last 12 verbatim and summarises anything older, so a deeper
        // fetch here gives long WhatsApp threads real memory.
        const { data: historyData } = await supabase
            .from('whatsapp_messages')
            .select('role, content, wa_message_id, metadata')
            .eq('org_id', orgId)
            .eq('phone_number', phoneNumber)
            // Not messages to another number of the WABA, nor placeholders of
            // messages the webhook could not process (below), so they do not
            // take the 30 places either.
            .is('metadata->>other_number', null)
            .is('metadata->>unprocessable', null)
            .order('created_at', { ascending: false })
            .limit(30);

        // Chronological order (oldest first), conversational turns ONLY. System
        // rows (logSystemMessage writes role='system': rate-limit warnings,
        // contact-share notes, error audit) are operator text, not conversation —
        // they must never enter the model context, and if left in they would also
        // block the burst-trim below (a trailing 'system' row stops the loop, so
        // the burst would be fed to the model twice).
        // Empty rows (a photo or voice note without a caption) carry nothing for
        // the model and are skipped, and so are messages the customer sent to
        // another number of the WABA (kept for the operators by
        // WHATSAPP_OTHER_NUMBER_EVENTS=process): not this number's conversation;
        // and placeholders the webhook stored for a message it could not
        // process (metadata.unprocessable): a note for the operators, not
        // something the customer wrote.
        const chrono = ((historyData || []) as { role: string; content: string; wa_message_id: string | null; metadata?: unknown }[])
            .reverse()
            .filter(
                (msg) =>
                    (msg.role === 'user' || msg.role === 'assistant') &&
                    !!msg.content?.trim() &&
                    !isOtherNumberRow(msg.metadata) &&
                    !isUnprocessableRow(msg.metadata),
            );
        // The inbound burst is already stored in whatsapp_messages and is fed
        // to the model as combinedMessage, so it must not be in the history
        // too. When every job knows its wamid, drop exactly those rows and cut
        // the history at the first customer message after them (a later turn:
        // the next burst, and any reply to it): an earlier unanswered message
        // (one the org's minute quota kept from the AI, tracker 3.4, or one sent
        // in manual mode) stays in as context, and so does a reply stored after
        // the burst but before that next turn (an operator answering from the
        // dashboard meanwhile, or the AI's reply to the previous burst), so the
        // AI sees it. It does come before the burst in the prompt, the only
        // place generateRAGResponse takes it. Otherwise drop the trailing run
        // of UNANSWERED user messages, which is this burst, since the bot
        // hasn't replied yet.
        const burstWamids = new Set(jobs.map((j) => j.wa_message_id).filter((w): w is string => !!w));
        const inBurst = (msg: { role: string; wa_message_id: string | null }) =>
            msg.role === 'user' && !!msg.wa_message_id && burstWamids.has(msg.wa_message_id);
        let kept = chrono;
        if (burstWamids.size === jobs.length) {
            let last = -1;
            chrono.forEach((msg, i) => {
                if (inBurst(msg)) last = i;
            });
            const nextTurn = last >= 0 ? chrono.findIndex((msg, i) => i > last && msg.role === 'user') : -1;
            kept = (nextTurn >= 0 ? chrono.slice(0, nextTurn) : chrono).filter((msg) => !inBurst(msg));
        } else {
            let end = chrono.length;
            while (end > 0 && chrono[end - 1].role === 'user') end--;
            kept = chrono.slice(0, end);
        }
        const history = kept.map((msg) => ({ role: msg.role as 'user' | 'assistant', content: msg.content }));

        // The off-topic rule (owner decision 2026-12-08) covers a contact that
        // has not moved in the pipeline and whose type no person has set (a
        // vendor is not covered either). For such a contact, count how many of
        // the AI's latest replies in a row answered a message that was not
        // about the business. A query of its own, so the count does not depend
        // on how many messages came since. A failed read counts as none (the
        // AI answers).
        const offTopicCovered =
            chatRow?.contact_type_locked !== true &&
            chatRow?.contact_type !== 'vendor' &&
            (!chatRow?.lead_stage || chatRow.lead_stage === 'new');
        let offTopicReplies = 0;
        if (offTopicCovered) {
            const { data: lastAiReplies } = await supabase
                .from('whatsapp_messages')
                .select('role, metadata')
                .eq('org_id', orgId)
                .eq('phone_number', phoneNumber)
                .eq('role', 'assistant')
                .eq('metadata->>source', 'ai')
                .order('created_at', { ascending: false })
                .limit(MAX_OFF_TOPIC_REPLIES);
            offTopicReplies = offTopicStreak((lastAiReplies ?? []) as { role: string; metadata?: unknown }[]);
        }

        // Generate ONE AI response for the whole burst, scoped to the org.
        const aiResponse = await generateRAGResponse(combinedMessage, history, phoneNumber, {
            orgId,
            ...(offTopicCovered ? { offTopicReplies } : {}),
        });

        // Not about the business, and this contact already got its short
        // answers: no reply (owner decision 2026-12-08). The jobs are closed
        // with the reason. The customer's messages stay in the thread as
        // unanswered, where an operator can still reply by hand.
        if (aiResponse.offTopic === 'silent') {
            const closeError = await markJobsCompleted(supabase, ids, 'off_topic: no reply');
            if (closeError) whatsappLogger.error(`Closing the jobs of ${phoneNumber} without a reply (off-topic) failed`, closeError);
            whatsappLogger.info(`Conversation ${phoneNumber} not answered — off-topic after ${offTopicReplies} short replies`);
            return;
        }

        // Resolve who to SEND to: a recovered real phone (verified_phone) when we
        // have one, else the CRM key itself (a phone, or a BSUID the send layer
        // routes via `recipient`). phoneNumber stays the CRM key for all writes.
        const sendTarget = await resolveSendTarget(supabase, orgId, phoneNumber);

        // Send the reply with the org's credentials.
        const sendResult = await sendWhatsAppMessage(creds, sendTarget, aiResponse.message);

        // Mark the jobs done IMMEDIATELY after a successful send, BEFORE the
        // history writes — and guard it in its OWN try/catch. The reply is
        // already delivered, so NOTHING from here on may fall through to the
        // outer catch and re-queue the job (that would resend a duplicate). If
        // this DB write itself fails, log and swallow it: the rows stay
        // 'processing' and are reclaimed only after the wide stale window — not
        // resent now, but then answered a second time (supabase-js returns the
        // error rather than throwing it).
        const completeFailed = `Failed to mark jobs completed after sending to ${phoneNumber}: reply already sent and not resent now, but the stale-job reclaim (~10 min) answers this burst again, or fails it if this was its last attempt`;
        try {
            const completeError = await markJobsCompleted(supabase, ids);
            if (completeError) whatsappLogger.error(completeFailed, completeError);
        } catch (completeErr) {
            whatsappLogger.error(completeFailed, completeErr);
        }

        // History writes are best-effort: log on failure (returned or
        // thrown), never resend.
        try {
            const { error: chatErr } = await supabase.from('whatsapp_chats').upsert({
                org_id: orgId,
                phone_number: phoneNumber,
                last_message: aiResponse.message,
                last_message_at: nowIso(),
                updated_at: nowIso()
            }, { onConflict: 'org_id,phone_number' });
            if (chatErr) whatsappLogger.error(`Chat summary write failed after sending to ${phoneNumber} (NOT resending)`, chatErr);

            // metadata.source marks the AI's own reply: operator sends, templates
            // and the Flow confirmation are assistant rows without it, so the AI
            // follow-ups can tell where the AI last answered. metadata.off_topic
            // marks a short answer to a message that was not about the business
            // (counted by offTopicStreak).
            const { error: replyErr } = await supabase.from('whatsapp_messages').insert({
                org_id: orgId,
                phone_number: phoneNumber,
                role: 'assistant',
                content: aiResponse.message,
                wa_message_id: sendResult.waMessageId,
                status: 'sent',
                status_updated_at: nowIso(),
                metadata: { source: 'ai', ...(aiResponse.offTopic === 'reply' ? { off_topic: true } : {}) },
            });
            if (replyErr) whatsappLogger.error(`Reply history write failed after sending to ${phoneNumber} (NOT resending)`, replyErr);
        } catch (histErr) {
            whatsappLogger.error(`History write failed after sending to ${phoneNumber} (NOT resending)`, histErr);
        }

        // Questions the AI passed to the team (ask_team): a note per question
        // in the chat thread, where the operators answer. Also only now, after
        // the reply was delivered: a retried turn would note them twice. The AI
        // stays on. Best-effort (logSystemMessage reports, never throws). The
        // mark in metadata is what the Knowledge Base page lists the question by.
        for (const question of aiResponse.teamQuestions ?? []) {
            await logSystemMessage(orgId, phoneNumber, teamQuestionNotice(question), {
                metadata: teamQuestionMetadata(question),
            });
        }

        // The off-topic rule, also only after the reply was delivered and
        // best-effort. A contact that has now used up its short answers (so
        // one misjudged message changes nothing) leaves the leads ("Lainnya":
        // out of Leads, reports and follow-ups), unless a person set its type
        // or it already moved in the pipeline. It is a lead again with the
        // first message that gets a normal answer, and only after a full run
        // of short answers: with fewer, this rule never changed the type, so
        // an "other" was set elsewhere (save_lead_info) and stays. Each change
        // is noted for the operators, without marking the chat as answered or
        // not.
        const usedUpShortAnswers = aiResponse.offTopic === 'reply' && offTopicReplies + 1 >= MAX_OFF_TOPIC_REPLIES;
        if (usedUpShortAnswers || (!aiResponse.offTopic && offTopicReplies >= MAX_OFF_TOPIC_REPLIES)) {
            try {
                const toOther = usedUpShortAnswers;
                let change = supabase
                    .from('whatsapp_chats')
                    .update({ contact_type: toOther ? 'other' : 'lead', updated_at: nowIso() })
                    .eq('org_id', orgId)
                    .eq('phone_number', phoneNumber)
                    .eq('contact_type', toOther ? 'lead' : 'other')
                    .eq('contact_type_locked', false);
                if (toOther) change = change.or('lead_stage.is.null,lead_stage.eq.new');
                const { data: changed, error: typeErr } = await change.select('phone_number');
                if (typeErr) throw typeErr;
                if (changed?.length) {
                    await logSystemMessage(orgId, phoneNumber, toOther ? NOT_A_PROSPECT_NOTICE : BACK_TO_LEAD_NOTICE, { touchChat: false });
                }
            } catch (typeErr) {
                whatsappLogger.error(`Failed to update the contact type of ${phoneNumber} after an off-topic turn (reply already sent)`, typeErr);
            }
        }

        // Handoff: switch the AI off for this chat only NOW, after the handoff
        // reply was delivered. Doing it inside the tool (before the reply was
        // sent) would make a retry hit the ai_enabled=false skip above and leave
        // the customer with no answer. Best-effort like the history writes —
        // never resend. The system message tells operators the chat is now in
        // manual mode (it shows in the chat thread and the chat list).
        if (aiResponse.disableAi) {
            try {
                const { error: offErr } = await supabase
                    .from('whatsapp_chats')
                    .update({ ai_enabled: false, updated_at: nowIso() })
                    .eq('org_id', orgId)
                    .eq('phone_number', phoneNumber);
                if (offErr) throw offErr;
                await logSystemMessage(orgId, phoneNumber, HANDOFF_MANUAL_MODE_NOTICE);
            } catch (offErr) {
                whatsappLogger.error(`Failed to switch AI off after handoff for ${phoneNumber} (reply already sent)`, offErr);
            }
        }

        whatsappLogger.info(`Conversation ${phoneNumber} answered (${jobs.length} message(s) coalesced)`);

    } catch (error) {
        whatsappLogger.error(`Conversation ${phoneNumber} failed`, error);

        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        // Team alert (3.5): an invalid or expired token stops every reply.
        if (isWhatsAppTokenError(error)) {
            await recordOpsEvent(supabase, 'whatsapp_token_invalid', { orgId, detail: 'saat membalas dari antrean' });
        }
        // The send failed (mark-completed runs only after a successful send), so
        // retry the whole group, until its oldest job is out of budget: messages
        // that keep joining a failing burst must not keep it retrying (and
        // unreported) forever.
        const exhausted = jobs.some((j) => j.retries + 1 >= j.max_retries);

        if (exhausted) {
            await supabase
                .from('message_queue')
                .update({
                    status: 'failed',
                    error_message: errorMessage,
                    processed_at: nowIso(),
                    updated_at: nowIso()
                })
                .in('id', ids);

            whatsappLogger.error(`Conversation ${phoneNumber} permanently failed after ${jobs[0].max_retries} retries`);
            await recordOpsEvent(supabase, 'queue_job_failed', {
                orgId,
                detail: `${jobs.length} pesan, ${jobs[0].max_retries} percobaan: ${describeErrorForOps(error)}`,
            });
            // The customer's message still needs a human reply (only an apology
            // goes out): the note must not mark the chat answered.
            await logSystemMessage(
                orgId,
                phoneNumber,
                `Error: gagal memproses pesan setelah ${jobs[0].max_retries} percobaan. Penyebab: ${errorMessage}`,
                { touchChat: false },
            );

            // Send a single fallback message for the whole conversation, from
            // the org's own number (none when its credentials could not be read).
            if (creds) {
                try {
                    const fallbackTarget = await resolveSendTarget(supabase, orgId, phoneNumber);
                    await sendWhatsAppMessage(creds, fallbackTarget, 'Maaf, terjadi kesalahan saat memproses pesan Anda.');
                } catch (fallbackError) {
                    whatsappLogger.error('Failed to send fallback message', fallbackError);
                }
            } else {
                whatsappLogger.warn(`No fallback message to ${phoneNumber}: the org's WhatsApp credentials were never read`);
            }
        } else {
            // Re-queue the whole group for another attempt (each job keeps its
            // original created_at, so it settles immediately on the next claim).
            for (const j of jobs) {
                await supabase
                    .from('message_queue')
                    .update({
                        status: 'pending',
                        retries: j.retries + 1,
                        error_message: errorMessage,
                        updated_at: nowIso()
                    })
                    .eq('id', j.id);
            }
            whatsappLogger.info(`Conversation ${phoneNumber} re-queued (retry)`);
        }
    }
}

/**
 * Get queue statistics
 */
export async function getQueueStats() {
    try {
        const supabase = await createClient();

        const { data, error } = await supabase
            .from('message_queue')
            .select('status')
            .in('status', ['pending', 'processing']);

        if (error) throw error;

        const pending = data?.filter(j => j.status === 'pending').length || 0;
        const processing = data?.filter(j => j.status === 'processing').length || 0;

        return {
            pending,
            processing,
            total: pending + processing
        };

    } catch (error) {
        whatsappLogger.error('Failed to get queue stats', error);
        return { pending: 0, processing: 0, total: 0 };
    }
}
