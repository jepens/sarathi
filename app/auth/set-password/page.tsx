import { redirect } from 'next/navigation';
import { AuthShell, authViewport } from '@/components/auth/auth-shell';
import { requireUserContext } from '@/lib/settings/org-context';
import { SetPasswordForm } from './SetPasswordForm';

export const viewport = authViewport;

// Where invite and password-reset links land (/auth/confirm forces it). The
// link already signed the user in, so only a session is needed — no org
// membership. It lives under /auth/ (not /login*): the proxy leaves /auth/*
// public and still refreshes the session there.
export default async function SetPasswordPage() {
    const access = await requireUserContext();
    // Same no-loop rule as the dashboard layout: redirect only when there is
    // genuinely no session (401). If the session could not be verified right
    // now (503) throw, so app/error.tsx offers a retry.
    if (!access.ok && access.status === 401) redirect('/login');
    if (!access.ok) throw new Error(access.error);

    return (
        <AuthShell
            eyebrow="Akun"
            title="Buat password"
            subtitle="Password ini dipakai untuk masuk ke Qissah."
        >
            <SetPasswordForm />
        </AuthShell>
    );
}
