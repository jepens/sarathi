import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { processQueue } from '@/lib/whatsapp/queue-db';
import { maybeSendFollowupDigest } from '@/lib/followup/digest';
import { maybeSendAiFollowups } from '@/lib/followup/ai-followup';
import { whatsappLogger } from '@/lib/utils/logger';
import { maybeSendOpsAlerts, maybeSendOpsDailySummary } from '@/lib/ops/alerts';
import { markQueueTickOk } from '@/lib/ops/heartbeat';

/**
 * Queue worker endpoint
 * Call this from a cron job (e.g., Vercel Cron, GitHub Actions)
 * 
 * Example cron: Every minute
 * curl https://your-app.com/api/queue/process
 */

export async function GET(request: Request) {
    try {
        const authHeader = request.headers.get('authorization');
        const cronSecret = process.env.CRON_SECRET;

        // This endpoint drains the queue (sends WhatsApp replies) and triggers
        // the follow-up digest, so it must be authenticated in production. When
        // CRON_SECRET is unset it would be OPEN to anyone — refuse rather than
        // run unprotected. Local dev stays frictionless (no secret required).
        if (!cronSecret) {
            if (process.env.NODE_ENV === 'production') {
                whatsappLogger.error('CRON_SECRET is not set in production — refusing to run the unauthenticated queue endpoint');
                return new NextResponse('Server misconfigured: CRON_SECRET required', { status: 503 });
            }
        } else if (authHeader !== `Bearer ${cronSecret}`) {
            whatsappLogger.warn('Unauthorized queue process attempt');
            return new NextResponse('Unauthorized', { status: 401 });
        }

        // The queue, the digest, the follow-ups and the alerts all need the
        // service role. There used to be a fallback to the anon key: every call
        // then failed quietly under RLS while this endpoint still answered 200
        // (audit 2026-12-11, KUA-102). Refuse loudly instead.
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!serviceKey) {
            whatsappLogger.error('SUPABASE_SERVICE_ROLE_KEY is not set — the queue cannot run');
            return new NextResponse('Server misconfigured: SUPABASE_SERVICE_ROLE_KEY required', { status: 503 });
        }

        whatsappLogger.info('Queue processing started');

        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey);

        // A claim that fails stops every org's replies. It no longer counts as
        // a healthy tick, so /api/ready turns 503 within minutes and the
        // outside uptime monitor alerts the team; the cron's `curl -f` also
        // logs the 503. The digest, follow-ups and alerts below still run.
        let claimFailed = false;
        try {
            await processQueue(supabase);
            markQueueTickOk();
            whatsappLogger.info('Queue processing completed');
        } catch (claimError) {
            claimFailed = true;
            whatsappLogger.error('Queue claim failed: no conversation can be answered', claimError);
        }

        // Piggyback the daily follow-up digest on this every-minute cron. It
        // self-guards per org (at most once a day after the org's hour, only for
        // orgs with the digest feature on and recipients set). Never let it
        // break the queue.
        try {
            await maybeSendFollowupDigest(supabase);
        } catch (digestError) {
            whatsappLogger.error('Follow-up digest check failed', digestError);
        }

        // AI follow-ups of the orgs with the ai_followups feature on (D41):
        // each step claimed once, at most a few per tick. Never let it break
        // the queue.
        try {
            await maybeSendAiFollowups(supabase);
        } catch (followupError) {
            whatsappLogger.error('AI follow-up check failed', followupError);
        }

        // Team alerts (tracker 3.5): first turn queue jobs the database itself
        // gave up on into events, then at most one email per kind and org per
        // hour, and the daily summary. Never let it break the queue.
        try {
            const { data: staleJobs, error: staleError } = await supabase.rpc('report_stale_queue_failures');
            if (staleError) whatsappLogger.error('Reporting stale queue failures failed', { code: staleError.code });
            else if (staleJobs) whatsappLogger.warn(`Queue jobs failed by the stale-job reclaim: ${staleJobs}`);
            const alert = await maybeSendOpsAlerts(supabase);
            if (alert.sent) whatsappLogger.info(`Ops alert emailed: ${alert.kinds.join(', ')}`);
            const daily = await maybeSendOpsDailySummary(supabase);
            if (daily.sent) whatsappLogger.info('Ops daily summary emailed');
        } catch (alertError) {
            whatsappLogger.error('Ops alert check failed', alertError);
        }

        // Prune old completed/failed queue rows (and stale rate-limit rows) so
        // the table and the wamid idempotency indexes don't grow unbounded.
        // Guarded to ~once/hour (this endpoint runs every minute); never let it
        // break the queue. Pruning cannot reopen the dedup window: since 0072
        // the webhook's redelivery gate is the stored message row
        // (wa_ingest_inbound), which is never pruned; the queue's own wamid
        // index only backs it up.
        if (new Date().getMinutes() === 0) {
            try {
                await supabase.rpc('cleanup_old_queue_entries');
                await supabase.rpc('cleanup_old_rate_limits');
                await supabase.rpc('cleanup_old_ops_events');
                await supabase.rpc('cleanup_old_usage_counters');
                whatsappLogger.info('Hourly queue/rate-limit cleanup done');
            } catch (cleanupError) {
                whatsappLogger.error('Queue cleanup failed', cleanupError);
            }
        }

        if (claimFailed) {
            return NextResponse.json({ success: false, error: 'Queue claim failed' }, { status: 503 });
        }
        return NextResponse.json({ success: true, message: 'Queue processed' });

    } catch (error) {
        whatsappLogger.error('Queue processing failed', error);
        return NextResponse.json(
            { success: false, error: 'Queue processing failed' },
            { status: 500 }
        );
    }
}
