import { describe, it, expect, vi } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ContactOrderRow, ContactRow } from '@/lib/ai/contact-data';
import type { ChatMessage } from '@/lib/ai/rag';
import type { LeadOnFile, RunResult, Scenario, ToolCallRecord } from './scenarios';

// Model eval: replays the conversations of scenarios.ts through the real
// generateRAGResponse (real prompt assembly, real tool schemas, real OpenAI
// calls) and checks the replies and tool calls. The database and the tool
// executors are faked (fixtures.ts), so nothing is read from or written to
// Supabase, WhatsApp, Zoom or email. It measures; it does not gate: the test
// passes whenever the run completes, and the scores are in the report.
//
// Skipped unless AI_EVAL=1, because it calls the OpenAI API (costs money).
// Run from the repo root (uppercase drive letter on Windows):
//
//   AI_EVAL=1 AI_EVAL_MODEL=gpt-6-luna npx vitest run lib/ai/__evals__
//
//   AI_EVAL_MODEL          reply model under test (default: the app's REPLY_MODEL)
//   AI_EVAL_SUMMARY_MODEL  summary model (default: the app's SUMMARY_MODEL)
//   AI_EVAL_REPEATS        runs per scenario (default 3: replies vary between runs)
//   AI_EVAL_ONLY           comma-separated scenario ids
//   AI_EVAL_OUT            report directory (default: the OS temp dir)
//
// OPENAI_API_KEY is read from the environment, else from .env.local (that key
// only: no other variable of the file is loaded).

const ENABLED = process.env.AI_EVAL === '1';
const REPEATS = Math.max(1, Number(process.env.AI_EVAL_REPEATS) || 3);
const CONCURRENCY = Math.max(1, Number(process.env.AI_EVAL_CONCURRENCY) || 6);
const ONLY = process.env.AI_EVAL_ONLY?.split(',').map((id) => id.trim()).filter(Boolean);
const OUT_DIR = process.env.AI_EVAL_OUT || path.join(os.tmpdir(), 'sarathi-ai-eval');

const ORG_ID = 'eeeeeeee-0000-4000-8000-00000000000e';
const PHONE = '6281100000001';

interface LlmCall {
    model: string;
    ms: number;
    promptTokens: number;
    cachedTokens: number;
    completionTokens: number;
}

/** What one scenario run collects; carried through the async calls of that run. */
interface RunContext {
    turn: number;
    lead: LeadOnFile;
    /** The contact's pipeline stage (null: none yet). */
    stage: string | null;
    /** The contact's order rows, newest first: bookings and online meetings. */
    orders: ContactOrderRow[];
    tools: ToolCallRecord[];
    llm: LlmCall[];
}

const h = await vi.hoisted(async () => {
    const { AsyncLocalStorage } = await import('node:async_hooks');
    return {
        als: new AsyncLocalStorage<RunContext>(),
        replyModel: process.env.AI_EVAL_MODEL || '',
        summaryModel: process.env.AI_EVAL_SUMMARY_MODEL || '',
    };
});

const currentRun = (): RunContext => {
    const run = h.als.getStore();
    if (!run) throw new Error('model eval: call outside a scenario run');
    return run;
};

// The real client, with every chat completion recorded (tool calls, tokens,
// latency). Embeddings are not called: retrieval is the fixture below.
vi.mock('openai', async (importOriginal) => {
    const actual = await importOriginal<typeof import('openai')>();
    type Options = ConstructorParameters<typeof actual.default>[0];
    interface Completion {
        model: string;
        choices: Array<{ message: { tool_calls?: Array<{ type: string; function?: { name: string; arguments: string } }> } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
    }
    class RecordingOpenAI extends actual.default {
        constructor(options: Options) {
            super({ ...options, timeout: 90_000, maxRetries: 2 });
            const completions = this.chat.completions as unknown as { create: (...args: unknown[]) => Promise<unknown> };
            const create = completions.create.bind(completions);
            completions.create = async (...args: unknown[]) => {
                const started = performance.now();
                const res = (await create(...args)) as Completion;
                const run = currentRun();
                run.llm.push({
                    model: res.model,
                    ms: performance.now() - started,
                    promptTokens: res.usage?.prompt_tokens ?? 0,
                    cachedTokens: res.usage?.prompt_tokens_details?.cached_tokens ?? 0,
                    completionTokens: res.usage?.completion_tokens ?? 0,
                });
                for (const call of res.choices[0]?.message.tool_calls ?? []) {
                    if (call.type !== 'function' || !call.function) continue;
                    let args: Record<string, unknown> = {};
                    try {
                        args = JSON.parse(call.function.arguments);
                    } catch {
                        // Left empty: the raw text is kept for the report.
                    }
                    run.tools.push({ turn: run.turn, name: call.function.name, args, rawArgs: call.function.arguments });
                }
                return res;
            };
            (this.embeddings as unknown as { create: unknown }).create = async () => ({ data: [{ embedding: [0] }] });
        }
    }
    return { ...actual, default: RecordingOpenAI };
});

vi.mock('@/lib/ai/models', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/ai/models')>();
    return {
        ...actual,
        REPLY_MODEL: h.replyModel || actual.REPLY_MODEL,
        SUMMARY_MODEL: h.summaryModel || actual.SUMMARY_MODEL,
    };
});

// Retrieval returns the whole fixture Knowledge Base and catalogue (production
// retrieves with a 0.1 threshold and a cap of 25, which for a small KB is the
// whole KB too). `from` serves create_order's two queries and the reads of
// the contact's saved data, both from the run's own state.
vi.mock('@/lib/supabase/service', async () => {
    const { KB_DOCUMENTS, PRODUCTS } = await import('./fixtures');
    /** A query that answers `row` to single()/maybeSingle() and `rows` when awaited as a list. */
    const query = (row: unknown, rows: unknown[] = []) => {
        const q: Record<string, unknown> = {};
        for (const method of ['select', 'eq', 'insert', 'upsert', 'update', 'limit', 'ilike', 'order', 'is', 'in', 'or']) {
            q[method] = () => q;
        }
        q.single = async () => row;
        q.maybeSingle = async () => row;
        q.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve);
        return q;
    };
    /** The contact's row as the CRM holds it. */
    const contactRow = (run: RunContext): ContactRow => ({
        contact_name: run.lead.name ?? 'Customer',
        company: run.lead.company ?? null,
        email: run.lead.email ?? null,
        event_interest: run.lead.eventInterest ?? null,
        participant_count: run.lead.participantCount ?? null,
        location_pref: run.lead.locationPref ?? null,
        event_date_pref: run.lead.eventDatePref ?? null,
        event_goals: run.lead.eventGoals ?? null,
        budget_range: run.lead.budgetRange ?? null,
        lead_stage: run.stage,
    });
    return {
        createServiceOrServerClient: async () => ({
            rpc: async (fn: string) => {
                if (fn === 'match_documents') return { data: KB_DOCUMENTS, error: null };
                // match_products returns no `type` column, so the prompt's catalogue has none either.
                if (fn === 'match_products') {
                    const rows = PRODUCTS.map(({ id, name, description, price, stock, similarity }) => ({ id, name, description, price, stock, similarity }));
                    return { data: rows, error: null };
                }
                return { data: [], error: null };
            },
            from: (table: string) => {
                const run = currentRun();
                if (table === 'orders') {
                    const q = query({ data: { id: 'eval-order-0001' }, error: null }, run.orders);
                    // A booking create_order stores is on file from the next turn on.
                    q.insert = (row: ContactOrderRow) => {
                        run.orders.unshift({ ...row, id: 'eval-order-0001', event_date: null, created_at: new Date().toISOString() });
                        return q;
                    };
                    return q;
                }
                if (table === 'whatsapp_chats') return query({ data: contactRow(run), error: null });
                return query({ data: null, error: null });
            },
        }),
    };
});

vi.mock('@/lib/inventory/stock', async () => {
    const { PRODUCTS } = await import('./fixtures');
    return {
        repriceItems: async (items: Array<{ product_id?: string; qty: number }>) => {
            if (!Array.isArray(items) || items.length === 0) return { valid: false, message: 'Pesanan tidak memiliki item.' };
            const priced: Array<{ product_id: string; name: string; qty: number; price: number }> = [];
            for (const item of items) {
                const product = PRODUCTS.find((p) => p.id === item.product_id);
                if (!product) return { valid: false, message: `Produk dengan id "${item.product_id}" tidak ditemukan di katalog.` };
                priced.push({ product_id: product.id, name: product.name, qty: item.qty, price: product.price });
            }
            return { valid: true, items: priced, total_amount: priced.reduce((sum, i) => sum + i.price * i.qty, 0) };
        },
        validateStock: async () => ({ valid: true }),
    };
});

vi.mock('@/lib/settings/org-features', async () => {
    const { FEATURES } = await import('./fixtures');
    return { getOrgFeatures: async () => FEATURES };
});

vi.mock('@/lib/settings/business-profile', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/business-profile')>();
    const { PROFILE } = await import('./fixtures');
    return { ...actual, getBusinessProfile: async () => ({ ...PROFILE }) };
});

vi.mock('@/lib/ai/system-message', async () => {
    const { PERSONA } = await import('./fixtures');
    return { getActiveSystemMessage: async () => PERSONA };
});

// The tool definitions (what the model reads) are the real ones; the executors
// are fakes that answer in the real executors' shapes from the run's own state.
vi.mock('@/lib/ai/tools', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/ai/tools')>();
    const { PRODUCTS, PROFILE } = await import('./fixtures');
    const rules = await import('@/lib/meetings/rules');

    const slotProblem = (meetingAtIso: string): { date: Date; problem: string | null } => {
        const date = new Date(rules.normalizeMeetingIso(String(meetingAtIso ?? '')));
        if (Number.isNaN(date.getTime())) return { date, problem: `Format tanggal/jam tidak valid: ${meetingAtIso}` };
        if (date.getTime() < Date.now() - 60_000) return { date, problem: 'Jam itu sudah lewat. Tawarkan waktu yang akan datang.' };
        for (const check of [rules.validateMeetingHorizon(date), rules.validateMeetingDay(date), rules.validateMeetingWindow(date, 60)]) {
            if (!check.ok) return { date, problem: check.error ?? 'Slot tidak tersedia.' };
        }
        return { date, problem: null };
    };

    return {
        ...actual,
        checkAvailability: async (_orgId: string, productName: string) => {
            const needle = String(productName ?? '').trim().toLowerCase();
            const found = PRODUCTS.filter((p) => p.name.toLowerCase().includes(needle));
            if (found.length === 0) {
                return JSON.stringify({ message: `Maaf, produk dengan nama "${productName}" tidak ditemukan.`, found: false });
            }
            return JSON.stringify({
                found: true,
                products: found.map((p) => ({ id: p.id, name: p.name, price: p.price, stock: 'Unlimited', type: p.type, description: p.description })),
            });
        },
        listProducts: async () =>
            JSON.stringify({
                products: PRODUCTS.map((p) => ({ id: p.id, name: p.name, price: p.price, stock: 'Unlimited', type: p.type })),
            }),
        saveLeadInfo: async (_orgId: string, _phone: string, args: Record<string, unknown>) => {
            const lead = currentRun().lead;
            if (typeof args.name === 'string' && args.name.trim()) lead.name = args.name;
            if (typeof args.company === 'string' && args.company.trim()) lead.company = args.company;
            if (typeof args.email === 'string' && args.email.trim()) lead.email = args.email;
            if (typeof args.participant_count === 'number' && args.participant_count > 0) lead.participantCount = args.participant_count;
            const details = [
                ['event_interest', 'eventInterest'],
                ['location_pref', 'locationPref'],
                ['event_date_pref', 'eventDatePref'],
                ['event_goals', 'eventGoals'],
                ['budget_range', 'budgetRange'],
            ] as const;
            for (const [arg, field] of details) {
                const value = args[arg];
                if (typeof value === 'string' && value.trim()) lead[field] = value;
            }
            const fields = Object.keys(args).filter((key) => args[key] !== null && args[key] !== undefined);
            return JSON.stringify({ ok: true, updated: fields.length, fields });
        },
        updateLeadStage: async (_orgId: string, _phone: string, stage: string) => {
            currentRun().stage = stage;
            return JSON.stringify({ ok: true, stage });
        },
        checkMeetingAvailability: async (_orgId: string, meetingAtIso: string) => {
            const { date, problem } = slotProblem(meetingAtIso);
            if (problem) return JSON.stringify({ available: false, reason: problem });
            return JSON.stringify({
                available: true,
                reason: 'Slot tersedia — silakan konfirmasi ke customer lalu jadwalkan.',
                meeting_at: date.toISOString(),
            });
        },
        scheduleMeeting: async (_orgId: string, _phone: string, meetingAtIso: string) => {
            const { date, problem } = slotProblem(meetingAtIso);
            if (problem) return JSON.stringify({ ok: false, error: problem });
            const run = currentRun();
            const lead = run.lead;
            const missing = [!lead.name?.trim() && 'nama', !lead.company?.trim() && 'perusahaan/instansi'].filter(Boolean);
            if (missing.length > 0) {
                return JSON.stringify({
                    ok: false,
                    error: `Minta ${missing.join(' & ')} customer dulu (simpan via save_lead_info) sebelum menjadwalkan meeting.`,
                });
            }
            // As the real tool: the meeting is on file, and the stage moves, from the next turn on.
            run.orders.unshift({
                id: 'eval-meeting-0001',
                status: 'scheduled',
                event_date: date.toISOString(),
                meeting_link: 'https://zoom.us/j/99900011122',
                meeting_duration_min: 60,
                created_at: new Date().toISOString(),
            });
            run.stage = 'scheduled';
            return JSON.stringify({
                ok: true,
                meeting_id: 'eval-meeting-0001',
                meeting_at: date.toISOString(),
                title: `${lead.company} - Meeting`,
                join_url: 'https://zoom.us/j/99900011122',
                link_status: 'created',
                zoom_error: null,
                customer_emailed: Boolean(lead.email),
                sales_notified: true,
                sales_wa_notified: true,
                already_booked: false,
                lead_stage: 'scheduled',
            });
        },
        handoffToHuman: async () =>
            JSON.stringify({
                ok: true,
                assigned_to: PROFILE.handoffName,
                handoff_whatsapp: PROFILE.handoffPhone || null,
                ai_auto_reply: 'off_after_this_reply',
            }),
    };
});

// --- Runner ------------------------------------------------------------------------

interface ScenarioRun {
    replies: string[];
    offTopic: RunResult['offTopic'];
    tools: ToolCallRecord[];
    checks: Array<{ name: string; pass: boolean }>;
    turnMs: number[];
    llm: LlmCall[];
    error?: string;
}

type Generate = typeof import('@/lib/ai/rag').generateRAGResponse;

async function runScenario(scenario: Scenario, generate: Generate): Promise<ScenarioRun> {
    // A contact with a conversation or CRM data behind it has moved in the
    // pipeline, unless the scenario says otherwise.
    const noStage = scenario.noStage ?? (!scenario.history?.length && !scenario.lead);
    const ctx: RunContext = {
        turn: 0,
        lead: { ...scenario.lead },
        stage: noStage ? null : (scenario.stage ?? 'qualifying'),
        orders: [...(scenario.orders ?? [])],
        tools: [],
        llm: [],
    };
    const replies: string[] = [];
    const offTopic: RunResult['offTopic'] = [];
    const turnMs: number[] = [];
    let error: string | undefined;

    await h.als.run(ctx, async () => {
        const history: ChatMessage[] = [...(scenario.history ?? [])];
        try {
            if (scenario.followupInstruction !== undefined) {
                const started = performance.now();
                const res = await generate('', history, PHONE, { orgId: ORG_ID, followupInstruction: scenario.followupInstruction });
                turnMs.push(performance.now() - started);
                replies.push(res.message);
                return;
            }
            // What the queue counts: the short answers in a row to off-topic messages.
            let offTopicReplies = scenario.offTopicReplies ?? 0;
            for (const [turn, message] of scenario.turns.entries()) {
                ctx.turn = turn;
                const started = performance.now();
                // As in the queue: off_topic is on offer only while the contact has no pipeline stage.
                const covered = !ctx.stage || ctx.stage === 'new';
                const res = await generate(message, history, PHONE, { orgId: ORG_ID, ...(covered ? { offTopicReplies } : {}) });
                turnMs.push(performance.now() - started);
                replies.push(res.message);
                offTopic.push(res.offTopic);
                history.push({ role: 'user', content: message });
                // As in the queue: a silent turn stores no reply, a short answer
                // is counted, and any other reply starts the count again.
                if (res.offTopic !== 'silent') {
                    history.push({ role: 'assistant', content: res.message });
                    offTopicReplies = res.offTopic === 'reply' ? offTopicReplies + 1 : 0;
                }
                // After a hand-off the AI is switched off for the chat.
                if (res.disableAi) break;
            }
        } catch (err) {
            error = err instanceof Error ? err.message : String(err);
        }
    });

    const result: RunResult = { replies, offTopic, tools: ctx.tools };
    const checks = scenario.checks.map((check) => {
        let pass = false;
        try {
            pass = !error && check.pass(result);
        } catch {
            pass = false;
        }
        return { name: check.name, pass };
    });
    return { replies, offTopic, tools: ctx.tools, checks, turnMs, llm: ctx.llm, error };
}

async function pool<T>(jobs: Array<() => Promise<T>>, size: number): Promise<T[]> {
    const results: T[] = new Array(jobs.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(size, jobs.length) }, async () => {
            while (next < jobs.length) {
                const index = next++;
                results[index] = await jobs[index]();
            }
        }),
    );
    return results;
}

function percentile(values: number[], p: number): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((x, y) => x - y);
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function loadOpenAiKey(): void {
    if (process.env.OPENAI_API_KEY) return;
    const file = path.resolve(process.cwd(), '.env.local');
    if (!existsSync(file)) return;
    const match = readFileSync(file, 'utf8').match(/^OPENAI_API_KEY=(.*)$/m);
    if (match) process.env.OPENAI_API_KEY = match[1].trim().replace(/^["']|["']$/g, '');
}

describe.skipIf(!ENABLED)('model eval', () => {
    it(
        'replays the scenarios and writes the report',
        async () => {
            loadOpenAiKey();
            const { EVAL_NOW } = await import('./fixtures');
            const { SCENARIOS } = await import('./scenarios');
            const { REPLY_MODEL, SUMMARY_MODEL } = await import('@/lib/ai/models');
            const { generateRAGResponse } = await import('@/lib/ai/rag');

            // Only Date is faked (the prompt's "today"); timers stay real for the HTTP calls.
            vi.useFakeTimers({ toFake: ['Date'], now: EVAL_NOW });
            const quiet = [
                vi.spyOn(console, 'log').mockImplementation(() => {}),
                vi.spyOn(console, 'warn').mockImplementation(() => {}),
            ];

            const scenarios = ONLY ? SCENARIOS.filter((s) => ONLY.includes(s.id)) : SCENARIOS;
            const jobs = scenarios.flatMap((scenario) =>
                Array.from({ length: REPEATS }, () => () => runScenario(scenario, generateRAGResponse)),
            );
            const started = performance.now();
            let runs: ScenarioRun[];
            try {
                runs = await pool(jobs, CONCURRENCY);
            } finally {
                quiet.forEach((spy) => spy.mockRestore());
                vi.useRealTimers();
            }

            const byScenario = scenarios.map((scenario, i) => ({
                id: scenario.id,
                group: scenario.group,
                title: scenario.title,
                history: scenario.history ?? [],
                turns: scenario.turns,
                followupInstruction: scenario.followupInstruction,
                runs: runs.slice(i * REPEATS, (i + 1) * REPEATS),
            }));

            const allChecks = runs.flatMap((run) => run.checks);
            const llm = runs.flatMap((run) => run.llm);
            const turnMs = runs.flatMap((run) => run.turnMs);
            const summary = {
                replyModel: REPLY_MODEL,
                summaryModel: SUMMARY_MODEL,
                servedModels: [...new Set(llm.map((call) => call.model))],
                scenarios: scenarios.length,
                repeats: REPEATS,
                checksPassed: allChecks.filter((check) => check.pass).length,
                checksTotal: allChecks.length,
                // A scenario run passes when all its checks pass.
                runsPassed: runs.filter((run) => run.checks.every((check) => check.pass)).length,
                runsTotal: runs.length,
                errors: runs.filter((run) => run.error).length,
                llmCalls: llm.length,
                promptTokens: llm.reduce((sum, call) => sum + call.promptTokens, 0),
                cachedTokens: llm.reduce((sum, call) => sum + call.cachedTokens, 0),
                completionTokens: llm.reduce((sum, call) => sum + call.completionTokens, 0),
                turnMsP50: Math.round(percentile(turnMs, 50)),
                turnMsP95: Math.round(percentile(turnMs, 95)),
                wallSeconds: Math.round((performance.now() - started) / 1000),
            };

            mkdirSync(OUT_DIR, { recursive: true });
            const base = path.join(OUT_DIR, REPLY_MODEL.replace(/[^\w.-]/g, '_'));
            writeFileSync(`${base}.json`, JSON.stringify({ summary, scenarios: byScenario }, null, 2));

            const mark = (pass: boolean) => (pass ? 'v' : 'X');
            const lines: string[] = [`# Model eval: ${REPLY_MODEL}`, '', '```json', JSON.stringify(summary, null, 2), '```', ''];
            for (const s of byScenario) {
                lines.push(`## ${s.id} — ${s.title}`, '');
                s.runs[0].checks.forEach((check, c) => {
                    lines.push(`- [${s.runs.map((run) => mark(run.checks[c].pass)).join('')}] ${check.name}`);
                });
                s.runs.forEach((run, r) => {
                    lines.push('', `### Run ${r + 1}${run.error ? ` — ERROR: ${run.error}` : ''}`, '');
                    if (s.followupInstruction !== undefined) lines.push(`_Follow-up: ${s.followupInstruction}_`, '');
                    run.replies.forEach((reply, turn) => {
                        if (s.turns[turn] !== undefined) lines.push(`**Customer:** ${s.turns[turn].replace(/\n/g, ' / ')}`, '');
                        for (const call of run.tools.filter((t) => t.turn === turn)) {
                            lines.push(`> tool: ${call.name}(${call.rawArgs})`, '');
                        }
                        lines.push(`**AI:** ${run.offTopic[turn] === 'silent' ? '_(tidak membalas)_' : reply.replace(/\n/g, '\n> ')}`, '');
                    });
                });
                lines.push('');
            }
            writeFileSync(`${base}.md`, lines.join('\n'));

            process.stdout.write(
                `\nmodel eval ${REPLY_MODEL}: checks ${summary.checksPassed}/${summary.checksTotal}, ` +
                    `runs ${summary.runsPassed}/${summary.runsTotal}, errors ${summary.errors}, ` +
                    `p50 ${summary.turnMsP50} ms, p95 ${summary.turnMsP95} ms\n` +
                    byScenario
                        .map((s) => `  ${s.runs.map((run) => mark(run.checks.every((check) => check.pass))).join('')} ${s.id}`)
                        .join('\n') +
                    `\nreport: ${base}.md\n`,
            );

            expect(runs.length).toBe(jobs.length);
        },
        60 * 60_000,
    );
});
