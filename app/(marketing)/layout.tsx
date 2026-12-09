import type { ReactNode } from 'react'
import type { Metadata } from 'next'
import { SITE_URL } from '@/lib/site/config'

// Base URL for the marketing pages' canonical and Open Graph URLs. It lives on
// this layout, not on the page, because the file-based opengraph-image in this
// folder is resolved at the segment level, before the page's own metadata.
export const metadata: Metadata = { metadataBase: new URL(SITE_URL) }

export default function MarketingLayout({ children }: { children: ReactNode }) {
    return children
}
