import { describe, it, expect, beforeEach } from 'vitest';
import {
    evaluateReadiness,
    lastQueueTickOkAt,
    markQueueTickOk,
    resetQueueTick,
    READINESS_LIMITS,
} from '@/lib/ops/heartbeat';

// /api/ready (audit 2026-12-11, KUA-102): 200 only when the database answers,
// no queue job has waited too long and the cron claimed the queue recently.

const NOW = Date.parse('2026-12-11T10:00:00.000Z');
const MIN = 60_000;
const healthy = { now: NOW, uptimeMs: 60 * MIN, lastTickOkAt: NOW - MIN, dbOk: true, oldestPendingAt: null };

describe('queue tick', () => {
    beforeEach(() => resetQueueTick());

    it('is null until the first healthy tick, then remembers the latest', () => {
        expect(lastQueueTickOkAt()).toBeNull();
        markQueueTickOk(NOW - 2 * MIN);
        markQueueTickOk(NOW);
        expect(lastQueueTickOkAt()).toBe(NOW);
    });
});

describe('evaluateReadiness', () => {
    it('ready when the database answers, nothing is waiting and the cron ticked a minute ago', () => {
        expect(evaluateReadiness(healthy)).toEqual({ ok: true, checks: { db: true, queue: true, cron: true } });
    });

    it('a pending job younger than the limit is fine; older means nothing drains the queue', () => {
        const young = new Date(NOW - 3 * MIN).toISOString();
        const old = new Date(NOW - READINESS_LIMITS.pendingMaxAgeMs - 1).toISOString();
        expect(evaluateReadiness({ ...healthy, oldestPendingAt: young }).ok).toBe(true);
        expect(evaluateReadiness({ ...healthy, oldestPendingAt: old })).toEqual({
            ok: false,
            checks: { db: true, queue: false, cron: true },
        });
    });

    it('reads the Postgres timestamp format PostgREST returns', () => {
        expect(evaluateReadiness({ ...healthy, oldestPendingAt: '2026-12-11T09:58:00.123456+00:00' }).ok).toBe(true);
        expect(evaluateReadiness({ ...healthy, oldestPendingAt: 'not a date' }).checks.queue).toBe(false);
    });

    it('not ready when the cron has not claimed the queue for more than five minutes', () => {
        const r = evaluateReadiness({ ...healthy, lastTickOkAt: NOW - READINESS_LIMITS.cronTickMaxAgeMs - 1 });
        expect(r).toEqual({ ok: false, checks: { db: true, queue: true, cron: false } });
    });

    it('a fresh process gets a grace period before its first tick, then must have one', () => {
        expect(evaluateReadiness({ ...healthy, lastTickOkAt: null, uptimeMs: 2 * MIN }).ok).toBe(true);
        expect(evaluateReadiness({ ...healthy, lastTickOkAt: null, uptimeMs: READINESS_LIMITS.startupGraceMs + 1 }).checks.cron)
            .toBe(false);
    });

    it('a database that does not answer fails both the db and the queue check', () => {
        expect(evaluateReadiness({ ...healthy, dbOk: false })).toEqual({
            ok: false,
            checks: { db: false, queue: false, cron: true },
        });
    });
});
