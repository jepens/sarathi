import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stored photo gets its note (org feature photo_reading, D53): after the
// row, the unread bump and the push, on the row itself, and only for a
// photo. The reading is replaced. Fake numbers and ids only.

vi.mock('@/lib/whatsapp/client', () => ({ downloadWhatsAppMedia: vi.fn() }));
vi.mock('@/lib/whatsapp/photo-reading', () => ({ photoReadingMetadata: vi.fn() }));
vi.mock('@/lib/whatsapp/voice-transcript', () => ({ voiceTranscriptMetadata: vi.fn(async () => null) }));
vi.mock('@/lib/notifications/web-push', () => ({ sendPushToOrg: vi.fn(async () => {}) }));
vi.mock('@/lib/whatsapp/history', () => ({ logSystemMessage: vi.fn(async () => ({ status: 'stored' })) }));
vi.mock('@/lib/utils/logger', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/utils/logger')>()),
    whatsappLogger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { downloadWhatsAppMedia } from '@/lib/whatsapp/client';
import { photoReadingMetadata } from '@/lib/whatsapp/photo-reading';
import { voiceTranscriptMetadata } from '@/lib/whatsapp/voice-transcript';
import { sendPushToOrg } from '@/lib/notifications/web-push';
import { handleInboundMedia } from '@/lib/whatsapp/webhook/handlers/media';
import { makeFakeSupabase, type FakeCall } from '@/lib/whatsapp/__tests__/fakeSupabase';
import type { WaCreds } from '@/lib/whatsapp/wa-creds';

const ORG = '00000000-0000-4000-8000-00000000000a';
const PHONE = '620000000001';
const WAMID = 'wamid.UJI-FOTO-1';
const BYTES = new Uint8Array([1, 2, 3]);
const MEDIA = { bytes: BYTES, mime: 'image/jpeg', size: 3 };
const NOTE = 'Bukti transfer\nBank Contoh; Rp 100.000\nCek mutasi rekening: foto ini bukan bukti dana sudah masuk.';

function setup(opts: { stored?: boolean } = {}) {
    const order: string[] = [];
    const fake = makeFakeSupabase({
        resolve: (call: FakeCall) => {
            order.push(`${call.op} ${call.table}`);
            if (call.table === 'whatsapp_messages' && call.op === 'select') {
                return { data: opts.stored ? { id: 'ada' } : null, error: null };
            }
            if (call.table === 'whatsapp_chats') return { data: { contact_name: null }, error: null };
            return { data: null, error: null };
        },
        rpc: () => ({ data: null, error: null }),
    });
    fake.client.storage = { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }) }) };
    return { fake, order };
}

const params = (supabase: unknown, over: Record<string, unknown> = {}) =>
    ({
        supabase,
        orgId: ORG,
        creds: { orgId: ORG } as WaCreds,
        contactKey: PHONE,
        bsuid: null,
        waId: PHONE,
        inboundWamid: WAMID,
        replyToWamid: null,
        kind: 'image',
        mediaId: 'media-1',
        caption: null,
        filename: null,
        isVoice: false,
        other: null,
        ...over,
    }) as Parameters<typeof handleInboundMedia>[0];

const updates = (calls: FakeCall[]) => calls.filter((c) => c.table === 'whatsapp_messages' && c.op === 'update');

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(downloadWhatsAppMedia).mockResolvedValue(MEDIA);
    vi.mocked(photoReadingMetadata).mockResolvedValue({ photo_reading: NOTE });
});

describe('a photo', () => {
    it('gets its note on the stored row, after the push', async () => {
        const { fake, order } = setup();
        vi.mocked(sendPushToOrg).mockImplementation(async () => {
            order.push('push');
        });
        await handleInboundMedia(params(fake.client));

        expect(photoReadingMetadata).toHaveBeenCalledWith(ORG, MEDIA);
        expect(voiceTranscriptMetadata).not.toHaveBeenCalled();
        const [update] = updates(fake.calls);
        expect(update.payload).toEqual({ metadata: { photo_reading: NOTE } });
        expect(update.filters).toEqual([
            ['eq', 'org_id', ORG],
            ['eq', 'wa_message_id', WAMID],
        ]);
        expect(order.slice(-3)).toEqual(['insert whatsapp_messages', 'push', 'update whatsapp_messages']);
    });

    it('keeps only its caption as the text of the message, so the AI history never holds the note', async () => {
        const { fake } = setup();
        await handleInboundMedia(params(fake.client, { caption: ' ini buktinya kak ' }));
        const insert = fake.calls.find((c) => c.table === 'whatsapp_messages' && c.op === 'insert');
        expect(insert?.payload).toMatchObject({ role: 'user', content: 'ini buktinya kak', media_type: 'image', wa_message_id: WAMID });
        expect(insert?.payload).not.toHaveProperty('metadata');
        expect(updates(fake.calls)[0].payload).toEqual({ metadata: { photo_reading: NOTE } });
    });

    it('sent to another number of the business keeps that mark next to the note', async () => {
        const { fake } = setup();
        await handleInboundMedia(params(fake.client, { other: { ref: 'h0123456789', last4: '0002' } }));
        expect(updates(fake.calls)[0].payload).toEqual({ metadata: { other_number: 'h0123456789', photo_reading: NOTE } });
    });

    it('is left as it is when there is no note (feature off, a sticker, failure)', async () => {
        vi.mocked(photoReadingMetadata).mockResolvedValue(null);
        const { fake } = setup();
        await handleInboundMedia(params(fake.client));
        expect(updates(fake.calls)).toEqual([]);
    });

    it('delivered a second time is not read again', async () => {
        const { fake } = setup({ stored: true });
        await handleInboundMedia(params(fake.client));
        expect(downloadWhatsAppMedia).not.toHaveBeenCalled();
        expect(photoReadingMetadata).not.toHaveBeenCalled();
    });

    it('without a message id is stored but not read: there is no row to find again', async () => {
        const { fake } = setup();
        await handleInboundMedia(params(fake.client, { inboundWamid: null }));
        expect(fake.calls.some((c) => c.table === 'whatsapp_messages' && c.op === 'insert')).toBe(true);
        expect(photoReadingMetadata).not.toHaveBeenCalled();
    });
});

describe('other media', () => {
    it('a document and a video are not read', async () => {
        for (const kind of ['document', 'video']) {
            const { fake } = setup();
            await handleInboundMedia(params(fake.client, { kind, inboundWamid: `${WAMID}-${kind}` }));
            expect(updates(fake.calls)).toEqual([]);
        }
        expect(photoReadingMetadata).not.toHaveBeenCalled();
    });

    it('a voice note goes to the transcript, not to the photo reading', async () => {
        vi.mocked(downloadWhatsAppMedia).mockResolvedValue({ bytes: BYTES, mime: 'audio/ogg; codecs=opus', size: 3 });
        const { fake } = setup();
        await handleInboundMedia(params(fake.client, { kind: 'audio', isVoice: true }));
        expect(voiceTranscriptMetadata).toHaveBeenCalledTimes(1);
        expect(photoReadingMetadata).not.toHaveBeenCalled();
    });
});
