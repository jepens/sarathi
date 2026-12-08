import { describe, it, expect } from 'vitest';
import { chatRequest, REPLY_MODEL, SUMMARY_MODEL } from '@/lib/ai/models';

// The request parameters that differ between model generations (probed against
// the API on 2026-12-08): the models after gpt-4o take function tools on Chat
// Completions only with reasoning_effort 'none', and reject `max_tokens`.

const MESSAGES = [{ role: 'user' as const, content: 'halo' }];

describe('chatRequest', () => {
    it('a current model: reasoning_effort none, the cap as max_completion_tokens', () => {
        expect(chatRequest('gpt-6-luna', MESSAGES, { temperature: 0.3 })).toEqual({
            model: 'gpt-6-luna',
            messages: MESSAGES,
            temperature: 0.3,
            reasoning_effort: 'none',
        });
        expect(chatRequest('gpt-6.1-terra', MESSAGES, { temperature: 0.2, maxTokens: 300 })).toEqual({
            model: 'gpt-6.1-terra',
            messages: MESSAGES,
            temperature: 0.2,
            reasoning_effort: 'none',
            max_completion_tokens: 300,
        });
    });

    it('gpt-4o and gpt-4o-mini: no reasoning_effort, the cap as max_tokens', () => {
        expect(chatRequest('gpt-4o', MESSAGES, { temperature: 0.3 })).toEqual({
            model: 'gpt-4o',
            messages: MESSAGES,
            temperature: 0.3,
        });
        expect(chatRequest('gpt-4o-mini', MESSAGES, { temperature: 0.2, maxTokens: 300 })).toEqual({
            model: 'gpt-4o-mini',
            messages: MESSAGES,
            temperature: 0.2,
            max_tokens: 300,
        });
    });

    it('the models the app calls are not the ones OpenAI shuts down on 2027-01-14', () => {
        for (const model of [REPLY_MODEL, SUMMARY_MODEL]) {
            expect(model).not.toMatch(/^gpt-4/);
        }
    });
});
