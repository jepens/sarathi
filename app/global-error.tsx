'use client' // Error boundaries must be Client Components

import './globals.css'
import { ErrorStatus } from '@/components/site/error-status'

// Catches an error in the root layout itself, which app/error.tsx cannot: it
// replaces that layout, so it brings its own <html> and <body> and the global
// stylesheet.
export default function GlobalError({
    error,
    retry,
}: {
    error: Error & { digest?: string }
    retry: () => void
}) {
    return (
        <html lang="id">
            <body>
                <title>Terjadi gangguan · Qissah</title>
                <ErrorStatus error={error} retry={retry} hardLinks />
            </body>
        </html>
    )
}
