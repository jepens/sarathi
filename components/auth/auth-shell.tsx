import type { Viewport } from 'next';
import { MessageSquare, ShieldCheck } from 'lucide-react';
import { qissahFontVariables } from '@/lib/site/fonts';
import { QissahWordmark } from '@/components/landing/qissah-mark';
import { Glow } from '@/components/landing/launch-ui/glow';
import { eyebrow as eyebrowText, glass } from '@/components/landing/launch-ui/section';

// The auth pages wear the landing page's identity, taken from the same sources
// rather than copied: the `.q-landing` scope in app/globals.css (palette, theme
// tokens, focus ring), the shared fonts and the Launch UI surfaces. Someone who
// follows "Masuk" from qissah.id stays in one place visually.

// Each auth page exports this as its `viewport`: the pages are night-blue
// (--q-malam) whatever the device theme, so the browser chrome is too.
export const authViewport: Viewport = { themeColor: '#0b0e22' };

// What is behind the door: the lead pipeline, with three of the dashboard's own
// stage names (PipelineBoard). Counts and the name are examples, as on the
// landing page; the newest lead matches the conversation shown there.
const STAGES: { label: string; count: number; active?: boolean }[] = [
    { label: 'New', count: 3, active: true },
    { label: 'Quoted', count: 5 },
    { label: 'Booked', count: 2 },
];
const STAGE_MAX = 5;

export function AuthShell({
    eyebrow,
    title,
    subtitle,
    children,
}: {
    eyebrow: string;
    title: string;
    subtitle: string;
    children: React.ReactNode;
}) {
    return (
        <main
            className={`q-landing ${qissahFontVariables} min-h-dvh antialiased lg:grid lg:grid-cols-[1.05fr_0.95fr]`}
        >
            {/* ── Brand panel (lg+) ─────────────────────────────────────── */}
            <aside className="relative hidden overflow-hidden border-r border-border/10 p-10 lg:flex lg:flex-col lg:justify-between xl:p-14">
                <Glow variant="bottom" className="opacity-70" />

                <QissahWordmark className="relative z-10 self-start text-[1.6rem]" />

                <div className="relative z-10 max-w-md">
                    {/* The brand line, not the page title: the title is in the form panel. */}
                    <p className="q-display bg-linear-to-r from-foreground to-muted-foreground bg-clip-text text-[length:clamp(2.25rem,3.6vw,3.5rem)] leading-[1.05] font-semibold text-transparent">
                        Setiap pesanan berawal dari{' '}
                        <span className="whitespace-nowrap text-q-kunyit">satu chat.</span>
                    </p>

                    <figure
                        aria-label="Ilustrasi pipeline Qissah: calon pesanan dari WhatsApp dikelompokkan per tahap"
                        className={`${glass.raised} mt-10 overflow-hidden rounded-2xl bg-background/80 text-sm shadow-2xl`}
                    >
                        <div className="flex items-center justify-between gap-3 border-b border-border/10 px-5 py-3.5">
                            <p className={eyebrowText}>Pipeline</p>
                            <p className="text-xs text-muted-foreground">Ilustrasi</p>
                        </div>

                        <ul>
                            {STAGES.map((s) => (
                                <li
                                    key={s.label}
                                    className={`relative flex items-center gap-3 border-b border-border/10 px-5 py-3 ${
                                        s.active ? 'bg-q-kunyit/[0.07]' : ''
                                    }`}
                                >
                                    {s.active && (
                                        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-q-kunyit" />
                                    )}
                                    <span
                                        aria-hidden="true"
                                        className={`size-2 shrink-0 rounded-full ${s.active ? 'bg-q-kunyit' : 'bg-foreground/30'}`}
                                    />
                                    <span className="w-16 shrink-0 font-medium">{s.label}</span>
                                    <span
                                        aria-hidden="true"
                                        className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10"
                                    >
                                        <span
                                            className={`absolute inset-y-0 left-0 rounded-full ${
                                                s.active ? 'bg-q-kunyit' : 'bg-foreground/35'
                                            }`}
                                            style={{ width: `${(s.count / STAGE_MAX) * 100}%` }}
                                        />
                                    </span>
                                    <span
                                        className={`w-5 shrink-0 text-right font-semibold tabular-nums ${
                                            s.active ? 'text-q-kunyit' : ''
                                        }`}
                                    >
                                        {s.count}
                                    </span>
                                </li>
                            ))}
                        </ul>

                        <div className="flex items-center gap-3 px-5 py-3.5">
                            <span
                                aria-hidden="true"
                                className="grid size-8 shrink-0 place-items-center rounded-lg bg-q-kunyit/15 text-q-kunyit"
                            >
                                <MessageSquare className="size-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="text-xs text-muted-foreground">Calon pesanan baru dari WhatsApp</p>
                                <p className="truncate font-medium">Dinda · Dekorasi lamaran, 14 Februari</p>
                            </div>
                            <span className="shrink-0 rounded-full border border-q-kunyit/40 bg-q-kunyit/15 px-2 py-0.5 text-[0.7rem] leading-4 font-semibold text-q-kunyit">
                                New
                            </span>
                        </div>
                    </figure>
                </div>

                <p className={`${eyebrowText} relative z-10 flex items-center gap-2`}>
                    <ShieldCheck aria-hidden="true" className="size-4 text-q-kunyit" /> Akses khusus akun terdaftar
                </p>
            </aside>

            {/* ── Form panel ────────────────────────────────────────────── */}
            <div className="flex min-h-dvh flex-col justify-center px-6 py-12 sm:px-10">
                <div className="mx-auto w-full max-w-sm">
                    <div className="mb-10 lg:hidden">
                        <QissahWordmark className="text-[1.6rem]" />
                    </div>

                    <p className="text-xs font-semibold tracking-[0.14em] text-q-kunyit uppercase">{eyebrow}</p>
                    <h1 className="q-display mt-3 text-3xl font-semibold">{title}</h1>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>

                    <div className="mt-8">{children}</div>
                </div>
            </div>
        </main>
    );
}
