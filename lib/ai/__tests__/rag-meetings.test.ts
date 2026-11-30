import { describe, it, expect, vi, beforeEach } from 'vitest';

// The AI follows the org's optional features (owner decision D40; org_features,
// migration 0076): the meeting tools and their instructions only while the
// meetings feature is on, refused at dispatch even if the model calls one
// anyway, and the proposal promise from the proposals feature. The default
// org (Sailendra) with its seeded rows gets exactly today's prompt. Fake ids.

const DEFAULT_ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const OTHER_ORG = 'bbbbbbbb-0000-4000-8000-00000000000b';

// The 0076 seed of the default org's proposals row, verbatim.
const SEEDED_PROMISE =
    'Siap kak, proposal akan kami siapkan dan kirimkan ke email kakak dalam 24 jam ya. Tim kami review dulu biar penawarannya pas dengan kebutuhan acara.';

type Features = Record<string, { enabled: boolean; config: Record<string, unknown> | null }>;

const off = { enabled: false, config: null };
const ALL_OFF: Features = { email: off, proposals: off, meetings: off, zoom: off, digest: off, ai_followups: off };
const SEEDED: Features = {
    ...ALL_OFF,
    email: { enabled: true, config: {} },
    proposals: { enabled: true, config: { ref_prefix: 'SLDR', ai_promise: SEEDED_PROMISE } },
    meetings: { enabled: true, config: {} },
    zoom: { enabled: true, config: {} },
    digest: { enabled: true, config: {} },
};

const h = vi.hoisted(() => ({
    create: vi.fn(),
    persona: vi.fn(async () => 'PERSONA'),
    features: {} as Record<string, Features>,
    scheduleMeeting: vi.fn(async () => JSON.stringify({ ok: true })),
    checkMeetingAvailability: vi.fn(async () => JSON.stringify({ available: true })),
}));

vi.mock('openai', () => ({
    default: class {
        embeddings = { create: async () => ({ data: [{ embedding: [0.1] }] }) };
        chat = { completions: { create: h.create } };
    },
}));
vi.mock('@/lib/supabase/service', () => ({
    createServiceOrServerClient: async () => ({ rpc: async () => ({ data: [], error: null }) }),
}));
vi.mock('@/lib/settings/org-features', () => ({
    getOrgFeatures: vi.fn(async (orgId: string) => h.features[orgId] ?? ALL_OFF),
}));
vi.mock('@/lib/ai/tools', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/ai/tools')>()),
    scheduleMeeting: h.scheduleMeeting,
    checkMeetingAvailability: h.checkMeetingAvailability,
}));
vi.mock('@/lib/settings/business-profile', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/settings/business-profile')>();
    return { ...actual, getBusinessProfile: async () => ({ ...actual.GENERIC_BUSINESS_PROFILE }) };
});
vi.mock('@/lib/ai/system-message', () => ({ getActiveSystemMessage: h.persona }));
vi.mock('@/lib/settings/app-settings', () => ({ getOpenAIApiKey: async () => 'sk-palsu' }));

import { generateRAGResponse } from '@/lib/ai/rag';

type Message = { role: string; content: string };
type Call = { tools: Array<{ function: { name: string } }>; messages: Message[] };

async function firstCall(orgId: string): Promise<{ tools: string[]; system: string }> {
    await generateRAGResponse('halo, mau tanya paket', [], '6281112223', { orgId });
    const params = h.create.mock.calls[0][0] as Call;
    return {
        tools: params.tools.map((t) => t.function.name),
        system: params.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'),
    };
}

beforeEach(() => {
    h.create.mockReset().mockResolvedValue({ choices: [{ message: { role: 'assistant', content: 'Halo kak' } }] });
    h.persona.mockClear();
    h.scheduleMeeting.mockClear();
    h.checkMeetingAvailability.mockClear();
    h.features = { [DEFAULT_ORG]: SEEDED };
});

describe('meeting tools follow the meetings feature (D40)', () => {
    it('the default org (seeded rows) gets the meeting tools and their instructions', async () => {
        const { tools, system } = await firstCall(DEFAULT_ORG);
        expect(tools).toEqual(expect.arrayContaining(['check_meeting_availability', 'schedule_meeting']));
        expect(system).toContain('check_meeting_availability');
        expect(system).toContain('schedule_meeting');
        // Its fallback persona keeps the meeting flow (F10).
        expect(h.persona).toHaveBeenCalledWith(expect.anything(), DEFAULT_ORG, { meetings: true });
    });

    it('an org without the feature gets neither the tools nor a word about them', async () => {
        const { tools, system } = await firstCall(OTHER_ORG);
        expect(tools).not.toContain('check_meeting_availability');
        expect(tools).not.toContain('schedule_meeting');
        // The rest of the toolset is unchanged.
        expect(tools).toEqual(expect.arrayContaining(['save_lead_info', 'handoff_to_human', 'create_order']));
        expect(system).not.toContain('check_meeting_availability');
        expect(system).not.toContain('schedule_meeting');
        // Its fallback persona promises no meeting or calendar invite (F10).
        expect(h.persona).toHaveBeenCalledWith(expect.anything(), OTHER_ORG, { meetings: false });
    });

    it('the switch decides, not the default org: another org with meetings on gets the tools', async () => {
        h.features[OTHER_ORG] = { ...ALL_OFF, meetings: { enabled: true, config: {} } };
        const { tools } = await firstCall(OTHER_ORG);
        expect(tools).toEqual(expect.arrayContaining(['check_meeting_availability', 'schedule_meeting']));
    });

    it('the default org with meetings switched off loses them too', async () => {
        h.features[DEFAULT_ORG] = { ...SEEDED, meetings: off };
        const { tools } = await firstCall(DEFAULT_ORG);
        expect(tools).not.toContain('schedule_meeting');
    });
});

describe('a meeting tool called while the feature is off is refused at dispatch', () => {
    it('never checks or books, and tells the model so', async () => {
        h.create.mockReset()
            .mockResolvedValueOnce({
                choices: [
                    {
                        message: {
                            role: 'assistant',
                            content: null,
                            tool_calls: [
                                { id: 'c1', type: 'function', function: { name: 'check_meeting_availability', arguments: '{"meeting_at":"2030-06-04T14:00:00+07:00"}' } },
                                { id: 'c2', type: 'function', function: { name: 'schedule_meeting', arguments: '{"meeting_at":"2030-06-04T14:00:00+07:00"}' } },
                            ],
                        },
                    },
                ],
            })
            .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Tim kami akan menghubungi kakak.' } }] });

        const res = await generateRAGResponse('jadwalkan meeting besok jam 2', [], '6281112223', { orgId: OTHER_ORG });

        expect(res.message).toBe('Tim kami akan menghubungi kakak.');
        expect(h.checkMeetingAvailability).not.toHaveBeenCalled();
        expect(h.scheduleMeeting).not.toHaveBeenCalled();
        const toolResults = (h.create.mock.calls[1][0] as Call).messages.filter((m) => m.role === 'tool');
        expect(toolResults).toHaveLength(2);
        for (const t of toolResults) expect(JSON.parse(t.content)).toMatchObject({ ok: false });
    });

    it('the default org still checks and books (no regression)', async () => {
        h.create.mockReset()
            .mockResolvedValueOnce({
                choices: [
                    {
                        message: {
                            role: 'assistant',
                            content: null,
                            tool_calls: [
                                { id: 'c1', type: 'function', function: { name: 'check_meeting_availability', arguments: '{"meeting_at":"2030-06-04T14:00:00+07:00"}' } },
                                { id: 'c2', type: 'function', function: { name: 'schedule_meeting', arguments: '{"meeting_at":"2030-06-04T14:00:00+07:00"}' } },
                            ],
                        },
                    },
                ],
            })
            .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Siap kak.' } }] });

        await generateRAGResponse('jadwalkan meeting', [], '6281112223', { orgId: DEFAULT_ORG });

        expect(h.checkMeetingAvailability).toHaveBeenCalledWith(DEFAULT_ORG, '2030-06-04T14:00:00+07:00', '6281112223');
        expect(h.scheduleMeeting).toHaveBeenCalledWith(DEFAULT_ORG, '6281112223', '2030-06-04T14:00:00+07:00', null);
    });
});

describe('the proposal promise follows the proposals feature (D40, K4)', () => {
    // Today's text, verbatim: the default org's seeded row must reproduce it.
    const LEGACY_POLICY = `PROPOSAL POLICY (IMPORTANT):
You do NOT have a tool to send proposals. Proposals are reviewed and sent by
the human admin team from the dashboard — never autonomously by you. When a
customer asks for or would benefit from a formal proposal:
  1. Make sure their email is captured via save_lead_info (ask if needed).
  2. Make sure event details (interest, peserta, lokasi, tanggal) are captured.
  3. Tell the customer: "Siap kak, proposal akan kami siapkan dan kirimkan ke
     email kakak dalam 24 jam ya. Tim kami review dulu biar penawarannya pas
     dengan kebutuhan acara." — adjust the wording to your style.
  4. Do NOT promise an attachment in the next message. The proposal goes
     through admin review before it lands in their inbox.
`;
    const LEGACY_ORDER_LINE =
        '(e.g. "Booking #<id> berhasil dicatat, total Rp <total_amount>. Tim kami akan kirim proposal & invoice DP ke email kakak.")';

    it("the default org's seeded row gives today's prompt text, byte for byte", async () => {
        const { system } = await firstCall(DEFAULT_ORG);
        expect(system).toContain(`for this chat after a handoff, so make that reply complete.\n\n${LEGACY_POLICY}\n`);
        expect(system).toContain(LEGACY_ORDER_LINE);
    });

    it("another org's own sentence is used, wrapped like the rest", async () => {
        h.features[OTHER_ORG] = {
            ...ALL_OFF,
            proposals: { enabled: true, config: { ai_promise: 'Penawaran resmi kami kirim di chat ini maksimal 2 jam kerja ya kak.' } },
        };
        const { system } = await firstCall(OTHER_ORG);
        expect(system).toContain(
            '  3. Tell the customer: "Penawaran resmi kami kirim di chat ini maksimal 2 jam\n     kerja ya kak." — adjust the wording to your style.'
        );
        expect(system).not.toContain('24 jam');
    });

    it('a null sentence gives a neutral promise without a time', async () => {
        h.features[OTHER_ORG] = { ...ALL_OFF, proposals: { enabled: true, config: { ai_promise: null } } };
        const { system } = await firstCall(OTHER_ORG);
        expect(system).toContain(`  3. Tell the customer: "Siap kak, proposal akan kami siapkan dan kirimkan ke
     email kakak setelah direview tim ya." — adjust the wording to your style.`);
        expect(system).not.toContain('24 jam');
        expect(system).toContain(LEGACY_ORDER_LINE);
    });

    it('with the feature off the AI promises only a follow-up: no email, no time, no document', async () => {
        const { system } = await firstCall(OTHER_ORG);
        expect(system).toContain(`  2. Tell the customer: "Siap kak, tim kami akan menindaklanjuti penawarannya
     ya." — adjust the wording to your style.
  3. Do NOT promise a document, an email or a delivery time.`);
        expect(system).toContain('Tim kami akan menindaklanjuti penawarannya.")');
        expect(system).not.toContain('24 jam');
        expect(system).not.toContain('proposal & invoice DP ke email');
        expect(system).not.toContain('lands in their inbox');
        expect(system).not.toContain('kirimkan ke email kakak');
    });
});
