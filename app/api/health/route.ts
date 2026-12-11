import { NextResponse } from 'next/server';

// Liveness only: the process is up and answers HTTP. For the container
// healthcheck in Easypanel, so a hung process is restarted. It touches no
// database on purpose: a Supabase outage must not make the orchestrator
// restart a healthy app in a loop. Whether the platform actually works is
// /api/ready (audit 2026-12-11, KUA-102).
export const dynamic = 'force-dynamic';

export function GET() {
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
