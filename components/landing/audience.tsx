import { Camera, Flower2, Gem, PartyPopper, Plane, UtensilsCrossed } from 'lucide-react'
import { Section, container } from './launch-ui/section'

// Takes the slot of Launch UI's logo strip. There are no client logos to show
// during the pilot, so it names who the product is for instead.
const kinds = [
    { label: 'Event organizer', icon: PartyPopper },
    { label: 'Wedding organizer', icon: Gem },
    { label: 'Katering', icon: UtensilsCrossed },
    { label: 'Dekorasi', icon: Flower2 },
    { label: 'Studio foto', icon: Camera },
    { label: 'Travel', icon: Plane },
] as const

export function Audience() {
    return (
        <Section className="py-10 sm:py-12 lg:py-14">
            <div className={`${container} flex flex-col items-center gap-6 text-center`}>
                <p className="text-sm font-medium text-muted-foreground">
                    Untuk usaha jasa yang menerima pesanan lewat WhatsApp
                </p>
                <ul className="grid grid-cols-2 gap-x-8 gap-y-4 text-left sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-x-10">
                    {kinds.map(({ label, icon: Icon }) => (
                        <li key={label} className="flex items-center gap-2.5 text-[0.9375rem] font-semibold">
                            <Icon aria-hidden="true" className="size-5 shrink-0 stroke-[1.5] text-q-kunyit" />
                            {label}
                        </li>
                    ))}
                </ul>
            </div>
        </Section>
    )
}
