import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { evaluateReadiness, lastQueueTickOkAt } from '@/lib/ops/heartbeat';
import { whatsappLogger } from '@/lib/utils/logger';

// Readiness for the uptime monitor OUTSIDE the server (audit 2026-12-11,
// KUA-102): 200 only when the database answers, no queue job has waited too
// long, and the every-minute cron has claimed the queue recently. 503
// otherwise, with which check failed. The answer holds no data of any org.
// Not for the container healthcheck: that is /api/health.
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
    let dbOk = false;
    let oldestPendingAt: string | null = null;

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (url && serviceKey) {
        try {
            const supabase = createClient(url, serviceKey, {
                auth: { autoRefreshToken: false, persistSession: false },
            });
            const { data, error } = await supabase
                .from('message_queue')
                .select('created_at')
                .eq('status', 'pending')
                .order('created_at', { ascending: true })
                .limit(1);
            if (error) {
                whatsappLogger.error('Readiness: queue read failed', { code: error.code });
            } else {
                dbOk = true;
                oldestPendingAt = (data?.[0] as { created_at?: string } | undefined)?.created_at ?? null;
            }
        } catch (err) {
            whatsappLogger.error('Readiness: database unreachable', err);
        }
    } else {
        whatsappLogger.error('Readiness: Supabase URL or service role key is not set');
    }

    const readiness = evaluateReadiness({
        now: Date.now(),
        uptimeMs: process.uptime() * 1000,
        lastTickOkAt: lastQueueTickOkAt(),
        dbOk,
        oldestPendingAt,
    });

    return NextResponse.json(readiness, { status: readiness.ok ? 200 : 503, headers: NO_STORE });
}
