'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { StatusPage, statusAction } from '@/components/site/status-page'

/**
 * What both error boundaries show (app/error.tsx and app/global-error.tsx):
 * a retry first, because the cause is often temporary, then a way out.
 * `hardLinks` is for the global boundary, which replaces the root layout: a
 * full page load there, not a client transition into the tree that just broke.
 */
export function ErrorStatus({
    error,
    retry,
    hardLinks = false,
}: {
    error: Error & { digest?: string }
    retry: () => void
    hardLinks?: boolean
}) {
    useEffect(() => {
        console.error(error)
    }, [error])

    return (
        <StatusPage
            eyebrow="Gangguan sementara"
            title="Halaman ini belum bisa dimuat"
            actions={
                <>
                    <button type="button" onClick={() => retry()} className={statusAction.primary}>
                        Coba lagi
                    </button>
                    {hardLinks ? (
                        // A plain link on purpose: a full page load.
                        <a href="/dashboard" className={statusAction.secondary}>
                            Ke Beranda
                        </a>
                    ) : (
                        <Link href="/dashboard" className={statusAction.secondary}>
                            Ke Beranda
                        </Link>
                    )}
                </>
            }
            note={error.digest ? `Kalau terus terjadi, kabari tim Qissah dengan kode ini: ${error.digest}` : undefined}
        >
            Kami tidak dapat memuat halaman ini sekarang. Coba lagi sebentar lagi.
        </StatusPage>
    )
}
