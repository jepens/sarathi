'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChatList } from './components/ChatList';
import { ChatWindow } from './components/ChatWindow';
import { cn } from '@/lib/utils';

function ChatsInbox() {
    const searchParams = useSearchParams();
    // Deep link from other pages (e.g. Vendors "Buka chat"): /dashboard/chats?phone=...
    // Derived once during render (lazy init) so we never setState in an effect.
    const [selectedPhone, setSelectedPhone] = useState<string | null>(
        () => searchParams.get('phone')
    );
    // A message picked from the search results: its chat opens at it. A new
    // object per pick, so picking the same result again goes there again.
    const [jump, setJump] = useState<{ phone: string; id: string } | null>(null);
    const openChat = (phone: string | null) => {
        setJump(null);
        setSelectedPhone(phone);
    };
    const openMessage = (phone: string, id: string) => {
        setSelectedPhone(phone);
        setJump({ phone, id });
    };

    return (
        // Master-detail: ONE pane on mobile — the list, then it swaps to the
        // conversation (with a back button in the header) once a chat is picked.
        // Two panes side-by-side from md up. Height uses dvh and subtracts the
        // mobile top bar (3.5rem) + main padding so the composer never sits under
        // the browser chrome / keyboard.
        //
        // From md up the inbox is the whole work area, as in WhatsApp Web: no
        // frame, edge to edge, full height. `data-fullbleed` is what tells the
        // dashboard layout to drop its page padding (see app/dashboard/layout.tsx).
        // The list keeps a steady width (36%, between 20rem and 27.5rem): wide
        // enough at laptop sizes for the four filter chips on one line, while
        // the conversation gets the rest of a wide screen.
        <div
            data-fullbleed
            className="wa-inbox flex h-[calc(100dvh-5.5rem)] overflow-hidden rounded-lg border bg-background shadow-sm md:h-dvh md:rounded-none md:border-0 md:shadow-none"
        >
            <div
                className={cn(
                    'w-full flex-shrink-0 border-r bg-muted/10 md:w-[clamp(20rem,36%,27.5rem)]',
                    selectedPhone ? 'hidden md:block' : 'block'
                )}
            >
                <ChatList
                    selectedPhone={selectedPhone}
                    onSelect={openChat}
                    onOpenMessage={openMessage}
                    selectedMessageId={jump?.id ?? null}
                    onDeleted={(phones) => {
                        // The open chat was among them: nothing is left to show.
                        if (selectedPhone && phones.includes(selectedPhone)) openChat(null);
                    }}
                />
            </div>
            <div
                className={cn(
                    'flex-1 overflow-hidden bg-background',
                    selectedPhone ? 'block' : 'hidden md:block'
                )}
            >
                {selectedPhone ? (
                    <ChatWindow
                        phoneNumber={selectedPhone}
                        onBack={() => openChat(null)}
                        jumpTo={jump}
                    />
                ) : (
                    <div className="flex h-full flex-col items-center justify-center p-8 text-center text-muted-foreground">
                        <h3 className="text-lg font-medium mb-2">WhatsApp</h3>
                        <p className="text-sm">Pilih percakapan dari daftar untuk melihat riwayat & membalas.</p>
                    </div>
                )}
            </div>
        </div>
    );
}

export default function ChatsPage() {
    return (
        <Suspense fallback={null}>
            <ChatsInbox />
        </Suspense>
    );
}
