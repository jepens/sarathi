import type { MetadataRoute } from 'next'

// Allow everything on purpose. What must stay out of search results (login,
// dashboard) is marked noindex in the root layout's metadata, and a crawler
// can only see that tag if robots.txt lets it fetch the page. The landing page
// overrides the tag with index: true.
export default function robots(): MetadataRoute.Robots {
    return { rules: { userAgent: '*', allow: '/' } }
}
