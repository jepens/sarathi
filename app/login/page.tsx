import { AuthShell } from '@/components/auth/auth-shell';
import { LoginForm } from './LoginForm';

export default async function LoginPage({
    searchParams,
}: {
    searchParams: Promise<{ error?: string }>;
}) {
    const { error } = await searchParams;
    const initialError =
        error === 'confirm'
            ? 'Link tidak valid, sudah dipakai, atau sudah kedaluwarsa. Minta link baru lewat "Lupa password?", atau hubungi tim Sarathi.'
            : null;

    return (
        <AuthShell
            eyebrow="Masuk"
            title="Selamat datang kembali"
            subtitle="Lanjutkan mengelola lead dan acara Anda."
        >
            <LoginForm initialError={initialError} />
        </AuthShell>
    );
}
