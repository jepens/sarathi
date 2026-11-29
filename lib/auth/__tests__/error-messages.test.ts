import { describe, it, expect } from 'vitest';
import {
    AuthApiError,
    AuthRetryableFetchError,
    AuthSessionMissingError,
    AuthWeakPasswordError,
} from '@supabase/supabase-js';
import { authErrorMessage, MIN_PASSWORD_LENGTH } from '@/lib/auth/error-messages';

// The auth pages show only Indonesian text, never GoTrue's English message.
const GENERIC = 'Terjadi kesalahan. Coba lagi.';
const RATE_LIMITED = 'Terlalu banyak percobaan. Tunggu beberapa menit, lalu coba lagi.';
const SESSION_ENDED = 'Sesi Anda sudah berakhir. Minta link baru lewat "Lupa password?".';

const apiError = (code: string | undefined, status = 400) => new AuthApiError('English text from GoTrue', status, code);

describe('authErrorMessage', () => {
    it('the policy is 8 characters', () => {
        expect(MIN_PASSWORD_LENGTH).toBe(8);
    });

    const cases: [string, string][] = [
        ['invalid_credentials', 'Email atau password salah.'],
        ['email_not_confirmed', 'Akun belum aktif. Buka link undangan di email Anda, atau pakai "Lupa password?".'],
        ['captcha_failed', 'Verifikasi keamanan gagal. Coba lagi.'],
        ['over_request_rate_limit', RATE_LIMITED],
        ['over_email_send_rate_limit', RATE_LIMITED],
        ['weak_password', 'Password terlalu lemah: minimal 8 karakter, berisi huruf dan angka.'],
        ['same_password', 'Password baru harus berbeda dari password lama.'],
        ['reauthentication_needed', SESSION_ENDED],
        ['session_expired', SESSION_ENDED],
        ['refresh_token_not_found', SESSION_ENDED],
        ['otp_expired', SESSION_ENDED],
        ['user_banned', 'Akun ini dinonaktifkan. Hubungi tim Sarathi.'],
    ];
    for (const [code, text] of cases) {
        it(`maps ${code}`, () => {
            expect(authErrorMessage(apiError(code))).toBe(text);
        });
    }

    it('maps the weak-password error class auth-js throws', () => {
        const err = new AuthWeakPasswordError('Password should contain letters and digits', 422, ['characters']);
        expect(authErrorMessage(err)).toBe('Password terlalu lemah: minimal 8 karakter, berisi huruf dan angka.');
    });

    it('maps the AuthSessionMissingError auth-js throws for session_not_found or no local session', () => {
        expect(authErrorMessage(new AuthSessionMissingError())).toBe(SESSION_ENDED);
    });

    it('falls back on status 429 when the code is unknown', () => {
        expect(authErrorMessage(apiError(undefined, 429))).toBe(RATE_LIMITED);
    });

    it('falls back on status 401 when the code is unknown', () => {
        expect(authErrorMessage(apiError('something_new', 401))).toBe(SESSION_ENDED);
    });

    it('an unknown code, a fetch error, null and undefined give the generic text', () => {
        expect(authErrorMessage(apiError('something_new'))).toBe(GENERIC);
        expect(authErrorMessage(new AuthRetryableFetchError('Failed to fetch', 0))).toBe(GENERIC);
        expect(authErrorMessage(null)).toBe(GENERIC);
        expect(authErrorMessage(undefined)).toBe(GENERIC);
    });

    it('an Object.prototype key as code gives the generic text', () => {
        expect(authErrorMessage(apiError('constructor'))).toBe(GENERIC);
    });

    it('never returns the English GoTrue message', () => {
        for (const code of [...cases.map(([c]) => c), 'something_new', undefined]) {
            expect(authErrorMessage(apiError(code))).not.toContain('English text from GoTrue');
        }
    });
});
