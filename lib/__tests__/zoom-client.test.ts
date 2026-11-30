import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createZoomMeeting, type ZoomConfig } from '@/lib/zoom/client';

// The Zoom client books with the account it is given (resolveZoom per org) and
// caches each account's token on its own: one org's token is never sent for
// another org's account. Fake ids and secrets only.

const ACCOUNT_A: ZoomConfig = { accountId: 'acct-a', clientId: 'cid-a', clientSecret: 'secret-a', hostUser: 'host@a.test' };
const ACCOUNT_B: ZoomConfig = { accountId: 'acct-b', clientId: 'cid-b', clientSecret: 'secret-b', hostUser: 'host@b.test' };
const INPUT = { topic: 'PT Maju - Gathering', start: new Date('2030-06-04T07:00:00Z'), durationMin: 40 };

const fetchMock = vi.fn();
let tokenNo = 0;

beforeEach(() => {
    tokenNo = 0;
    fetchMock.mockReset().mockImplementation(async (url: string) => {
        if (url.startsWith('https://zoom.us/oauth/token')) {
            tokenNo += 1;
            return new Response(JSON.stringify({ access_token: `token-${tokenNo}`, expires_in: 3600 }), { status: 200 });
        }
        return new Response(JSON.stringify({ id: 1, join_url: 'https://zoom.example/j/1' }), { status: 201 });
    });
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const tokenCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('https://zoom.us/oauth/token'));
const createCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('https://api.zoom.us/'));

describe('createZoomMeeting', () => {
    it('caches the token per account: the same account twice fetches one token', async () => {
        await createZoomMeeting(ACCOUNT_A, INPUT);
        await createZoomMeeting(ACCOUNT_A, INPUT);
        expect(tokenCalls()).toHaveLength(1);
        expect(createCalls().map(([, init]) => init.headers.Authorization)).toEqual(['Bearer token-1', 'Bearer token-1']);
    });

    it("two accounts fetch two tokens, and each meeting is created with its own account's token and host", async () => {
        // Fresh accounts: the module cache from the test above holds acct-a only.
        const c: ZoomConfig = { ...ACCOUNT_B, accountId: 'acct-c', clientId: 'cid-c' };
        await createZoomMeeting(ACCOUNT_B, INPUT);
        await createZoomMeeting(c, INPUT);
        expect(tokenCalls().map(([url]) => String(url))).toEqual([
            'https://zoom.us/oauth/token?grant_type=account_credentials&account_id=acct-b',
            'https://zoom.us/oauth/token?grant_type=account_credentials&account_id=acct-c',
        ]);
        expect(tokenCalls()[0][1].headers.Authorization).toBe(`Basic ${Buffer.from('cid-b:secret-b').toString('base64')}`);
        expect(createCalls().map(([url, init]) => [String(url), init.headers.Authorization])).toEqual([
            ['https://api.zoom.us/v2/users/host%40b.test/meetings', 'Bearer token-1'],
            ['https://api.zoom.us/v2/users/host%40b.test/meetings', 'Bearer token-2'],
        ]);
    });
});
