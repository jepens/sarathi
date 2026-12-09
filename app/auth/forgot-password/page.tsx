import { AuthShell, authViewport } from '@/components/auth/auth-shell';
import { ForgotPasswordForm } from './ForgotPasswordForm';

export const viewport = authViewport;

// Public: not under /login*, so the proxy lets a signed-in user use it too
// (in 3.1 this is also the way to change a password).
export default function ForgotPasswordPage() {
    return (
        <AuthShell
            eyebrow="Lupa password"
            title="Atur ulang password"
            subtitle="Masukkan email akun Anda. Kami kirim link untuk membuat password baru."
        >
            <ForgotPasswordForm />
        </AuthShell>
    );
}
