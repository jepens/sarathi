import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stored voice note gets its transcript (org feature voice_notes, D52):
// after the row, the unread bump and the push, on the row itself, and only
// for a voice note. The transcription is replaced. Fake numbers and ids only.

vi.mock('@/lib/whatsapp/client', () => ({ downloadWhatsAppMedia: vi.fn() }));
vi.mock('@/lib/whatsapp/voice-transcript', () => ({ voiceTranscriptMetadata: vi.fn() }));
vi.mock('@/lib/whatsapp/photo-reading', () => ({ photoReadingMetadata: vi.fn(async () => null) }));
vi.mock('@/lib/notifications/web-push', () => ({ sendPushToOrg: vi.fn(async () => {}) }));
vi.mock('@/lib/whatsapp/history', () => ({ logSystemMessage: vi.fn(async () => ({ status: 'stored' })) }));
vi.mock('@/lib/utils/logger', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/utils/logger')>()),
    whatsappLogger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { downloadWhatsAppMedia } from '@/lib/whatsapp/client';
import { voiceTranscriptMetadata } from '@/lib/whatsapp/voice-transcript';
import { sendPushToOrg } from '@/lib/notifications/web-push';
import { handleInboundMedia } from '@/lib/whatsapp/webhook/handlers/media';
import { makeFakeSupabase, type FakeCall } from '@/lib/whatsapp/__tests__/fakeSupabase';
import type { WaCreds } from '@/lib/whatsapp/wa-creds';

const ORG = '00000000-0000-4000-8000-00000000000a';
const PHONE = '620000000001';
const WAMID = 'wamid.UJI-PESAN-SUARA-1';
const BYTES = new Uint8Array([1, 2, 3]);
const MEDIA = { bytes: BYTES, mime: 'audio/ogg; codecs=opus', size: 3 };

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
        kind: 'audio',
        mediaId: 'media-1',
        caption: null,
        filename: null,
        isVoice: true,
        other: null,
        ...over,
    }) as Parameters<typeof handleInboundMedia>[0];

const updates = (calls: FakeCall[]) => calls.filter((c) => c.table === 'whatsapp_messages' && c.op === 'update');

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(downloadWhatsAppMedia).mockResolvedValue(MEDIA);
    vi.mocked(voiceTranscriptMetadata).mockResolvedValue({ transcript: 'Halo kak, mau tanya jadwal.' });
});

describe('a voice note', () => {
    it('gets its transcript on the stored row, after the push', async () => {
        const { fake, order } = setup();
        vi.mocked(sendPushToOrg).mockImplementation(async () => {
            order.push('push');
        });
        await handleInboundMedia(params(fake.client));

        expect(voiceTranscriptMetadata).toHaveBeenCalledWith(ORG, MEDIA);
        const [update] = updates(fake.calls);
        expect(update.payload).toEqual({ metadata: { transcript: 'Halo kak, mau tanya jadwal.' } });
        expect(update.filters).toEqual([
            ['eq', 'org_id', ORG],
            ['eq', 'wa_message_id', WAMID],
        ]);
        expect(order.slice(-3)).toEqual(['insert whatsapp_messages', 'push', 'update whatsapp_messages']);

        // The row itself is stored as before: no text, so the AI history skips it.
        const insert = fake.calls.find((c) => c.table === 'whatsapp_messages' && c.op === 'insert');
        expect(insert?.payload).toMatchObject({ role: 'user', content: '', media_type: 'audio', wa_message_id: WAMID });
        expect(insert?.payload).not.toHaveProperty('metadata');
    });

    it('sent to another number of the business keeps that mark next to the transcript', async () => {
        const { fake } = setup();
        await handleInboundMedia(params(fake.client, { other: { ref: 'h0123456789', last4: '0002' } }));
        expect(updates(fake.calls)[0].payload).toEqual({
            metadata: { other_number: 'h0123456789', transcript: 'Halo kak, mau tanya jadwal.' },
        });
    });

    it('that is too long gets the note instead', async () => {
        vi.mocked(voiceTranscriptMetadata).mockResolvedValue({ transcript_skipped: 'too_long' });
        const { fake } = setup();
        await handleInboundMedia(params(fake.client));
        expect(updates(fake.calls)[0].payload).toEqual({ metadata: { transcript_skipped: 'too_long' } });
    });

    it('is left as it is when there is no transcript (feature off, nothing heard, failure)', async () => {
        vi.mocked(voiceTranscriptMetadata).mockResolvedValue(null);
        const { fake } = setup();
        await handleInboundMedia(params(fake.client));
        expect(updates(fake.calls)).toEqual([]);
    });

    it('delivered a second time is not transcribed again', async () => {
        const { fake } = setup({ stored: true });
        await handleInboundMedia(params(fake.client));
        expect(downloadWhatsAppMedia).not.toHaveBeenCalled();
        expect(voiceTranscriptMetadata).not.toHaveBeenCalled();
    });
});

describe('other media', () => {
    it('an audio file that is not a voice note is not transcribed', async () => {
        const { fake } = setup();
        await handleInboundMedia(params(fake.client, { isVoice: false }));
        expect(voiceTranscriptMetadata).not.toHaveBeenCalled();
        expect(updates(fake.calls)).toEqual([]);
    });

    it('a photo is not transcribed', async () => {
        vi.mocked(downloadWhatsAppMedia).mockResolvedValue({ bytes: BYTES, mime: 'image/jpeg', size: 3 });
        const { fake } = setup();
        await handleInboundMedia(params(fake.client, { kind: 'image', isVoice: false }));
        expect(voiceTranscriptMetadata).not.toHaveBeenCalled();
    });
});
