'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Loader2, ArrowRight } from 'lucide-react';
import { CTA, FormAlert, PasswordInput } from '@/components/auth/form-ui';
import { authErrorMessage, MIN_PASSWORD_LENGTH } from '@/lib/auth/error-messages';

// No CAPTCHA here: PUT /auth/v1/user is not CAPTCHA-protected, and the user
// is already signed in through the email link. GoTrue signs the user's other
// sessions out when the password changes.
export function SetPasswordForm() {
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const router = useRouter();
    const supabase = createClient();

    const tooShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH;
    const mismatch = confirm.length > 0 && confirm !== password;
    const canSubmit =
        password.length >= MIN_PASSWORD_LENGTH && confirm === password && !loading;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSubmit) return;
        setLoading(true);
        setError(null);
        try {
            const { error } = await supabase.auth.updateUser({ password });
            if (error) {
                setError(authErrorMessage(error));
            } else {
                router.replace('/dashboard');
                router.refresh();
            }
        } catch {
            setError(authErrorMessage(null));
        } finally {
            setLoading(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {error && <FormAlert kind="error">{error}</FormAlert>}

            <div className="space-y-2">
                <Label htmlFor="password">Password baru</Label>
                <PasswordInput
                    id="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    invalid={tooShort}
                />
                <p className={`text-xs ${tooShort ? 'text-[#F87171]' : 'text-muted-foreground'}`}>
                    Minimal {MIN_PASSWORD_LENGTH} karakter, berisi huruf dan angka.
                </p>
            </div>

            <div className="space-y-2">
                <Label htmlFor="confirm">Ulangi password</Label>
                <PasswordInput
                    id="confirm"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    autoComplete="new-password"
                    invalid={mismatch}
                />
                {mismatch && <p className="text-xs text-[#F87171]">Password tidak sama.</p>}
            </div>

            <Button type="submit" disabled={!canSubmit} className={CTA}>
                {loading ? (
                    <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Menyimpan...
                    </>
                ) : (
                    <>
                        Simpan password <ArrowRight className="ml-1 h-4 w-4" />
                    </>
                )}
            </Button>
        </form>
    );
}
