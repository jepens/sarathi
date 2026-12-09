import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';

// The OpenAI models Qissah calls, in one place. OpenAI stops the gpt-4o
// and gpt-4o-mini snapshots on 2027-01-14 (developers.openai.com/api/docs/
// deprecations), so the names and the request parameters that differ between
// model generations live here instead of at each call site.
//
// gpt-6-luna was chosen with the model eval (lib/ai/__evals__; 2026-12-08: it
// passed every check in 10 runs of each of the 33 conversations). Run that
// eval for the candidate before changing a model here.

/** The customer-facing reply (lib/ai/rag.ts), with tools. */
export const REPLY_MODEL = 'gpt-6-luna';

/** Short internal summaries (older conversation turns, the FNA summary). */
export const SUMMARY_MODEL = 'gpt-6-luna';

/**
 * A customer's voice note as text for the team (lib/whatsapp/voice-transcript.ts).
 * The older transcription models (whisper-1, gpt-4o-transcribe,
 * gpt-4o-mini-transcribe) are shut down on 2027-02-26.
 */
export const TRANSCRIBE_MODEL = 'gpt-transcribe';

/** A customer's photo as a short note for the team (lib/whatsapp/photo-reading.ts). */
export const PHOTO_MODEL = 'gpt-6-luna';

// gpt-4o and earlier: no reasoning_effort, and the output cap is `max_tokens`.
// Only the eval's gpt-4o baseline and a rollback need this; it can go once
// those models are shut down.
function isLegacyChatModel(model: string): boolean {
    return /^gpt-4/.test(model);
}

export interface ChatRequestOptions {
    temperature: number;
    /** Cap on the generated tokens. */
    maxTokens?: number;
}

/**
 * The model-dependent part of a Chat Completions request.
 *
 * From the GPT-5.4 generation on, Chat Completions accepts function tools only
 * with reasoning_effort 'none', and the output cap is `max_completion_tokens`
 * (probed 2026-12-08: gpt-6-luna and gpt-6.1-terra answer 400 to tools without
 * it and to `max_tokens`; both accept `temperature` at 'none').
 */
export function chatRequest(
    model: string,
    messages: ChatCompletionMessageParam[],
    { temperature, maxTokens }: ChatRequestOptions,
) {
    if (isLegacyChatModel(model)) {
        return {
            model,
            messages,
            temperature,
            ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        };
    }
    return {
        model,
        messages,
        temperature,
        reasoning_effort: 'none' as const,
        ...(maxTokens !== undefined ? { max_completion_tokens: maxTokens } : {}),
    };
}
