import { beforeEach, describe, expect, it, vi } from 'vitest';

// A customer's voice note as text for the team (org feature voice_notes, D52).
// OpenAI is replaced: these tests pin when a recording is sent, what the
// request holds and what comes back for the message row. Fake recordings only.

const h = vi.hoisted(() => ({
    enabled: true,
    create: vi.fn(),
    toFile: vi.fn(async (bytes: Uint8Array, name: string, options: { type: string }) => ({ bytes, name, type: options.type })),
    info: vi.fn(),
    error: vi.fn(),
}));

vi.mock('openai', () => ({
    default: class {
        audio = { transcriptions: { create: h.create } };
    },
    toFile: h.toFile,
}));
vi.mock('@/lib/settings/app-settings', () => ({ getOpenAIApiKey: async () => 'kunci-uji' }));
vi.mock('@/lib/settings/org-features', () => ({
    getOrgFeature: vi.fn(async () => ({ enabled: h.enabled, config: h.enabled ? {} : null })),
}));
vi.mock('@/lib/utils/logger', () => ({ whatsappLogger: { info: h.info, error: h.error } }));

import { getOrgFeature } from '@/lib/settings/org-features';
import {
    VOICE_TRANSCRIPT_MAX_BYTES,
    VOICE_TRANSCRIPT_MAX_SECONDS,
    oggOpusSeconds,
    voiceTranscriptMetadata,
} from '@/lib/whatsapp/voice-transcript';

const ORG = '00000000-0000-4000-8000-00000000000a';

/** One Ogg page header (27 bytes) with the given granule position, plus some payload. */
function oggPage(granule: bigint, payload = 40): Uint8Array {
    const page = new Uint8Array(27 + payload);
    page.set([0x4f, 0x67, 0x67, 0x53, 0]); // "OggS", version 0
    new DataView(page.buffer).setBigInt64(6, granule, true);
    return page;
}

function concat(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}

/** A recording of `seconds`: two header pages (granule 0), then the audio. */
function recording(seconds: number): Uint8Array {
    return concat(oggPage(BigInt(0)), oggPage(BigInt(0)), oggPage(BigInt(Math.round(seconds * 48000))));
}

const voice = (bytes: Uint8Array, mime = 'audio/ogg; codecs=opus') => ({ bytes, mime, size: bytes.byteLength });

beforeEach(() => {
    vi.clearAllMocks();
    h.enabled = true;
    h.create.mockResolvedValue({ text: 'Halo kak, mau tanya paket untuk 30 orang.' });
});

describe('oggOpusSeconds', () => {
    it('reads the length from the last page, at 48 kHz', () => {
        expect(oggOpusSeconds(recording(12))).toBe(12);
        expect(oggOpusSeconds(recording(0.5))).toBe(0.5);
    });

    it('reads a view that starts inside a larger buffer', () => {
        const padded = concat(new Uint8Array(100), recording(7));
        expect(oggOpusSeconds(padded.subarray(100))).toBe(7);
    });

    it('answers null when there is no page, or the last one carries no position', () => {
        expect(oggOpusSeconds(new Uint8Array(0))).toBeNull();
        expect(oggOpusSeconds(new Uint8Array(500))).toBeNull();
        expect(oggOpusSeconds(concat(oggPage(BigInt(48000)), oggPage(BigInt(-1))))).toBeNull();
        expect(oggOpusSeconds(oggPage(BigInt(0)))).toBeNull();
    });
});

describe('voiceTranscriptMetadata', () => {
    it('sends the recording to the transcription model and answers the text', async () => {
        const bytes = recording(20);
        await expect(voiceTranscriptMetadata(ORG, voice(bytes))).resolves.toEqual({
            transcript: 'Halo kak, mau tanya paket untuk 30 orang.',
        });

        expect(getOrgFeature).toHaveBeenCalledWith(ORG, 'voice_notes');
        expect(h.toFile).toHaveBeenCalledWith(bytes, 'pesan-suara.ogg', { type: 'audio/ogg' });
        expect(h.create).toHaveBeenCalledTimes(1);
        const [request, options] = h.create.mock.calls[0];
        expect(request).toEqual({
            model: 'gpt-transcribe',
            file: { bytes, name: 'pesan-suara.ogg', type: 'audio/ogg' },
            languages: ['id', 'en'],
        });
        expect(options).toEqual({ timeout: 60_000, maxRetries: 1 });
    });

    it('does nothing while the org has the feature off', async () => {
        h.enabled = false;
        await expect(voiceTranscriptMetadata(ORG, voice(recording(20)))).resolves.toBeNull();
        expect(h.create).not.toHaveBeenCalled();
    });

    it('leaves a recording that is not Ogg alone', async () => {
        await expect(voiceTranscriptMetadata(ORG, voice(recording(20), 'audio/mpeg'))).resolves.toBeNull();
        expect(h.create).not.toHaveBeenCalled();
    });

    it('does not send a recording of more than 5 minutes', async () => {
        await expect(voiceTranscriptMetadata(ORG, voice(recording(VOICE_TRANSCRIPT_MAX_SECONDS + 1)))).resolves.toEqual({
            transcript_skipped: 'too_long',
        });
        expect(h.create).not.toHaveBeenCalled();

        // Exactly 5 minutes still goes.
        await expect(voiceTranscriptMetadata(ORG, voice(recording(VOICE_TRANSCRIPT_MAX_SECONDS)))).resolves.toHaveProperty('transcript');
    });

    it('does not send a file above the size cap, whatever length it claims', async () => {
        const big = concat(new Uint8Array(VOICE_TRANSCRIPT_MAX_BYTES), recording(10));
        await expect(voiceTranscriptMetadata(ORG, voice(big))).resolves.toEqual({ transcript_skipped: 'too_long' });
        expect(h.create).not.toHaveBeenCalled();
    });

    it('sends a small recording whose length cannot be read', async () => {
        await expect(voiceTranscriptMetadata(ORG, voice(new Uint8Array(2000)))).resolves.toHaveProperty('transcript');
    });

    it('answers null when nothing was heard', async () => {
        h.create.mockResolvedValue({ text: '  \n ' });
        await expect(voiceTranscriptMetadata(ORG, voice(recording(3)))).resolves.toBeNull();
    });

    it('cleans the text for the database and caps its length', async () => {
        h.create.mockResolvedValue({ text: `  Halo\u0000 kak ${'a'.repeat(9000)}` });
        const result = await voiceTranscriptMetadata(ORG, voice(recording(60)));
        const text = (result as { transcript: string }).transcript;
        expect(text.startsWith('Halo')).toBe(true);
        expect(text).not.toContain('\u0000');
        expect(text.length).toBe(8000);
    });

    it('answers null when the transcription fails, and logs no more than the error code', async () => {
        h.create.mockRejectedValue(
            Object.assign(new Error('isi pesan galat dari server'), { status: 429, code: 'rate_limit_exceeded', headers: { 'x-request-id': 'req_1' } }),
        );
        await expect(voiceTranscriptMetadata(ORG, voice(recording(20)))).resolves.toBeNull();
        expect(h.error).toHaveBeenCalledWith('Voice note transcription failed', {
            name: 'Error',
            status: 429,
            code: 'rate_limit_exceeded',
        });
    });

    it('keeps the transcript out of the log', async () => {
        await voiceTranscriptMetadata(ORG, voice(recording(20)));
        expect(h.info).toHaveBeenCalledWith('Voice note transcribed: 20 s of audio, 41 characters');
    });
});
