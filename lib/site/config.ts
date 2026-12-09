// Public facts about the marketing site (qissah.id), kept in one place so the
// landing page, its metadata and the tests agree.

export const SITE_URL = 'https://qissah.id'
export const SITE_NAME = 'Qissah'

// TODO(owner) before merge: the Qissah team's WhatsApp number, digits only with
// the country code (wa.me format, e.g. 62812xxxxxxx). The value below is a
// placeholder and reaches nobody.
export const TEAM_WHATSAPP = '620000000000'

// TODO(owner) before merge: public contact address for the footer. While null
// the footer shows no email at all rather than an invented one.
export const CONTACT_EMAIL: string | null = null

// Legal entity behind the service (docs/legal, D30).
export const LEGAL_ENTITY = 'PT Sailendra Dua Sejahtera'
export const LEGAL_CITY = 'Jakarta Timur'

// Existing customers sign in on the app host. Relative when the app origin is
// not configured (local dev), so the link still works there.
export const LOGIN_URL = `${(process.env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/+$/, '')}/login`

/**
 * Click-to-chat link to the team. `source` names the button that was pressed
 * and travels in the prefilled message, so the team can see where a lead came
 * from without any analytics on the page.
 */
export function waLink(source: string): string {
    const text = `Halo Qissah, saya ingin tahu lebih lanjut untuk usaha saya. (qissah.id · ${source})`
    return `https://wa.me/${TEAM_WHATSAPP}?text=${encodeURIComponent(text)}`
}
