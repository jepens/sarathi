import { NextResponse, type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/proxy'
import { routeForHost } from '@/lib/site/host-routing'

// Next.js 16 "proxy" file convention (formerly middleware.ts). Runs on the
// Node.js runtime by default; the `runtime` config option is not allowed here.
export async function proxy(request: NextRequest) {
  // Host routing first: the marketing host (MARKETING_HOST, e.g. qissah.id)
  // serves only the landing page; every other path goes to the app host. The
  // host comes from the forwarded header because behind Easypanel/Traefik
  // request.url carries the internal address (see lib/utils/public-url.ts).
  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    request.headers.get('host')
  const route = routeForHost({
    host,
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    marketingHost: process.env.MARKETING_HOST,
    appOrigin: process.env.NEXT_PUBLIC_APP_URL,
  })
  if (route.action === 'redirect') {
    return NextResponse.redirect(new URL(route.location, request.url), route.status)
  }
  // The landing page needs no session: skip the Supabase round trip.
  if (route.action === 'serve') return NextResponse.next()

  return await updateSession(request)
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api          (API routes — each handler does its own auth via
     *                 requireOrgContext(); webhooks like /api/webhook/whatsapp
     *                 must not be redirected to /login and don't carry user
     *                 cookies)
     * - _next/static (static files)
     * - _next/image  (image optimization files)
     * - favicon.ico  (favicon file)
     * - image extensions (svg, png, jpg, jpeg, gif, webp)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
