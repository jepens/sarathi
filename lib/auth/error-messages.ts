// Indonesian text for Supabase Auth errors shown on the auth pages (login,
// set password, forgot password). GoTrue's own English message is never
// shown: it is not translated, and some of it is too technical for a user.

/**
 * Minimum password length. Mirrors the project's Auth policy (dashboard →
 * Authentication → Sign In / Providers → Email, and supabase/config.toml):
 * at least 8 characters with letters AND digits ("letters_digits").
 */
export const MIN_PASSWORD_LENGTH = 8;

const GENERIC = 'Terjadi kesalahan. Coba lagi.';
const RATE_LIMITED = 'Terlalu banyak percobaan. Tunggu beberapa menit, lalu coba lagi.';
const SESSION_ENDED = 'Sesi Anda sudah berakhir. Minta link baru lewat "Lupa password?".';

const BY_CODE = new Map<string, string>(Object.entries({
    invalid_credentials: 'Email atau password salah.',
    // GoTrue checks the password first, so only someone who typed the correct
    // password sees this; it reveals nothing about the account.
    email_not_confirmed:
        'Akun belum aktif. Buka link undangan di email Anda, atau pakai "Lupa password?".',
    captcha_failed: 'Verifikasi keamanan gagal. Coba lagi.',
    over_request_rate_limit: RATE_LIMITED,
    over_email_send_rate_limit: RATE_LIMITED,
    weak_password: `Password terlalu lemah: minimal ${MIN_PASSWORD_LENGTH} karakter, berisi huruf dan angka.`,
    same_password: 'Password baru harus berbeda dari password lama.',
    reauthentication_needed: SESSION_ENDED,
    // `session_not_found` never reaches us: auth-js rethrows it as
    // AuthSessionMissingError (no code), handled by name below.
    session_expired: SESSION_ENDED,
    refresh_token_not_found: SESSION_ENDED,
    otp_expired: SESSION_ENDED,
    user_banned: 'Akun ini dinonaktifkan. Hubungi tim Sarathi.',
}));

/** The Indonesian message for an auth-js error (by `name`, `code`, then `status`). */
export function authErrorMessage(
    error: { code?: string | null; status?: number | null; name?: string } | null | undefined,
): string {
    if (!error) return GENERIC;
    if (error.name === 'AuthSessionMissingError') return SESSION_ENDED;
    const byCode = error.code ? BY_CODE.get(error.code) : undefined;
    if (byCode) return byCode;
    if (error.status === 429) return RATE_LIMITED;
    if (error.status === 401) return SESSION_ENDED;
    return GENERIC;
}
