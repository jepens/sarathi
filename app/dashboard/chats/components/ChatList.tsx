'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useCurrentOrgId } from '@/components/current-org-provider';
import { useOrgRefetch } from '@/components/realtime/org-realtime-provider';
import { Input } from '@/components/ui/input';
import { Search, Clock, Store, UserRound, Tag, ChevronDown, Check, SquareCheck, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { ContactTypeBadge } from '@/components/dashboard/ContactTypeBadge';
import { LabelBadge } from '@/components/dashboard/LabelBadge';
import { Skeleton } from '@/components/ui/skeleton';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { labelColor, sortLabels, type Label } from '@/lib/labels';
import { formatChatListTime } from '@/lib/whatsapp/chat-time';
import { fetchAllRows } from '@/lib/supabase/fetch-all';
import { MIN_MESSAGE_TERM, likeContains, phoneMatches, snippetAround } from '@/lib/whatsapp/inbox-search';
import { MAX_DELETE_AT_ONCE, deleteChats, deleteSummary, removedPhones } from '@/lib/whatsapp/inbox-delete';
import { HighlightedText } from './HighlightedText';

interface Chat {
    phone_number: string;
    contact_name: string | null;
    contact_type: string | null;
    last_message: string;
    last_message_at: string;
    last_inbound_at: string | null;
    unread_count: number;
    ai_enabled: boolean;
}

// Only what a row shows: the list is read whole on every refresh, and the
// contact's other columns (notes, CRM details) would travel with it for nothing.
const CHAT_COLUMNS =
    'phone_number, contact_name, contact_type, last_message, last_message_at, last_inbound_at, unread_count, ai_enabled';

// A message found by the search field.
interface MessageHit {
    id: string;
    phone_number: string;
    role: string;
    content: string;
    created_at: string;
}

// The newest matches shown; a longer list is a sign to type more.
const MESSAGE_HITS = 30;
// Wait for a pause in typing before asking the server.
const MESSAGE_SEARCH_DELAY_MS = 300;

const WINDOW_MS = 24 * 60 * 60 * 1000; // Meta 24-hour customer service window
const LABEL_TABLES = ['labels', 'chat_labels'] as const;

// Returns true when free-form replies are blocked by Meta — i.e. the customer
// either never messaged us (no window ever opened) or last replied >24h ago.
// In both cases the admin must use a template message (code 131047).
function isWindowExpired(lastInboundAt: string | null): boolean {
    if (!lastInboundAt) return true;
    return Date.now() - new Date(lastInboundAt).getTime() > WINDOW_MS;
}

// "Needs reply" = the last message in the thread was from the customer and we
// haven't answered yet. The webhook stamps last_message_at == last_inbound_at on
// every inbound; outbound sends advance last_message_at only. So if the two are
// equal (last activity was inbound) the customer is waiting on us.
function needsReply(chat: { last_message_at: string | null; last_inbound_at: string | null }): boolean {
    if (!chat.last_inbound_at || !chat.last_message_at) return false;
    return new Date(chat.last_message_at).getTime() <= new Date(chat.last_inbound_at).getTime();
}

// The quick filters above the list, as in WhatsApp ("Semua", "Belum dibaca"),
// plus the two questions a team inbox asks all day: who is waiting on us, and
// which chats has the team taken over from the AI. All three are read from
// columns the list already loads.
type QuickFilter = 'all' | 'unread' | 'needs_reply' | 'manual';

const QUICK_FILTERS: { id: QuickFilter; label: string; title?: string }[] = [
    { id: 'all', label: 'Semua' },
    { id: 'unread', label: 'Belum dibaca' },
    { id: 'needs_reply', label: 'Perlu dibalas', title: 'Pesan terakhir dari pelanggan dan belum dibalas' },
    { id: 'manual', label: 'Manual', title: 'AI dimatikan untuk chat ini, dibalas tim' },
];

function matchesQuickFilter(chat: Chat, filter: QuickFilter): boolean {
    if (filter === 'unread') return chat.unread_count > 0;
    if (filter === 'needs_reply') return needsReply(chat);
    if (filter === 'manual') return chat.ai_enabled === false;
    return true;
}

const EMPTY_BY_FILTER: Record<QuickFilter, string> = {
    all: 'Tidak ada chat yang cocok.',
    unread: 'Tidak ada chat yang belum dibaca.',
    needs_reply: 'Tidak ada chat yang menunggu balasan.',
    manual: 'Tidak ada chat yang ditangani manual.',
};

const CHIP = 'whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] leading-5 transition-colors';
const CHIP_OFF = 'bg-[var(--wa-search)] text-[var(--wa-text-muted)] hover:text-[var(--wa-text)]';
const CHIP_ON = 'bg-emerald-500/15 font-medium text-emerald-700 dark:text-emerald-300';

const SECTION_TITLE = 'px-3 pb-1 pt-3 text-[13px] font-medium text-emerald-700 dark:text-emerald-400';

interface ChatListProps {
    selectedPhone: string | null;
    onSelect: (phone: string) => void;
    // A message found by the search: open its chat at that message. The one
    // that is open stays marked in the results.
    onOpenMessage: (phone: string, messageId: string) => void;
    selectedMessageId?: string | null;
    // Chats deleted from the list (the open one may be among them).
    onDeleted?: (phones: string[]) => void;
}

export function ChatList({ selectedPhone, onSelect, onOpenMessage, selectedMessageId, onDeleted }: ChatListProps) {
    const [chats, setChats] = useState<Chat[]>([]);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    // Labels: the org-wide palette + a phone_number -> Label[] map for the chips,
    // and the currently-selected filter (null = show all).
    const [labels, setLabels] = useState<Label[]>([]);
    const [labelsByPhone, setLabelsByPhone] = useState<Map<string, Label[]>>(new Map());
    const [activeLabelId, setActiveLabelId] = useState<string | null>(null);
    const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
    // The answer of the message search, kept with the search it answers (`key`):
    // an answer to an earlier term is never taken for the current one.
    const [found, setFound] = useState<{
        key: string;
        orgId: string;
        term: string;
        hits: MessageHit[];
        more: boolean;
        failed: boolean;
    } | null>(null);
    const [searchAttempt, setSearchAttempt] = useState(0);
    // Picking several chats to delete together, as with WhatsApp's "Pilih chat".
    const [selecting, setSelecting] = useState(false);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    // The chats a delete was asked for, while its confirmation is open, and
    // how many of them are behind while it runs (null = not running).
    const [toDelete, setToDelete] = useState<Chat[] | null>(null);
    const [deletedSoFar, setDeletedSoFar] = useState<number | null>(null);
    const supabase = createClient();
    // The org of the tab's live channel: every read below is scoped to it
    // (RLS admits the member's orgs; this keeps lists and events in step).
    const orgId = useCurrentOrgId();

    const fetchChats = useCallback(async () => {
        if (!orgId) {
            setLoading(false);
            return;
        }
        // The whole inbox, however long: the search and the chip counts are
        // worked out from this list, so a list cut at the API's row cap would
        // quietly hide the older chats from both.
        const { data, error } = await fetchAllRows<Chat>((from, to) =>
            supabase
                .from('whatsapp_chats')
                // Only conversations that actually exist. Manually added / imported
                // leads have last_message_at = null until they message us, so they
                // stay out of the Inbox (they live in Pipeline / Contacts instead).
                .select(CHAT_COLUMNS)
                .eq('org_id', orgId)
                .not('last_message_at', 'is', null)
                .order('last_message_at', { ascending: false })
                .order('phone_number', { ascending: true })
                .range(from, to),
        );

        if (error || !data) {
            console.error('Error fetching chats:', error);
        } else {
            // A chat that receives a message between two pages moves up and
            // can come back a second time: its first, newer row is kept.
            const seen = new Set<string>();
            setChats(
                data.filter((chat) => {
                    if (seen.has(chat.phone_number)) return false;
                    seen.add(chat.phone_number);
                    return true;
                }),
            );
        }
        setLoading(false);
    }, [supabase, orgId]);

    const fetchLabelData = useCallback(async () => {
        if (!orgId) return;
        // Labels are few — one query. Assignments scale with chats × labels and
        // can exceed PostgREST's default 1000-row cap; page through them so the
        // chips + filter stay complete instead of silently truncating (a dropped
        // assignment would make a labeled chat vanish from its filter).
        const labelsRes = await supabase.from('labels').select('id, name, color').eq('org_id', orgId);
        const sorted = sortLabels(labelsRes.data ?? []);
        setLabels(sorted);
        const byId = new Map(sorted.map((l) => [l.id, l] as const));

        const byPhone = new Map<string, Label[]>();
        const PAGE = 1000;
        for (let from = 0; ; from += PAGE) {
            const { data, error } = await supabase
                .from('chat_labels')
                .select('phone_number, label_id')
                .eq('org_id', orgId)
                .range(from, from + PAGE - 1);
            if (error || !data) break;
            for (const row of data) {
                const lbl = byId.get(row.label_id as string);
                if (!lbl) continue; // assignment to a since-deleted label
                const arr = byPhone.get(row.phone_number as string);
                if (arr) arr.push(lbl);
                else byPhone.set(row.phone_number as string, [lbl]);
            }
            if (data.length < PAGE) break;
        }
        // Stable per-row order (by name) regardless of assignment insert order.
        for (const [phone, arr] of byPhone) byPhone.set(phone, sortLabels(arr));
        setLabelsByPhone(byPhone);
    }, [supabase, orgId]);

    useEffect(() => {
        const load = async () => {
            await Promise.all([fetchChats(), fetchLabelData()]);
        };
        load();

        // Polling fallback - refresh every 30 seconds
        const pollInterval = setInterval(() => {
            fetchChats();
            fetchLabelData();
        }, 30000);

        return () => {
            clearInterval(pollInterval);
        };
    }, [fetchChats, fetchLabelData]);

    // Live: chats + labels + assignments of the org, from the org Realtime bus
    // (coalesced refetch on every change and every RESYNC).
    useOrgRefetch('whatsapp_chats', fetchChats);
    useOrgRefetch(LABEL_TABLES, fetchLabelData);

    // Derive (don't store) the effective filter: a selection pointing at a
    // since-deleted label is treated as "show all", so we never need a
    // setState-in-effect to reconcile it.
    const effectiveLabelId =
        activeLabelId && labels.some((l) => l.id === activeLabelId) ? activeLabelId : null;

    const activeLabel = labels.find((l) => l.id === effectiveLabelId) ?? null;

    const term = search.trim();
    // What was said is looked up on the server, in every message of every chat.
    const messageTerm = term.length >= MIN_MESSAGE_TERM ? term : '';
    const searchKey = messageTerm && orgId ? `${orgId}\n${messageTerm}\n${searchAttempt}` : '';

    useEffect(() => {
        if (!searchKey || !orgId) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            const { data, error } = await supabase
                .from('whatsapp_messages')
                .select('id, phone_number, role, content, created_at')
                .eq('org_id', orgId)
                .ilike('content', likeContains(messageTerm))
                .order('created_at', { ascending: false })
                // One more than is shown, to know whether there are more.
                .limit(MESSAGE_HITS + 1)
                .abortSignal(controller.signal);
            if (controller.signal.aborted) return; // a newer search has taken over
            if (error) console.error('Error searching messages:', error);
            const rows = (data ?? []) as MessageHit[];
            setFound({
                key: searchKey,
                orgId,
                term: messageTerm,
                hits: rows.slice(0, MESSAGE_HITS),
                more: rows.length > MESSAGE_HITS,
                failed: Boolean(error),
            });
        }, MESSAGE_SEARCH_DELAY_MS);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [supabase, orgId, messageTerm, searchKey]);

    // While the answer to the current term is on its way, the previous answer
    // stays on screen (dimmed) instead of the list jumping at every letter.
    // (Emptying the field drops it: see changeSearch.)
    const answer = found?.key === searchKey ? found : null;
    const searchingMessages = searchKey !== '' && !answer;
    const previous = found && !found.failed && found.orgId === orgId ? found : null;
    const shownSearch = searchKey === '' ? null : (answer ?? previous);
    const messageHits = shownSearch?.hits ?? [];
    const showMessages = searchingMessages || Boolean(answer?.failed) || messageHits.length > 0;

    const chatByPhone = useMemo(() => new Map(chats.map((c) => [c.phone_number, c] as const)), [chats]);

    const q = term.toLowerCase();
    const filteredChats = chats.filter((chat) => {
        // Under "Belum dibaca" the open chat stays in the list: opening it
        // marks it read, and a row that vanishes while being read is jarring.
        const keepOpenChat = quickFilter === 'unread' && chat.phone_number === selectedPhone;
        if (!keepOpenChat && !matchesQuickFilter(chat, quickFilter)) return false;
        if (effectiveLabelId) {
            const rowLabels = labelsByPhone.get(chat.phone_number);
            if (!rowLabels || !rowLabels.some((l) => l.id === effectiveLabelId)) return false;
        }
        if (!term) return true;
        return (
            phoneMatches(chat.phone_number, term) ||
            (chat.contact_name && chat.contact_name.toLowerCase().includes(q)) ||
            // Once the message search runs, it covers the last message too
            // (and all the earlier ones), under "Pesan".
            (!messageTerm && chat.last_message?.toLowerCase().includes(q))
        );
    });

    // Counts on the chips are of the whole inbox, not of the current search.
    const chipCounts: Partial<Record<QuickFilter, number>> = {
        unread: chats.filter((c) => c.unread_count > 0).length,
        needs_reply: chats.filter(needsReply).length,
    };

    const filtersActive = quickFilter !== 'all' || effectiveLabelId !== null || term !== '';
    const changeSearch = (value: string) => {
        setSearch(value);
        // A new search starts clean, not from the answer to the one before.
        if (value.trim().length < MIN_MESSAGE_TERM) setFound(null);
    };
    const resetFilters = () => {
        setQuickFilter('all');
        setActiveLabelId(null);
        changeSearch('');
    };

    // Only picked rows that are on screen count: a chat that a filter has
    // hidden is not deleted behind the user's back.
    const pickedChats = selecting ? filteredChats.filter((c) => picked.has(c.phone_number)) : [];
    const startSelecting = (phone: string) => {
        setSelecting(true);
        setPicked(new Set([phone]));
    };
    const stopSelecting = () => {
        setSelecting(false);
        setPicked(new Set());
    };
    const togglePick = (phone: string) => {
        if (!picked.has(phone) && picked.size >= MAX_DELETE_AT_ONCE) {
            toast.info(`Paling banyak ${MAX_DELETE_AT_ONCE} chat sekali hapus.`);
            return;
        }
        setPicked((prev) => {
            const next = new Set(prev);
            if (!next.delete(phone)) next.add(phone);
            return next;
        });
    };

    // Esc leaves the picking mode, unless a menu or a dialog took the key.
    useEffect(() => {
        if (!selecting) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            setSelecting(false);
            setPicked(new Set());
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [selecting]);

    // The permanent delete of "Hapus kontak", for one chat or for the picked
    // ones, one after another. What could not be deleted stays picked.
    const deleting = deletedSoFar !== null;
    const confirmDelete = async () => {
        if (!toDelete) return;
        const targets = toDelete;
        setDeletedSoFar(0);
        const results = await deleteChats(targets.map((c) => c.phone_number), setDeletedSoFar);
        const removed = new Set(removedPhones(results));
        const names = new Map(targets.map((c) => [c.phone_number, c.contact_name || c.phone_number] as const));
        const { done, problems } = deleteSummary(results, (phone) => names.get(phone) ?? phone);
        if (done) toast.success(done);
        for (const problem of problems) toast.error(problem, { duration: 10_000 });
        // The rows leave at once; the refetch below (and the live one) confirm it.
        setChats((prev) => prev.filter((c) => !removed.has(c.phone_number)));
        setFound((prev) => prev && { ...prev, hits: prev.hits.filter((h) => !removed.has(h.phone_number)) });
        if (removed.size === targets.length) stopSelecting();
        else setPicked((prev) => new Set([...prev].filter((phone) => !removed.has(phone))));
        setToDelete(null);
        setDeletedSoFar(null);
        if (removed.size > 0) onDeleted?.([...removed]);
        void fetchChats();
    };

    return (
        <div className="flex flex-col h-full bg-[var(--wa-list)]">
            {selecting ? (
            <div className="flex flex-shrink-0 items-center gap-2 bg-[var(--wa-panel)] px-3 pt-3 pb-1">
                <button
                    type="button"
                    onClick={stopSelecting}
                    aria-label="Batal memilih"
                    title="Batal memilih"
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[var(--wa-icon)] hover:bg-black/5 dark:hover:bg-white/10"
                >
                    <X className="h-5 w-5" />
                </button>
                <p role="status" className="min-w-0 flex-1 truncate text-[15px] font-medium text-[var(--wa-text)]">
                    {pickedChats.length === 0 ? 'Pilih chat' : `${pickedChats.length} dipilih`}
                </p>
                <button
                    type="button"
                    disabled={pickedChats.length === 0}
                    onClick={() => setToDelete(pickedChats)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-red-600 transition-colors hover:bg-red-500/10 disabled:pointer-events-none disabled:opacity-40 dark:text-red-400"
                >
                    <Trash2 className="h-4 w-4" />
                    Hapus
                </button>
            </div>
            ) : (
            <div className="flex flex-shrink-0 items-center gap-2 bg-[var(--wa-panel)] px-3 pt-3 pb-1">
                <div className="relative min-w-0 flex-1">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--wa-text-muted)]" />
                    <Input
                        placeholder="Cari chat atau pesan"
                        aria-label="Cari nama, nomor, atau isi pesan"
                        maxLength={100}
                        className="pl-10 bg-[var(--wa-search)] border-none focus-visible:ring-1 rounded-lg text-[var(--wa-text)] placeholder:text-[var(--wa-text-muted)]"
                        value={search}
                        onChange={(e) => changeSearch(e.target.value)}
                    />
                </div>
                {/* Labels are the org's own, so their number is open-ended:
                    one button that opens the list, beside the search field,
                    keeps the chip row below to the four fixed filters. */}
                {labels.length > 0 && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                type="button"
                                aria-label={activeLabel ? `Label ${activeLabel.name}, ganti label` : 'Saring menurut label'}
                                className={cn(
                                    'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] transition-colors',
                                    activeLabel ? CHIP_ON : CHIP_OFF,
                                )}
                            >
                                <Tag className="h-4 w-4 shrink-0" />
                                <span className="max-w-24 truncate">{activeLabel ? activeLabel.name : 'Label'}</span>
                                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="max-h-72 w-56 overflow-y-auto">
                            {labels.map((l) => (
                                <DropdownMenuCheckboxItem
                                    key={l.id}
                                    checked={effectiveLabelId === l.id}
                                    onCheckedChange={(checked) => setActiveLabelId(checked ? l.id : null)}
                                >
                                    <LabelBadge label={l} />
                                </DropdownMenuCheckboxItem>
                            ))}
                            {activeLabel && (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onSelect={() => setActiveLabelId(null)}>
                                        Semua label
                                    </DropdownMenuItem>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
            )}

            {/* On a phone the row scrolls sideways under the thumb. With a
                mouse that scroll is hard to reach, so from md up it wraps: a
                filter pushed out of view would be a filter nobody finds. */}
            <div
                role="group"
                aria-label="Saring chat"
                className="flex flex-shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-[var(--wa-panel)] px-3 py-2 [scrollbar-width:none] md:flex-wrap md:overflow-x-visible"
            >
                {QUICK_FILTERS.map((f) => {
                    const active = quickFilter === f.id;
                    const count = chipCounts[f.id] ?? 0;
                    return (
                        <button
                            key={f.id}
                            type="button"
                            title={f.title}
                            aria-pressed={active}
                            onClick={() => setQuickFilter(f.id)}
                            className={cn(CHIP, active ? CHIP_ON : CHIP_OFF)}
                        >
                            {f.label}
                            {count > 0 && <span className="ml-1.5 tabular-nums">{count > 99 ? '99+' : count}</span>}
                        </button>
                    );
                })}
            </div>

            {/* `relative`: a row's screen-reader-only text ("Manual" between md
                and xl) is absolutely positioned; without a positioned scroller
                it escapes the clipping and makes the whole page scroll. */}
            <div className="relative flex-1 overflow-y-auto">
                {loading ? (
                    <div className="divide-y divide-border/40">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="flex items-center gap-3 p-3">
                                <Skeleton className="h-12 w-12 shrink-0 rounded-full bg-[var(--wa-avatar)]" />
                                <div className="flex-1 space-y-2">
                                    <Skeleton className="h-3.5 w-1/3 rounded bg-[var(--wa-avatar)]" />
                                    <Skeleton className="h-3 w-2/3 rounded bg-[var(--wa-avatar)]" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : filteredChats.length === 0 && !showMessages ? (
                    <div className="p-6 text-center text-sm text-muted-foreground">
                        {chats.length === 0 ? (
                            'Belum ada chat. Pesan pelanggan ke nomor WhatsApp bisnis Anda akan muncul di sini.'
                        ) : (
                            <>
                                <p>
                                    {term !== ''
                                        ? messageTerm
                                            ? 'Tidak ada chat atau pesan yang cocok dengan pencarian.'
                                            : 'Tidak ada chat yang cocok dengan pencarian.'
                                        : !effectiveLabelId
                                          ? EMPTY_BY_FILTER[quickFilter]
                                          : quickFilter === 'all'
                                            ? 'Tidak ada chat dengan label ini.'
                                            : 'Tidak ada chat yang cocok dengan label dan filter ini.'}
                                </p>
                                {filtersActive && (
                                    <button
                                        type="button"
                                        onClick={resetFilters}
                                        className="mt-2 font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
                                    >
                                        Tampilkan semua chat
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                ) : (
                    <div>
                        {messageTerm !== '' && filteredChats.length > 0 && <h3 className={SECTION_TITLE}>Chat</h3>}
                        {filteredChats.map((chat) => {
                            const reply = needsReply(chat);
                            const rowLabels = labelsByPhone.get(chat.phone_number) ?? [];
                            const isPicked = selecting && picked.has(chat.phone_number);
                            return (
                            // The row is a wrapper so that its menu button can sit beside
                            // the row button (a button cannot hold another button).
                            <div
                                key={chat.phone_number}
                                className={cn(
                                    "group relative border-b border-border/40 transition-colors hover:bg-[var(--wa-hover)]",
                                    (selecting ? isPicked : selectedPhone === chat.phone_number) && "bg-[var(--wa-selected)]"
                                )}
                            >
                            <button
                                type="button"
                                onClick={() => (selecting ? togglePick(chat.phone_number) : onSelect(chat.phone_number))}
                                aria-pressed={selecting ? isPicked : undefined}
                                className="flex w-full items-center gap-3 p-3 text-left"
                            >
                                {selecting && (
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            "grid h-5 w-5 shrink-0 place-items-center rounded border-2",
                                            isPicked ? "border-emerald-600 bg-emerald-600 text-white" : "border-[var(--wa-icon)]"
                                        )}
                                    >
                                        {isPicked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                                    </span>
                                )}
                                <div className="h-12 w-12 rounded-full bg-[var(--wa-avatar)] flex items-center justify-center shrink-0">
                                    {chat.contact_type === 'vendor' ? (
                                        <Store className="w-6 h-6 text-orange-500" />
                                    ) : (
                                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-7 h-7 text-[var(--wa-icon)]">
                                            <path fillRule="evenodd" d="M7.5 6a4.5 4.5 0 119 0 4.5 4.5 0 01-9 0zM3.751 20.105a8.25 8.25 0 0116.498 0 .75.75 0 01-.437.695A18.683 18.683 0 0112 22.5c-2.786 0-5.433-.608-7.812-1.7a.75.75 0 01-.437-.695z" clipRule="evenodd" />
                                        </svg>
                                    )}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-center mb-1 gap-2">
                                        <span className="flex items-center gap-1.5 min-w-0">
                                            <span className="font-medium text-[15px] text-[var(--wa-text)] truncate min-w-0">
                                                {chat.contact_name || chat.phone_number}
                                            </span>
                                            <ContactTypeBadge type={chat.contact_type} className="shrink-0" />
                                        </span>
                                        <span className="flex items-center gap-1 shrink-0">
                                            {reply && <span className="h-2 w-2 rounded-full bg-emerald-500" aria-label="Belum dibalas" />}
                                            <span className={cn("text-[12px]", reply ? "text-emerald-600 font-semibold" : "text-[var(--wa-text-muted)]")}>
                                                {formatChatListTime(new Date(chat.last_message_at))}
                                            </span>
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <p className={cn("text-[13px] truncate leading-5", reply ? "text-[var(--wa-text)] font-medium" : "text-[var(--wa-text-muted)]")}>
                                            {chat.last_message}
                                        </p>
                                        <span
                                            className={cn(
                                                "flex shrink-0 items-center gap-1",
                                                // Makes room for the row's menu button when it shows.
                                                !selecting && "group-hover:pr-6 group-has-[:focus-visible]:pr-6 group-has-[[data-state=open]]:pr-6"
                                            )}
                                        >
                                            {/* Labels as colour dots, so every row keeps the same
                                                height; the names are in the tooltip, in the label
                                                filter above and in "Info kontak". */}
                                            {rowLabels.length > 0 && (
                                                <span
                                                    title={`Label: ${rowLabels.map((l) => l.name).join(', ')}`}
                                                    aria-label={`Label: ${rowLabels.map((l) => l.name).join(', ')}`}
                                                    className="flex items-center gap-0.5"
                                                >
                                                    {rowLabels.slice(0, 3).map((l) => (
                                                        <span key={l.id} className={cn('h-2 w-2 rounded-full', labelColor(l.color).dot)} />
                                                    ))}
                                                    {rowLabels.length > 3 && (
                                                        <span className="text-[10px] font-medium leading-none text-[var(--wa-text-muted)]">
                                                            +{rowLabels.length - 3}
                                                        </span>
                                                    )}
                                                </span>
                                            )}
                                            {chat.ai_enabled === false && (
                                                <span
                                                    title="AI dimatikan untuk chat ini — dibalas tim"
                                                    aria-label="AI dimatikan untuk chat ini — dibalas tim"
                                                    className="inline-flex items-center gap-1 rounded-full bg-zinc-100 text-zinc-700 border border-zinc-300 px-1.5 py-0.5 text-[10px] font-medium leading-none dark:bg-zinc-500/15 dark:text-zinc-300 dark:border-zinc-500/30"
                                                >
                                                    <UserRound className="h-2.5 w-2.5" />
                                                    <span className="md:sr-only xl:not-sr-only">Manual</span>
                                                </span>
                                            )}
                                            {isWindowExpired(chat.last_inbound_at) && (
                                                <span
                                                    title="Sudah lebih dari 24 jam sejak pesan terakhir pelanggan, jadi balasan biasa tidak bisa dikirim. Kirim pesan template."
                                                    className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 text-[10px] font-medium leading-none dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                                                >
                                                    <Clock className="h-2.5 w-2.5" />
                                                    Perlu template
                                                </span>
                                            )}
                                            {/* Unread badge — hidden for the open chat (it's being read). */}
                                            {chat.unread_count > 0 && chat.phone_number !== selectedPhone && (
                                                <span
                                                    className="inline-flex min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white"
                                                    aria-label={`${chat.unread_count} pesan belum dibaca`}
                                                >
                                                    {chat.unread_count > 99 ? '99+' : chat.unread_count}
                                                </span>
                                            )}
                                        </span>
                                    </div>
                                </div>
                            </button>
                            {/* As in WhatsApp Web: shown on hover (or keyboard focus) at
                                the end of the row. Not on touch screens, where it would be
                                an unseen target over the badges. */}
                            {!selecting && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <button
                                            type="button"
                                            aria-label={`Menu chat ${chat.contact_name || chat.phone_number}`}
                                            className="absolute bottom-2.5 right-2 grid h-6 w-6 place-items-center rounded-full text-[var(--wa-icon)] opacity-0 hover:bg-black/10 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 data-[state=open]:opacity-100 dark:hover:bg-white/10 [@media(hover:none)]:hidden"
                                        >
                                            <ChevronDown className="h-4 w-4" />
                                        </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        <DropdownMenuItem onClick={() => startSelecting(chat.phone_number)}>
                                            <SquareCheck className="mr-2 h-4 w-4" />
                                            Pilih chat
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            onClick={() => setToDelete([chat])}
                                            className="text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
                                        >
                                            <Trash2 className="mr-2 h-4 w-4" />
                                            Hapus chat
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                            </div>
                            );
                        })}
                        {showMessages && !selecting && (
                            <section aria-busy={searchingMessages}>
                                <h3 className={SECTION_TITLE}>
                                    Pesan
                                    {(quickFilter !== 'all' || effectiveLabelId !== null) && (
                                        <span className="font-normal text-[var(--wa-text-muted)]"> · dari semua chat</span>
                                    )}
                                </h3>
                                {answer?.failed ? (
                                    <p className="px-3 py-3 text-sm text-[var(--wa-text-muted)]">
                                        Pencarian pesan gagal.{' '}
                                        <button
                                            type="button"
                                            onClick={() => setSearchAttempt((n) => n + 1)}
                                            className="font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
                                        >
                                            Coba lagi
                                        </button>
                                    </p>
                                ) : messageHits.length === 0 ? (
                                    <p role="status" className="px-3 py-3 text-sm text-[var(--wa-text-muted)]">
                                        Mencari pesan…
                                    </p>
                                ) : (
                                    <div className={cn('transition-opacity', searchingMessages && 'opacity-60')}>
                                        {messageHits.map((hit) => {
                                            const chat = chatByPhone.get(hit.phone_number);
                                            const shownTerm = shownSearch?.term ?? messageTerm;
                                            return (
                                                <button
                                                    key={hit.id}
                                                    type="button"
                                                    onClick={() => onOpenMessage(hit.phone_number, hit.id)}
                                                    className={cn(
                                                        'block w-full border-b border-border/40 px-3 py-2.5 text-left transition-colors hover:bg-[var(--wa-hover)]',
                                                        selectedMessageId === hit.id && 'bg-[var(--wa-selected)]',
                                                    )}
                                                >
                                                    <span className="flex items-center justify-between gap-2">
                                                        <span className="min-w-0 truncate text-[15px] font-medium text-[var(--wa-text)]">
                                                            {chat?.contact_name || hit.phone_number}
                                                        </span>
                                                        <span className="shrink-0 text-[12px] text-[var(--wa-text-muted)]">
                                                            {formatChatListTime(new Date(hit.created_at))}
                                                        </span>
                                                    </span>
                                                    <span className="mt-0.5 block truncate text-[13px] leading-5 text-[var(--wa-text-muted)]">
                                                        {hit.role === 'assistant' && 'Anda: '}
                                                        <HighlightedText text={snippetAround(hit.content, shownTerm)} query={shownTerm} />
                                                    </span>
                                                </button>
                                            );
                                        })}
                                        {shownSearch?.more && (
                                            <p className="px-3 py-3 text-center text-xs text-[var(--wa-text-muted)]">
                                                Menampilkan {MESSAGE_HITS} pesan terbaru yang cocok. Tambah kata supaya lebih tepat.
                                            </p>
                                        )}
                                    </div>
                                )}
                            </section>
                        )}
                    </div>
                )}
            </div>

            <ConfirmDialog
                open={toDelete !== null}
                onOpenChange={(open) => !open && setToDelete(null)}
                tone="danger"
                title={toDelete && toDelete.length > 1 ? `Hapus ${toDelete.length} chat?` : 'Hapus chat ini?'}
                confirmLabel="Hapus permanen"
                busyLabel={
                    toDelete && toDelete.length > 1
                        ? `Menghapus ${(deletedSoFar ?? 0) + 1} dari ${toDelete.length}…`
                        : 'Menghapus…'
                }
                busy={deleting}
                onConfirm={confirmDelete}
                details={
                    toDelete && toDelete.length > 1 ? (
                        <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border bg-muted/40 px-3 py-2 text-sm">
                            {toDelete.map((c) => (
                                <li key={c.phone_number} className="truncate">
                                    {c.contact_name || c.phone_number}
                                </li>
                            ))}
                        </ul>
                    ) : undefined
                }
            >
                Seluruh <strong>chat, file media (foto, dokumen, pesan suara), proposal, memori AI, dan data kontak</strong> untuk{' '}
                <strong>
                    {toDelete && toDelete.length > 1
                        ? `${toDelete.length} kontak di bawah ini`
                        : toDelete?.[0]?.contact_name || toDelete?.[0]?.phone_number}
                </strong>{' '}
                akan dihapus permanen dan tidak bisa dikembalikan.{' '}
                {toDelete && toDelete.length > 1
                    ? 'Kontak yang punya booking tidak ikut dihapus, demi menjaga data pesanan.'
                    : 'Bila kontak punya booking, penghapusan ditolak demi menjaga data pesanan.'}
            </ConfirmDialog>
        </div>
    );
}
