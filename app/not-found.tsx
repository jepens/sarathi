import type { Metadata } from 'next'
import Link from 'next/link'
import { StatusPage, statusAction } from '@/components/site/status-page'

export const metadata: Metadata = { title: 'Halaman tidak ditemukan · Qissah' }

// Every address the app does not know, signed in or not. "Ke Beranda" works for
// both: without a session the dashboard sends the visitor on to the login page.
export default function NotFound() {
    return (
        <StatusPage
            eyebrow="Kode 404"
            title="Halaman tidak ditemukan"
            actions={
                <Link href="/dashboard" className={statusAction.primary}>
                    Ke Beranda
                </Link>
            }
        >
            Alamat ini tidak ada di Qissah. Mungkin tautannya salah ketik, atau halamannya sudah dipindahkan.
        </StatusPage>
    )
}
