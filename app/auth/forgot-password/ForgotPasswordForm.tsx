'use client';

import { useState } from 'react';
import Link from 'next/link';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, ArrowRight } from 'lucide-react';
import { Turnstile, TURNSTILE_ENABLED } from '@/components/auth/turnstile';
import { FIELD, CTA, FormAlert } from '@/components/auth/form-ui';
import { authErrorMessage } from '@/lib/auth/error-messages';

const SENT =
    'Kalau email itu terdaftar, link untuk membuat password baru sudah kami kirim. ' +
    'Cek inbox dan folder spam. Link hanya bisa dipakai sekali dan cepat kedaluwarsa.';

// Asks Supabase Auth to email a reset link (Reset Password template →
// /auth/confirm?type=recovery → /auth/set-password). No redirectTo: the
// template builds the link from the Site URL.
export function ForgotPasswordForm() {
    const [email, setEmail] = useState('');
    const [captchaToken, setCaptchaToken] = useState('');
    // Bumped after a failed attempt to mount a fresh Turnstile widget: a token
    // is single-use, so the spent one must not be sent again.
    const [captchaKey, setCaptchaKey] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [sent, setSent] = useState(false);
    const [loading, setLoading] = useState(false);
    const supabase = createClient();

    const canSubmit =
        email.trim().length > 0 &&
        (!TURNSTILE_ENABLED || captchaToken.length > 0) &&
        !loading;

    const failed = (message: string) => {
        setError(message);
        setCaptchaToken('');
        setCaptchaKey((k) => k + 1);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSubmit) return;
        setLoading(true);
        setError(null);
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(
                email.trim().toLowerCase(),
                captchaToken ? { captchaToken } : undefined,
            );
            // Only a CAPTCHA or network failure is shown. Every other outcome
            // (sent, unknown email, rate limit, ...) gets the same message, so
            // the page never reveals whether an account exists.
            if (error?.code === 'captcha_failed') {
                failed(authErrorMessage(error));
            } else if (isAuthRetryableFetchError(error)) {
                failed(authErrorMessage(null));
            } else {
                setSent(true);
            }
        } catch {
            failed(authErrorMessage(null));
        } finally {
            setLoading(false);
        }
    };

    if (sent) {
        return (
            <div className="space-y-5">
                <FormAlert kind="success">{SENT}</FormAlert>
                <Link
                    href="/login"
                    className="inline-block text-sm text-q-kunyit underline-offset-4 hover:underline"
                >
                    Kembali ke halaman masuk
                </Link>
            </div>
        );
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {error && <FormAlert kind="error">{error}</FormAlert>}

            <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                    id="email"
                    type="email"
                    placeholder="nama@bisnis.co.id"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className={FIELD}
                    required
                />
            </div>

            {TURNSTILE_ENABLED && <Turnstile key={captchaKey} onToken={setCaptchaToken} />}

            <Button type="submit" disabled={!canSubmit} className={CTA}>
                {loading ? (
                    <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Memproses...
                    </>
                ) : (
                    <>
                        Kirim link <ArrowRight className="ml-1 h-4 w-4" />
                    </>
                )}
            </Button>
        </form>
    );
}
