import { Bricolage_Grotesque, Plus_Jakarta_Sans } from 'next/font/google'

// Qissah's two typefaces, defined once so the landing page and the auth pages
// share one hosted copy of each (a second next/font call would host a second
// instance). Judul: Bricolage Grotesque, with the optical-size and width axes so
// display sizes can be drawn slightly condensed. Isi: Plus Jakarta Sans. Both
// self-hosted by next/font.
const display = Bricolage_Grotesque({
    subsets: ['latin'],
    axes: ['opsz', 'wdth'],
    variable: '--font-q-display',
})
const body = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-q-body' })

/**
 * Defines --font-q-display and --font-q-body. Goes on the element that carries
 * `.q-landing` (app/globals.css), which reads both.
 */
export const qissahFontVariables = `${display.variable} ${body.variable}`
