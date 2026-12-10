'use client';

import Link from 'next/link';
import { Store, Trash2, X } from 'lucide-react';
import { ContactTypeBadge } from '@/components/dashboard/ContactTypeBadge';
import { ChatLabelsBar } from './ChatLabelsBar';

// One line of the details list; rows without a value are left out.
export interface ContactDetail {
    label: string;
    value: string | null;
    // Free text that may run over several lines (notes).
    multiline?: boolean;
}

interface ContactInfoPanelProps {
    phoneNumber: string;
    contactName: string | null;
    contactType: string | null;
    lastActive: string;
    details: ContactDetail[];
    onClose: () => void;
    onDelete: () => void;
}

const SECTION = 'bg-[var(--wa-list)] px-4 py-3';
const SECTION_TITLE = 'text-xs font-medium text-[var(--wa-text-muted)]';

// "Info kontak", as in WhatsApp Web: who this is, their labels and what the
// team knows about them, beside the conversation. A third column on a wide
// window; below `xl` it lies over the conversation so the thread keeps a
// readable width. Laptop only for now: on a phone the strips under the chat
// header still carry this.
export function ContactInfoPanel({
    phoneNumber,
    contactName,
    contactType,
    lastActive,
    details,
    onClose,
    onDelete,
}: ContactInfoPanelProps) {
    const shown = details.filter((d) => d.value);
    const isVendor = contactType === 'vendor';

    return (
        <aside
            aria-label="Info kontak"
            onKeyDown={(e) => {
                // Esc closes the panel, but not when it was pressed in the label
                // menu: that menu is drawn elsewhere on the page and only its
                // React events pass through here.
                if (e.key === 'Escape' && e.currentTarget.contains(e.target as Node)) onClose();
            }}
            // z-50 while it lies over the conversation: level with the composer
            // row (which it follows in the page, so it covers it) and with the
            // menus drawn at the end of the page (which stay above it).
            className="absolute inset-y-0 right-0 z-50 flex w-80 max-w-full flex-col border-l bg-[var(--wa-panel)] shadow-xl xl:static xl:z-auto xl:shadow-none 2xl:w-96"
        >
            <div className="flex shrink-0 items-center gap-2 border-b bg-[var(--wa-panel)] p-3">
                <button
                    type="button"
                    autoFocus
                    onClick={onClose}
                    aria-label="Tutup info kontak"
                    className="rounded-full p-1.5 text-[var(--wa-header-icon)] hover:bg-black/5 hover:text-[var(--wa-text)] dark:hover:bg-white/10"
                >
                    <X className="h-5 w-5" />
                </button>
                {/* Same height as the chat header beside it (40px avatar). */}
                <h3 className="flex h-10 items-center text-sm font-semibold text-[var(--wa-text)]">Info kontak</h3>
            </div>

            <div className="relative flex-1 space-y-2 overflow-y-auto pb-2">
                <section className={`${SECTION} flex flex-col items-center py-5 text-center`}>
                    <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--wa-avatar)]">
                        {isVendor ? (
                            <Store className="h-9 w-9 text-orange-500" />
                        ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-12 w-12 text-[var(--wa-icon)]" aria-hidden="true">
                                <path fillRule="evenodd" d="M7.5 6a4.5 4.5 0 119 0 4.5 4.5 0 01-9 0zM3.751 20.105a8.25 8.25 0 0116.498 0 .75.75 0 01-.437.695A18.683 18.683 0 0112 22.5c-2.786 0-5.433-.608-7.812-1.7a.75.75 0 01-.437-.695z" clipRule="evenodd" />
                            </svg>
                        )}
                    </div>
                    <p className="mt-3 flex max-w-full items-center gap-2 text-base font-semibold text-[var(--wa-text)]">
                        <span className="min-w-0 break-words">{contactName || phoneNumber}</span>
                        <ContactTypeBadge type={contactType} className="shrink-0" />
                    </p>
                    {contactName && <p className="mt-0.5 text-sm text-[var(--wa-text-muted)]">{phoneNumber}</p>}
                    {lastActive && <p className="mt-1 text-xs text-[var(--wa-text-muted)]">{lastActive}</p>}
                </section>

                <section className={SECTION}>
                    <h4 className={SECTION_TITLE}>Label</h4>
                    <ChatLabelsBar phoneNumber={phoneNumber} className="mt-2 flex flex-wrap items-center gap-1.5" />
                </section>

                <section className={SECTION}>
                    <h4 className={SECTION_TITLE}>{isVendor ? 'Detail vendor' : 'Detail klien'}</h4>
                    {shown.length > 0 ? (
                        <dl className="mt-2 space-y-2 text-sm">
                            {shown.map((d) =>
                                d.multiline ? (
                                    <div key={d.label}>
                                        <dt className="text-xs text-[var(--wa-text-muted)]">{d.label}</dt>
                                        <dd className="mt-0.5 whitespace-pre-wrap break-words text-[var(--wa-text)]">{d.value}</dd>
                                    </div>
                                ) : (
                                    <div key={d.label} className="flex gap-3">
                                        <dt className="w-24 shrink-0 text-[var(--wa-text-muted)]">{d.label}</dt>
                                        <dd className="min-w-0 break-words text-[var(--wa-text)]">{d.value}</dd>
                                    </div>
                                ),
                            )}
                        </dl>
                    ) : (
                        <p className="mt-2 text-sm text-[var(--wa-text-muted)]">
                            Belum ada detail. AI mencatatnya dari percakapan, atau isi sendiri di halaman Kontak.
                        </p>
                    )}
                    <Link
                        href="/dashboard/contacts"
                        className="mt-3 inline-block text-sm font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
                    >
                        Ubah di halaman Kontak
                    </Link>
                </section>

                <section className="bg-[var(--wa-list)]">
                    <button
                        type="button"
                        onClick={onDelete}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium text-red-600 hover:bg-[var(--wa-hover)] dark:text-red-400"
                    >
                        <Trash2 className="h-4 w-4" />
                        Hapus kontak
                    </button>
                </section>
            </div>
        </aside>
    );
}
