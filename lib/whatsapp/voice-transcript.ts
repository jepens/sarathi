import { TRANSCRIBE_MODEL } from '@/lib/ai/models';
import { getOpenAIApiKey } from '@/lib/settings/app-settings';
import { getOrgFeature } from '@/lib/settings/org-features';
import { whatsappLogger } from '@/lib/utils/logger';
import { sanitizeForPg } from '@/lib/whatsapp/webhook/payload';

// A customer's voice note as text, for the team (org feature `voice_notes`,
// owner decision D52, 2026-12-09). The recording goes to OpenAI's
// transcription endpoint and the text is kept in the message row's metadata,
// where the chat shows it under the player. It is for the team only: the AI
// does not answer a voice note and never reads the transcript (the reply
// history is built from `content`, which stays empty).
//
// Limits (owner decision): recordings of up to 5 minutes. The length is read
// from the recording itself; the size cap covers a file whose length cannot be
// read or is not what its header says. A longer recording is kept and played
// as before, with a note instead of a transcript.

export const VOICE_TRANSCRIPT_MAX_SECONDS = 300;
/** About 53 kbit/s over 5 minutes; a WhatsApp voice note uses well under half of that. */
export const VOICE_TRANSCRIPT_MAX_BYTES = 2 * 1024 * 1024;
/** Five minutes of fast speech is about 6,000 characters. */
const TRANSCRIPT_MAX_CHARS = 8000;
const REQUEST_TIMEOUT_MS = 60_000;

/** What a voice note's row carries in whatsapp_messages.metadata, next to any other key. */
export type VoiceTranscriptMetadata = { transcript: string } | { transcript_skipped: 'too_long' };

/**
 * The length in seconds of an Ogg Opus recording, or null when it cannot be
 * read. The last page's granule position counts the samples up to the end of
 * the stream, at 48 kHz for every Opus stream (RFC 7845, section 4).
 */
export function oggOpusSeconds(bytes: Uint8Array): number | null {
    // An Ogg page header is 27 bytes: "OggS", version 0, flags, then the
    // 8-byte granule position (little-endian) at offset 6.
    for (let i = bytes.length - 27; i >= 0; i--) {
        if (bytes[i] !== 0x4f || bytes[i + 1] !== 0x67 || bytes[i + 2] !== 0x67 || bytes[i + 3] !== 0x53 || bytes[i + 4] !== 0) {
            continue;
        }
        const granule = new DataView(bytes.buffer, bytes.byteOffset + i + 6, 8).getBigInt64(0, true);
        // -1 marks a page on which no packet ends; 0 is a header page.
        return granule > BigInt(0) ? Number(granule) / 48000 : null;
    }
    return null;
}

/**
 * The metadata to add to a stored voice note: its transcript, or the note that
 * it is too long. Null when nothing is added: the org's feature is off, the
 * recording is not Ogg (every WhatsApp voice note is), nothing was heard, or
 * the transcription failed (logged; the team plays the recording as before).
 * Never throws.
 */
export async function voiceTranscriptMetadata(
    orgId: string,
    media: { bytes: Uint8Array; mime: string; size: number },
): Promise<VoiceTranscriptMetadata | null> {
    try {
        if (!(await getOrgFeature(orgId, 'voice_notes')).enabled) return null;
        if (media.mime.split(';', 1)[0].trim().toLowerCase() !== 'audio/ogg') return null;

        const seconds = oggOpusSeconds(media.bytes);
        if (media.size > VOICE_TRANSCRIPT_MAX_BYTES || (seconds !== null && seconds > VOICE_TRANSCRIPT_MAX_SECONDS)) {
            return { transcript_skipped: 'too_long' };
        }

        const { default: OpenAI, toFile } = await import('openai');
        const openai = new OpenAI({ apiKey: await getOpenAIApiKey() });
        // Not an inline literal: gpt-transcribe takes `languages` (the languages
        // the recording may be in) where the older models took `language`, and
        // the SDK's types (6.9.1) do not list it yet.
        const request = {
            model: TRANSCRIBE_MODEL,
            file: await toFile(media.bytes, 'pesan-suara.ogg', { type: 'audio/ogg' }),
            languages: ['id', 'en'],
        };
        const result = await openai.audio.transcriptions.create(request, { timeout: REQUEST_TIMEOUT_MS, maxRetries: 1 });

        const transcript = sanitizeForPg(typeof result.text === 'string' ? result.text : '')
            .trim()
            .slice(0, TRANSCRIPT_MAX_CHARS);
        // The length only: the text is the customer's and stays out of the log.
        whatsappLogger.info(`Voice note transcribed: ${seconds === null ? 'unknown' : Math.round(seconds)} s of audio, ${transcript.length} characters`);
        return transcript ? { transcript } : null;
    } catch (err) {
        // The error's name, status and code only: an API error object also
        // holds the request and response headers.
        const e = (err ?? {}) as { name?: unknown; status?: unknown; code?: unknown };
        whatsappLogger.error('Voice note transcription failed', { name: e.name, status: e.status, code: e.code });
        return null;
    }
}
