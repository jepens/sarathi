// Which host serves what, decided before the session proxy runs.
//
// One Next app answers two hosts: the marketing host (qissah.id) shows only the
// landing page, and the app host (app.qissah.id) shows the product. Login must
// never render on the marketing host: Turnstile and the Supabase redirect URLs
// only allow the app host, and session cookies are host-only.
//
// Pure on purpose (no Next imports) so it is unit-tested without a server.

export type HostRoute =
    // Run the normal session proxy (today's behaviour).
    | { action: 'pass' }
    // Marketing page: serve as is, no session work.
    | { action: 'serve' }
    | { action: 'redirect'; location: string; status: 307 | 308 }

// The only paths the marketing host serves itself. Static assets, fonts and
// images never reach the proxy (see the matcher in proxy.ts).
const MARKETING_PATHS = new Set(['/', '/robots.txt'])

export type HostRouteInput = {
    host: string | null | undefined
    pathname: string
    search: string
    // MARKETING_HOST, e.g. "qissah.id". Unset means no host routing at all.
    marketingHost: string | null | undefined
    // NEXT_PUBLIC_APP_URL, e.g. "https://app.qissah.id".
    appOrigin: string | null | undefined
}

function normalizeHost(value: string | null | undefined): string {
    return (value ?? '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
}

function hostOfOrigin(origin: string): string {
    try {
        return normalizeHost(new URL(origin).host)
    } catch {
        return ''
    }
}

export function routeForHost(input: HostRouteInput): HostRoute {
    const marketing = normalizeHost(input.marketingHost)
    if (!marketing) return { action: 'pass' }

    const host = normalizeHost(input.host)
    const path = `${input.pathname}${input.search}`

    // 308: www is never anything but an alias of the apex.
    if (host === `www.${marketing}`) {
        return { action: 'redirect', location: `https://${marketing}${path}`, status: 308 }
    }

    if (host === marketing) {
        if (MARKETING_PATHS.has(input.pathname)) return { action: 'serve' }
        const appOrigin = (input.appOrigin ?? '').trim().replace(/\/+$/, '')
        // No usable app origin, or it points back at the marketing host:
        // redirecting would loop or go nowhere, so fall back to today's
        // behaviour.
        const appHost = hostOfOrigin(appOrigin)
        if (!appHost || appHost === marketing) return { action: 'pass' }
        // 307, not 308: paths such as /privasi may become marketing pages
        // later and a cached permanent redirect would hide them.
        return { action: 'redirect', location: `${appOrigin}${path}`, status: 307 }
    }

    // Any other host is the app: its root has no page of its own.
    if (input.pathname === '/') return { action: 'redirect', location: '/login', status: 307 }
    return { action: 'pass' }
}
