import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeFakeSupabase, type FakeSupabase } from './fakeSupabase';

// The Brief Acara Flow handler's lead stage (Fase 2 task 2.2a part 2): a new
// or unset lead moves to 'qualifying', through updateLeadStage with
// protectHumanStages (a stage the team set meanwhile is never overwritten);
// a stage that could not be read is not taken for unset, so it is left alone.
// Everything around it is stubbed. Fake ids and phones only.

const h = vi.hoisted(() => ({
    fake: null as unknown as FakeSupabase,
    stageError: null as unknown,
    stage: null as string | null,
    insertError: null as unknown,
    meetings: true,
    featureError: null as Error | null,
}));

vi.mock('@/lib/whatsapp/client', () => ({ sendWhatsAppMessage: vi.fn(async () => ({ waMessageId: 'wamid.fake-out', raw: {} })) }));
vi.mock('@/lib/whatsapp/recipient', () => ({ resolveSendTarget: vi.fn(async () => '620000000000') }));
vi.mock('@/lib/whatsapp/history', () => ({ logSystemMessage: vi.fn(async () => ({ status: 'stored' })) }));
vi.mock('@/lib/utils/logger', () => ({ whatsappLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/ai/tools', () => ({ saveLeadInfo: vi.fn(async () => 'ok'), updateLeadStage: vi.fn(async () => 'ok') }));
vi.mock('@/lib/settings/business-profile', () => ({ getBusinessProfile: vi.fn(async () => null) }));
vi.mock('@/lib/settings/org-features', () => ({
    getOrgFeature: vi.fn(async () => {
        if (h.featureError) throw h.featureError;
        return { enabled: h.meetings, config: null };
    }),
}));

import { handleFlowReply, type NfmReplyPayload } from '@/lib/whatsapp/flow-response';
import { saveLeadInfo, updateLeadStage } from '@/lib/ai/tools';
import { logSystemMessage } from '@/lib/whatsapp/history';
import { whatsappLogger } from '@/lib/utils/logger';
import { sendWhatsAppMessage } from '@/lib/whatsapp/client';
import { getBusinessProfile } from '@/lib/settings/business-profile';
import { getOrgFeature } from '@/lib/settings/org-features';

const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PHONE = '620000000000';
// The receiving number's credentials (fake): the confirmation goes out from it.
const CREDS = {
    orgId: ORG,
    integrationId: null,
    phoneNumberId: '100000000000001',
    wabaId: null,
    accessToken: 'token-palsu',
    graphVersion: 'v25.0',
};

function submit(nfmReply: NfmReplyPayload = { response_json: JSON.stringify({ flow_token: 'token-palsu', jenis_acara: 'outing', nama_pic: 'Budi Palsu' }) }) {
    return handleFlowReply({
        supabase: h.fake.client,
        orgId: ORG,
        creds: CREDS,
        contactKey: PHONE,
        bsuid: null,
        waId: PHONE,
        inboundWamid: 'wamid.fake-flow-1',
        nfmReply,
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    h.stageError = null;
    h.stage = null;
    h.insertError = null;
    h.meetings = true;
    h.featureError = null;
    h.fake = makeFakeSupabase({
        resolve: (c) => {
            if (c.table === 'whatsapp_messages' && c.op === 'insert' && h.insertError) {
                return { data: null, error: h.insertError, status: 500 };
            }
            if (c.table === 'whatsapp_chats' && c.op === 'select') {
                return h.stageError ? { data: null, error: h.stageError } : { data: { lead_stage: h.stage }, error: null };
            }
            return { data: null, error: null };
        },
    });
});

describe('handleFlowReply: the lead stage', () => {
    it.each([null, 'new'])("moves a lead at %s to 'qualifying', refusing a stage the team set meanwhile", async (stage) => {
        h.stage = stage;
        await submit();
        expect(updateLeadStage).toHaveBeenCalledWith(ORG, PHONE, 'qualifying', 'Mengisi form Brief Acara (WhatsApp Flow)', {
            protectHumanStages: true,
        });
    });

    it.each(['qualifying', 'quoted', 'booked', 'won', 'lost'])('never moves a lead at %s', async (stage) => {
        h.stage = stage;
        await submit();
        expect(updateLeadStage).not.toHaveBeenCalled();
    });

    it('leaves the stage alone when it cannot be read (not taken for unset), and still confirms', async () => {
        h.stageError = { code: '57014', message: 'canceling statement due to statement timeout' };
        await submit();
        expect(updateLeadStage).not.toHaveBeenCalled();
        expect(whatsappLogger.error).toHaveBeenCalledWith('flow-response: lead stage could not be read — stage left unchanged', h.stageError);
        expect(sendWhatsAppMessage).toHaveBeenCalledTimes(1);
    });
});

describe('handleFlowReply: its insert of the submission is the redelivery gate', () => {
    it('a failed insert (not a duplicate) stops before the lead, the stage, the note and the confirmation, and is reported', async () => {
        h.insertError = { code: '57014', message: 'canceling statement due to statement timeout' };
        expect(await submit()).toEqual({ status: 'gate_failed', error: h.insertError, httpStatus: 500 });
        expect(saveLeadInfo).not.toHaveBeenCalled();
        expect(updateLeadStage).not.toHaveBeenCalled();
        expect(logSystemMessage).not.toHaveBeenCalled();
        expect(sendWhatsAppMessage).not.toHaveBeenCalled();
    });

    it('a duplicate (23505) is reported as such, with nothing done again', async () => {
        h.insertError = { code: '23505', message: 'duplicate key value violates unique constraint' };
        expect(await submit()).toEqual({ status: 'duplicate' });
        expect(saveLeadInfo).not.toHaveBeenCalled();
        expect(sendWhatsAppMessage).not.toHaveBeenCalled();
    });

    it('a stored submission is followed up and reported as handled', async () => {
        expect(await submit()).toEqual({ status: 'handled' });
        expect(saveLeadInfo).toHaveBeenCalledTimes(1);
        expect(sendWhatsAppMessage).toHaveBeenCalledTimes(1);
        // From the number the customer wrote to (its credentials), to the contact.
        expect(vi.mocked(sendWhatsAppMessage).mock.calls[0][0]).toBe(CREDS);
        expect(vi.mocked(sendWhatsAppMessage).mock.calls[0][1]).toBe(PHONE);
    });

    it('a bug before the gate is thrown to the webhook (503, D24), with no submission row, lead or confirmation', async () => {
        h.fake = makeFakeSupabase({
            resolve: (c) => {
                if (c.table === 'whatsapp_chats' && c.op === 'upsert') throw new TypeError('x is not a function');
                return { data: null, error: null };
            },
        });
        await expect(submit()).rejects.toThrow(TypeError);
        expect(h.fake.calls.filter((c) => c.table === 'whatsapp_messages')).toEqual([]);
        expect(saveLeadInfo).not.toHaveBeenCalled();
        expect(sendWhatsAppMessage).not.toHaveBeenCalled();
    });

    it('a gate insert that throws (not an answer with an error) is still before the gate: thrown to the webhook, no lead or confirmation', async () => {
        h.fake = makeFakeSupabase({
            resolve: (c) => {
                if (c.table === 'whatsapp_messages' && c.op === 'insert') throw new TypeError('x is not a function');
                return { data: null, error: null };
            },
        });
        await expect(submit()).rejects.toThrow(TypeError);
        expect(saveLeadInfo).not.toHaveBeenCalled();
        expect(sendWhatsAppMessage).not.toHaveBeenCalled();
    });

    it('an error after the gate is only logged: the stored submission is handled (a 503 would make the resend a duplicate)', async () => {
        vi.mocked(saveLeadInfo).mockRejectedValueOnce(new TypeError('x is not a function'));
        expect(await submit()).toEqual({ status: 'handled' });
        expect(whatsappLogger.error).toHaveBeenCalledWith('flow-response: unexpected error handling nfm_reply', expect.any(TypeError));
    });
});

describe('handleFlowReply: the answers', () => {
    // F10: the confirmation speaks as the receiving org, never as Sailendra.
    it("the confirmation names the receiving org's own business", async () => {
        vi.mocked(getBusinessProfile).mockResolvedValueOnce({ businessName: 'Cahaya Event' } as never);
        expect(await submit()).toEqual({ status: 'handled' });
        const text = vi.mocked(sendWhatsAppMessage).mock.calls[0][2] as string;
        expect(text).toContain('Tim Cahaya Event akan menyiapkan penawarannya');
        expect(text).not.toMatch(/sailendra/i);
    });

    it('the confirmation says "Tim kami" when the profile has no name', async () => {
        expect(await submit()).toEqual({ status: 'handled' });
        const text = vi.mocked(sendWhatsAppMessage).mock.calls[0][2] as string;
        expect(text).toContain('Tim kami akan menyiapkan penawarannya');
        expect(text).not.toMatch(/sailendra/i);
    });

    it('answers Meta escapes inside response_json (\\u0000, a lone \\udXXX) are cleaned after parsing, for the history row, the lead and the confirmation', async () => {
        // Escaped as a conforming serializer must (RFC 8259 §7): only
        // JSON.parse turns them into the code units Postgres refuses.
        const raw = '{"flow_token":"token-palsu","jenis_acara":"outing","nama_pic":"Budi\\u0000 Palsu\\ud83d"}';
        expect(await submit({ response_json: raw })).toEqual({ status: 'handled' });
        const gate = h.fake.calls.find((c) => c.table === 'whatsapp_messages' && c.op === 'insert');
        expect(JSON.stringify(gate?.payload)).toContain('Budi Palsu�');
        expect(JSON.stringify(gate?.payload)).not.toContain('\\u0000');
        expect(vi.mocked(saveLeadInfo).mock.calls[0][2]).toMatchObject({ name: 'Budi Palsu�' });
        expect(vi.mocked(sendWhatsAppMessage).mock.calls[0][2]).toContain('Terima kasih, Budi Palsu�!');
    });

    it.each([
        ['missing', {}],
        ['empty', { response_json: '' }],
        ['cut off', { response_json: '{"nama_pic":"Bud' }],
        ['an array', { response_json: '[1,2]' }],
        ['a string', { response_json: '"teks"' }],
    ])('response_json %s is reported unreadable, with nothing written or sent', async (_label, nfmReply) => {
        expect(await submit(nfmReply)).toEqual({ status: 'unreadable' });
        expect(h.fake.calls).toEqual([]);
        expect(saveLeadInfo).not.toHaveBeenCalled();
        expect(sendWhatsAppMessage).not.toHaveBeenCalled();
    });
});

// PR-9 (D40/D41): the note for the assistant offers a meeting/survey only
// while the org's meetings feature is on, and its belum_tahu hint makes no
// product claim beyond the form's own labels.
describe('handleFlowReply: the note for the assistant', () => {
    const note = () => vi.mocked(logSystemMessage).mock.calls[0][2] as string;
    const belumTahu = { response_json: JSON.stringify({ jenis_acara: 'outing', cakupan_paket: 'belum_tahu', nama_pic: 'Budi Palsu' }) };

    it('meetings ON: the note is the same text as before PR-9', async () => {
        expect(await submit()).toEqual({ status: 'handled' });
        expect(getOrgFeature).toHaveBeenCalledWith(ORG, 'meetings');
        expect(logSystemMessage).toHaveBeenCalledTimes(1);
        expect(vi.mocked(logSystemMessage).mock.calls[0].slice(0, 2)).toEqual([ORG, PHONE]);
        expect(note()).toBe(
            'Customer mengisi form Brief Acara (WhatsApp Flow). Jenis acara: Outing / Outbound · PIC: Budi Palsu. ' +
            'Data sudah tersimpan ke CRM dan lead stage sudah disesuaikan. ' +
            'JANGAN tanyakan ulang data di atas — lanjutkan dengan langkah berikutnya ' +
            '(rekomendasikan paket yang cocok, tawarkan jadwal meeting/survei, atau jawab pertanyaan lain).'
        );
    });

    it.each([
        ['a brief', undefined],
        ['a brief with belum_tahu', belumTahu],
    ])('meetings OFF, %s: a follow-up by the team, with no meeting or survey anywhere', async (_label, nfmReply) => {
        h.meetings = false;
        expect(await submit(nfmReply)).toEqual({ status: 'handled' });
        expect(note()).toContain('tawarkan tindak lanjut oleh tim kami');
        expect(note()).not.toMatch(/meeting/i);
        expect(note()).not.toMatch(/survei/i);
    });

    it('a meetings read that throws counts as OFF: the note is still written and the confirmation still sent', async () => {
        h.featureError = new Error('baca gagal');
        expect(await submit()).toEqual({ status: 'handled' });
        expect(whatsappLogger.warn).toHaveBeenCalledTimes(1);
        expect(logSystemMessage).toHaveBeenCalledTimes(1);
        expect(note()).toContain('tawarkan tindak lanjut oleh tim kami');
        expect(note()).not.toMatch(/meeting/i);
        expect(sendWhatsAppMessage).toHaveBeenCalledTimes(1);
    });

    it("belum_tahu: a neutral hint built from the form's labels and the knowledge base, with no sales pitch", async () => {
        expect(await submit(belumTahu)).toEqual({ status: 'handled' });
        expect(note()).toContain(' PENTING: customer BELUM menentukan cakupan paket — ');
        expect(note()).toContain('All-in / paket lengkap (akomodasi, meals, transportasi, program)');
        expect(note()).toContain('Program saja (outbound, team building, fun games)');
        expect(note()).toContain('basis pengetahuan');
        expect(note()).not.toContain('tanpa repot koordinasi vendor');
        expect(note()).not.toContain('di lokasi mereka');
    });

    it('the Flow JSON in the repo is valid and names no org', () => {
        const raw = readFileSync(join(process.cwd(), 'docs', 'flow-brief-acara.json'), 'utf8');
        expect(() => JSON.parse(raw)).not.toThrow();
        expect(raw).not.toMatch(/sailendra/i);
    });
});
