'use client' // Error boundaries must be Client Components

import { ErrorStatus } from '@/components/site/error-status'

// Root-segment error boundary. It also catches errors thrown by
// app/dashboard/layout.tsx — e.g. when the session could not be verified right
// now (Auth unreachable). That case must NOT redirect to /login (the proxy may
// still see a session and bounce back → redirect loop), so the layout throws
// and the user lands here with a retry.
export default function ErrorPage({
    error,
    retry,
}: {
    error: Error & { digest?: string }
    retry: () => void
}) {
    return <ErrorStatus error={error} retry={retry} />
}
