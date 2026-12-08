import type { Metadata, Viewport } from 'next'
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from 'next/font/google'
import { SITE_NAME } from '@/lib/site/config'
import { container } from '@/components/landing/launch-ui/section'
import { SiteHeader } from '@/components/landing/site-header'
import { Hero } from '@/components/landing/hero'
import { Audience } from '@/components/landing/audience'
import { HowItWorks } from '@/components/landing/how-it-works'
import { Features } from '@/components/landing/features'
import { HonestAi } from '@/components/landing/honest-ai'
import { GettingStarted } from '@/components/landing/getting-started'
import { Faq } from '@/components/landing/faq'
import { SiteFooter } from '@/components/landing/site-footer'

// The public landing page, served at "/" (on qissah.id in production; see
// lib/site/host-routing.ts). The (marketing) folder is a route group holding
// only this page, so its metadata and Open Graph image stay off the app's
// routes. A server component with no client JavaScript of its own. The layout
// is adapted from the Launch UI template (MIT, components/landing/launch-ui).

// Judul: Bricolage Grotesque, with the optical-size and width axes so display
// sizes can be drawn slightly condensed. Isi: Plus Jakarta Sans. Both
// self-hosted by next/font.
const display = Bricolage_Grotesque({
    subsets: ['latin'],
    axes: ['opsz', 'wdth'],
    variable: '--font-q-display',
})
const body = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-q-body' })

const title = `${SITE_NAME}: asisten AI di WhatsApp untuk usaha jasa`
const description =
    'Qissah membalas calon pelanggan di nomor WhatsApp usaha Anda dari info yang Anda berikan, mencatat setiap calon pesanan, dan menyerahkan percakapan ke Anda saat perlu manusia.'

// metadataBase (https://qissah.id) comes from ./layout.tsx.
export const metadata: Metadata = {
    title,
    description,
    applicationName: SITE_NAME,
    alternates: { canonical: '/' },
    // The root layout marks the app noindex; this page is the public one.
    robots: { index: true, follow: true },
    // The landing page is not the installable app: drop the PWA manifest and
    // the iOS web-app tags the root layout sets for the dashboard.
    manifest: null,
    appleWebApp: null,
    openGraph: {
        type: 'website',
        url: '/',
        siteName: SITE_NAME,
        locale: 'id_ID',
        title,
        description,
    },
    twitter: { card: 'summary_large_image', title, description },
}

// The page has one fixed dark palette, so the browser chrome matches "malam"
// (--q-malam) whatever the device theme.
export const viewport: Viewport = { themeColor: '#0b0e22' }

export default function LandingPage() {
    return (
        <div className={`q-landing ${display.variable} ${body.variable} min-h-dvh antialiased`}>
            {/* Dashed guides at the edges of the content width, as in Launch UI. */}
            <div aria-hidden="true" className="pointer-events-none fixed inset-0 hidden min-[1320px]:block">
                <div className={`${container} h-full border-x border-dashed border-border/10`} />
            </div>
            <SiteHeader />
            <main>
                <Hero />
                <Audience />
                <HowItWorks />
                <Features />
                <HonestAi />
                <GettingStarted />
                <Faq />
            </main>
            <SiteFooter />
        </div>
    )
}
