// Whether the platform is actually working, for /api/ready and the uptime
// monitor outside the server (audit 2026-12-11, KUA-102). Before this, a dead
// cron or a queue that could not be claimed raised no alarm at all: the alarms
// are sent by that same cron.
//
// The time of the last healthy cron tick lives in this process. That is exact
// for the single replica Qissah runs on; with several replicas each would only
// know its own ticks, so this would have to move to the database first.

const TICK_KEY = Symbol.for('qissah.ops.queueTickOkAt');

type TickHolder = { [TICK_KEY]?: number };

/** The cron endpoint claimed the queue without error. */
export function markQueueTickOk(now: number = Date.now()): void {
    (globalThis as TickHolder)[TICK_KEY] = now;
}

/** When the cron endpoint last claimed the queue without error, or null since this process started. */
export function lastQueueTickOkAt(): number | null {
    return (globalThis as TickHolder)[TICK_KEY] ?? null;
}

/** Test helper: forget the last tick. */
export function resetQueueTick(): void {
    delete (globalThis as TickHolder)[TICK_KEY];
}

export const READINESS_LIMITS = {
    /** The cron runs every minute; five missed ticks in a row means it stopped. */
    cronTickMaxAgeMs: 5 * 60_000,
    /** A process younger than this has not had its first tick yet. */
    startupGraceMs: 5 * 60_000,
    /**
     * A conversation is only claimed once its burst settles (no new message
     * within the debounce, up to 5 minutes), so a customer who keeps writing
     * keeps its oldest job pending for the whole burst. 30 minutes leaves room
     * for that; a dead cron or a failing claim is caught sooner by the cron
     * check anyway.
     */
    pendingMaxAgeMs: 30 * 60_000,
} as const;

export type ReadinessInput = {
    now: number;
    /** How long this process has been running. */
    uptimeMs: number;
    lastTickOkAt: number | null;
    /** The database answered the queue read. */
    dbOk: boolean;
    /** created_at of the oldest pending queue job, null when there is none. */
    oldestPendingAt: string | null;
};

export type Readiness = {
    ok: boolean;
    checks: { db: boolean; queue: boolean; cron: boolean };
};

export function evaluateReadiness(input: ReadinessInput): Readiness {
    const cron = input.lastTickOkAt !== null
        ? input.now - input.lastTickOkAt <= READINESS_LIMITS.cronTickMaxAgeMs
        : input.uptimeMs <= READINESS_LIMITS.startupGraceMs;

    let queue = false;
    if (input.dbOk) {
        if (input.oldestPendingAt === null) queue = true;
        else {
            const at = Date.parse(input.oldestPendingAt);
            queue = Number.isFinite(at) && input.now - at <= READINESS_LIMITS.pendingMaxAgeMs;
        }
    }

    return { ok: input.dbOk && queue && cron, checks: { db: input.dbOk, queue, cron } };
}
