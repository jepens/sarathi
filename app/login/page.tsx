import { AuthShell, authViewport } from '@/components/auth/auth-shell';
import { LoginForm } from './LoginForm';

export const viewport = authViewport;

export default async function LoginPage({
    searchParams,
}: {
    searchParams: Promise<{ error?: string }>;
}) {
    const { error } = await searchParams;
    const initialError =
        error === 'confirm'
            ? 'Link tidak valid, sudah dipakai, atau sudah kedaluwarsa. Minta link baru lewat "Lupa password?", atau hubungi tim Qissah.'
            : null;

    return (
        <AuthShell
            eyebrow="Masuk"
            title="Selamat datang kembali"
            subtitle="Lanjutkan mengelola chat dan pesanan Anda."
        >
            <LoginForm initialError={initialError} />
        </AuthShell>
    );
}
