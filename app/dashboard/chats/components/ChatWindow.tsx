'use client';

import { Fragment, useEffect, useLayoutEffect, useState, useRef, useCallback, useMemo } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useCurrentOrgId } from '@/components/current-org-provider';
import { useCoalesced, useOrgRealtime, useOrgRefetch } from '@/components/realtime/org-realtime-provider';
import { createListGuard } from '@/lib/realtime/list-guard';
import { fetchAllRows } from '@/lib/supabase/fetch-all';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Send, MoreVertical, Check, CheckCheck, AlertCircle, FileText, Store, Clock, ChevronLeft, Trash2, Paperclip, X, Loader2, Download, ImageOff, Mic, Film, Zap, Smile, Search, ChevronUp, ChevronDown, Reply, Info, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { SendTemplateDialog } from './SendTemplateDialog';
import { ContactTypeBadge } from '@/components/dashboard/ContactTypeBadge';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { QuickReplyMenu } from './QuickReplyMenu';
import { EmojiPickerPanel } from './EmojiPicker';
import { HighlightedText } from './HighlightedText';
import { QuotedMessage } from './QuotedMessage';
import { ChatLabelsBar } from './ChatLabelsBar';
import { ContactInfoPanel, type ContactDetail } from './ContactInfoPanel';
import { useIsDesktop } from './use-is-desktop';
import { ChatMediaPlayer } from './ChatMediaPlayer';
import { formatClock, formatDayLabel } from '@/lib/whatsapp/chat-time';
import {
    applyQuickReplyVars,
    parseSlashQuery,
    filterQuickReplies,
    type QuickReply,
} from '@/lib/quick-replies';
import { chatMediaHref } from '@/lib/storage/chat-media';
import { stripAuditLines } from '@/lib/proposals/notes';

const STAGE_LABELS: Record<string, string> = {
    new: 'Baru',
    qualifying: 'Kualifikasi',
    quoted: 'Penawaran',
    scheduled: 'Meeting',
    booked: 'Booked',
    won: 'Closing',
    lost: 'Lost',
};

const WINDOW_MS = 24 * 60 * 60 * 1000; // Meta 24-hour customer service window

// >24h since the customer last messaged (or they never did) → free-form replies
// are blocked by Meta (131047); the admin must use a template.
function isWindowExpired(lastInboundAt: string | null): boolean {
    if (!lastInboundAt) return true;
    return Date.now() - new Date(lastInboundAt).getTime() > WINDOW_MS;
}

function formatLastActive(d: string | null): string {
    if (!d) return '';
    const date = new Date(d);
    if (Number.isNaN(date.getTime())) return '';
    return (
        'Aktif terakhir ' +
        date.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    );
}

type MessageStatus = 'sent' | 'delivered' | 'read' | 'failed' | null;

// WhatsApp-style status indicator next to an outbound message bubble.
// Maps to Meta status callbacks: sent → 1 grey check, delivered → 2 grey
// checks, read → 2 blue checks, failed → red exclamation icon. Null/legacy
// rows show nothing so we don't lie about historical messages.
function MessageStatusIcon({ status }: { status: MessageStatus }) {
    if (status === 'failed') {
        return <AlertCircle className="h-3.5 w-3.5 text-red-600" aria-label="Failed" />;
    }
    if (status === 'read') {
        return <CheckCheck className="h-3.5 w-3.5 text-blue-500" aria-label="Read" />;
    }
    if (status === 'delivered') {
        return <CheckCheck className="h-3.5 w-3.5 text-zinc-500" aria-label="Delivered" />;
    }
    if (status === 'sent') {
        return <Check className="h-3.5 w-3.5 text-zinc-500" aria-label="Sent" />;
    }
    return null;
}

interface Message {
    id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    created_at: string;
    status?: MessageStatus;
    error_code?: number | null;
    error_title?: string | null;
    error_detail?: string | null;
    media_type?: 'image' | 'document' | 'audio' | 'video' | null;
    media_url?: string | null;
    media_mime?: string | null;
    media_filename?: string | null;
    wa_message_id?: string | null;
    reply_to_wamid?: string | null;
    // A voice note's transcript (lib/whatsapp/voice-transcript.ts) and a photo's
    // note (lib/whatsapp/photo-reading.ts), and who wrote an outgoing message
    // (`source`), among other keys.
    metadata?: { transcript?: unknown; transcript_skipped?: unknown; photo_reading?: unknown; source?: unknown } | null;
}

// Whether the AI wrote an outgoing message: its replies and its follow-ups are
// the only sends that say so in the data. A message without the mark came from
// the team, from a Flow, or from the AI before the mark existed, so nothing is
// claimed about it.
function aiSourceOf(msg: Message): 'ai' | 'ai_followup' | null {
    const source = msg.metadata?.source;
    return source === 'ai' || source === 'ai_followup' ? source : null;
}

// Merge rows read by id into the open thread: replace the known ids, add the
// new ones, keep created_at order (PostgREST timestamps share one format, so
// they compare as strings, microseconds included).
function byCreatedAt(a: Message, b: Message): number {
    return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
}

function upsertMessages(prev: Message[], rows: Message[]): Message[] {
    const byId = new Map(prev.map((m) => [m.id, m] as const));
    for (const row of rows) byId.set(row.id, row);
    return Array.from(byId.values()).sort(byCreatedAt);
}

// Shows which message the view has just gone to (from a search result or a
// quoted reply): a ring around it that fades.
function flashMessage(el: HTMLElement) {
    const ring = '3px solid rgb(16 185 129 / 0.9)';
    el.animate(
        [
            { outline: ring, outlineOffset: '2px' },
            { outline: ring, outlineOffset: '2px', offset: 0.7 },
            { outline: '3px solid rgb(16 185 129 / 0)', outlineOffset: '2px' },
        ],
        { duration: 2200 },
    );
}

interface ChatWindowProps {
    phoneNumber: string;
    // Mobile master-detail: returns from the conversation to the chat list.
    onBack?: () => void;
    // A message found by the inbox search: the conversation opens at it. A new
    // object per pick (the same result picked again goes there again).
    jumpTo?: { phone: string; id: string } | null;
}

// Placeholder bubbles shown while a chat's history loads — alternating sides
// like a real conversation, in muted tones over the WhatsApp paper background.
function MessagesSkeleton() {
    const rows = [
        { out: false, w: 'w-48' },
        { out: true, w: 'w-56' },
        { out: false, w: 'w-40' },
        { out: true, w: 'w-44' },
        { out: false, w: 'w-52' },
    ];
    return (
        <div className="flex flex-col space-y-3">
            {rows.map((r, i) => (
                <Skeleton
                    key={i}
                    className={cn('h-10 rounded-lg bg-black/5 dark:bg-white/10', r.w, r.out ? 'self-end' : 'self-start')}
                />
            ))}
        </div>
    );
}

// Under a media placeholder: the file reached (or came from) the customer, but
// the dashboard has no copy — the upload failed, or the file is above the
// chat-media bucket limit (owner decision D20).
function NoCopyNote() {
    return <span className="block text-xs">Salinan tidak disimpan</span>;
}

export function ChatWindow({ phoneNumber, onBack, jumpTo }: ChatWindowProps) {
    const [messages, setMessages] = useState<Message[]>([]);
    const [loadingMsgs, setLoadingMsgs] = useState(true);
    const [newMessage, setNewMessage] = useState('');
    const [sending, setSending] = useState(false);
    const [contactName, setContactName] = useState<string | null>(null);
    const [contactType, setContactType] = useState<string | null>(null);
    const [lastMessageAt, setLastMessageAt] = useState<string | null>(null);
    const [lastInboundAt, setLastInboundAt] = useState<string | null>(null);
    const [crm, setCrm] = useState<{
        lead_stage: string | null;
        event_interest: string | null;
        participant_count: number | null;
        location_pref: string | null;
        vendor_category: string | null;
        vendor_offering: string | null;
        email: string | null;
        event_date_pref: string | null;
        event_goals: string | null;
        budget_range: string | null;
        notes: string | null;
        ai_enabled: boolean;
    }>({
        lead_stage: null,
        event_interest: null,
        participant_count: null,
        location_pref: null,
        vendor_category: null,
        vendor_offering: null,
        email: null,
        event_date_pref: null,
        event_goals: null,
        budget_range: null,
        notes: null,
        ai_enabled: true,
    });
    const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [pendingFile, setPendingFile] = useState<File | null>(null);
    const [uploadingMedia, setUploadingMedia] = useState(false);
    // Reply / quote: the message currently being replied to (null = normal send).
    const [replyingTo, setReplyingTo] = useState<Message | null>(null);
    const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
    const [contactCompany, setContactCompany] = useState<string | null>(null);
    // "Info kontak" beside the conversation (laptop). Stays as it is when
    // another chat is picked, like WhatsApp Web.
    const [infoOpen, setInfoOpen] = useState(false);
    const infoTriggerRef = useRef<HTMLButtonElement>(null);
    const isDesktop = useIsDesktop();
    // Quick replies (balasan cepat): the full list + the two ways to invoke them
    // — the ⚡ picker (searchable) and the "/" autocomplete (keyboard-driven).
    const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
    const [qrPickerOpen, setQrPickerOpen] = useState(false);
    const [qrPickerSearch, setQrPickerSearch] = useState('');
    const [qrHighlight, setQrHighlight] = useState(0);
    const [slashDismissed, setSlashDismissed] = useState(false);
    const [emojiOpen, setEmojiOpen] = useState(false);
    // In-conversation search.
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [matchIndex, setMatchIndex] = useState(0);
    // The normalized query that `matchIndex` was last aligned to (see the
    // render-time reset below).
    const [indexedQuery, setIndexedQuery] = useState('');
    const fileInputRef = useRef<HTMLInputElement>(null);
    const composerRef = useRef<HTMLInputElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    // True while the user is pinned to the bottom. Background refreshes (the 10s
    // poll, realtime inserts) only auto-scroll when this holds — so scrolling up
    // to read history is never yanked back down.
    const atBottomRef = useRef(true);
    // "N pesan belum dibaca", as in WhatsApp: a divider above the first message
    // that arrived since the chat was last opened. Captured once per open,
    // before the badge is cleared. `phone` keeps a marker that resolves late
    // from showing in another chat.
    const [unreadMarker, setUnreadMarker] = useState<{ phone: string; beforeId: string; count: number } | null>(null);
    const unreadDividerRef = useRef<HTMLDivElement>(null);
    // The marker the view has already jumped to (once per marker).
    const jumpedToMarkerRef = useRef<string | null>(null);
    // The message asked for by a search result, while this is its chat, and
    // the request the view has already gone to.
    const jump = jumpTo && jumpTo.phone === phoneNumber ? jumpTo : null;
    const jumpDoneRef = useRef<object | null>(null);
    // The chat whose thread `messages` holds; null while one is loading.
    const threadPhoneRef = useRef<string | null>(null);
    const supabase = createClient();
    const orgId = useCurrentOrgId();
    // The chat on screen. This component is not remounted per chat, so a read
    // that resolves after the user switched chats must be dropped.
    const phoneRef = useRef(phoneNumber);
    useLayoutEffect(() => {
        phoneRef.current = phoneNumber;
    }, [phoneNumber]);

    const handleScroll = useCallback(() => {
        const el = scrollContainerRef.current;
        if (!el) return;
        atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    }, []);

    // Contact info for the header, the CRM strip (phone) and "Info kontak".
    const fetchHeader = useCallback(async () => {
        if (!orgId) return;
        const { data: contactData } = await supabase
            .from('whatsapp_chats')
            .select('contact_name, contact_type, company, last_message_at, last_inbound_at, lead_stage, event_interest, participant_count, location_pref, vendor_category, vendor_offering, email, event_date_pref, event_goals, budget_range, notes, ai_enabled')
            .eq('org_id', orgId)
            .eq('phone_number', phoneNumber)
            .single();
        if (phoneRef.current !== phoneNumber) return; // another chat is open now

        if (contactData) {
            setContactName(contactData.contact_name);
            setContactType(contactData.contact_type);
            setContactCompany(contactData.company);
            setLastMessageAt(contactData.last_message_at);
            setLastInboundAt(contactData.last_inbound_at);
            setCrm({
                lead_stage: contactData.lead_stage,
                event_interest: contactData.event_interest,
                participant_count: contactData.participant_count,
                location_pref: contactData.location_pref,
                vendor_category: contactData.vendor_category,
                vendor_offering: contactData.vendor_offering,
                email: contactData.email,
                event_date_pref: contactData.event_date_pref,
                event_goals: contactData.event_goals,
                budget_range: contactData.budget_range,
                notes: contactData.notes,
                ai_enabled: contactData.ai_enabled ?? true,
            });
        }
    }, [phoneNumber, supabase, orgId]);

    // Whole-thread reads (open, poll, RESYNC, after a send) overlap with the
    // rows merged by id from the bus and can land in any order: the guard
    // keeps a slow read from undoing a newer merge or delete. One per chat.
    const listGuardRef = useRef(createListGuard<Message>());

    // The whole thread, however long. One request holds at most 1,000 rows,
    // and they come oldest first: read in one go, a longer conversation would
    // lose its NEWEST messages without any error.
    const fetchMessages = useCallback(async () => {
        if (!orgId) {
            setLoadingMsgs(false);
            return;
        }
        const guard = listGuardRef.current;
        const ticket = guard.begin();
        const { data, error } = await fetchAllRows<Message>((from, to) =>
            supabase
                .from('whatsapp_messages')
                .select('*')
                .eq('org_id', orgId)
                .eq('phone_number', phoneNumber)
                .order('created_at', { ascending: true })
                // A total order, so that pages neither overlap nor skip a row.
                .order('id', { ascending: true })
                .range(from, to),
        );
        // Another chat is open now, or this chat was left and opened again (a
        // new guard): this read belongs to an earlier visit.
        if (phoneRef.current !== phoneNumber || listGuardRef.current !== guard) return;

        if (error) {
            console.error('Error fetching messages:', error);
            toast.error('Failed to load messages');
        } else {
            threadPhoneRef.current = phoneNumber;
            setMessages((prev) => {
                const next = guard.settle(ticket, data ?? [], prev);
                return next ? next.sort(byCreatedAt) : prev;
            });
        }
        setLoadingMsgs(false);
    }, [phoneNumber, supabase, orgId]);

    // Header + thread: on open, after a send and on the 10 s poll.
    const fetchChat = useCallback(async () => {
        await Promise.all([fetchHeader(), fetchMessages()]);
    }, [fetchHeader, fetchMessages]);

    // Mark this conversation read → clears its unread badge in the chat list.
    // Opening the chat (or a new inbound arriving while it's open) is the "read"
    // signal; the webhook increments unread_count on every inbound. The
    // `.gt(0)` guard skips a needless write (and list refetch) when already 0.
    // Best-effort: a failure just leaves the badge until the next open.
    const markChatRead = useCallback(async () => {
        if (!orgId) return;
        await supabase
            .from('whatsapp_chats')
            .update({ unread_count: 0 })
            .eq('org_id', orgId)
            .eq('phone_number', phoneNumber)
            .gt('unread_count', 0);
    }, [phoneNumber, supabase, orgId]);

    // On open: note how many messages are unread and which is the first of
    // them, then clear the badge. The count has to be read before it is reset.
    const openUnread = useCallback(async () => {
        if (!orgId) return;
        const { data: chat } = await supabase
            .from('whatsapp_chats')
            .select('unread_count')
            .eq('org_id', orgId)
            .eq('phone_number', phoneNumber)
            .maybeSingle();
        const count = chat?.unread_count ?? 0;
        if (count > 0) {
            // unread_count counts customer messages, so the first unread one
            // is the count-th customer message from the end. Fewer rows than
            // that (history trimmed) → no divider.
            const { data: rows } = await supabase
                .from('whatsapp_messages')
                .select('id')
                .eq('org_id', orgId)
                .eq('phone_number', phoneNumber)
                .eq('role', 'user')
                .order('created_at', { ascending: false })
                .range(count - 1, count - 1);
            const first = rows?.[0];
            if (first && phoneRef.current === phoneNumber) {
                setUnreadMarker({ phone: phoneNumber, beforeId: first.id, count });
            }
        }
        await markChatRead();
    }, [orgId, phoneNumber, supabase, markChatRead]);

    // Quick replies are org-global (not per-chat). Load on mount, and refresh
    // whenever the operator invokes them (see the rising-edge effect below) so
    // replies authored in Settings appear without a full page reload.
    const fetchQuickReplies = useCallback(async () => {
        const { data } = await supabase
            .from('quick_replies')
            .select('id, shortcut, content')
            .order('shortcut', { ascending: true });
        if (data) setQuickReplies(data as QuickReply[]);
    }, [supabase]);
    useEffect(() => {
        void fetchQuickReplies();
    }, [fetchQuickReplies]);

    useEffect(() => {
        // New chat selected → show the message skeleton until its history loads,
        // and drop the previous chat's messages so they don't flash here. Start
        // pinned to the bottom so the initial load lands on the latest message.
        atBottomRef.current = true;
        setLoadingMsgs(true);
        setMessages([]);
        threadPhoneRef.current = null;
        listGuardRef.current = createListGuard<Message>();
        fetchChat();
        // Opening the chat clears its unread badge, after noting where the
        // unread messages start (the divider of the previous chat goes first).
        setUnreadMarker(null);
        void openUnread();
        // Switching chats: reset the composer + quick-reply UI so a typed draft,
        // an attached file, or an open "/" menu never bleeds into — and gets sent
        // to — the next customer.
        setNewMessage('');
        setPendingFile(null);
        setQrPickerOpen(false);
        setQrPickerSearch('');
        setSlashDismissed(false);
        setQrHighlight(0);
        setEmojiOpen(false);
        setSearchOpen(false);
        setSearchQuery('');
        setReplyingTo(null);

        // Polling fallback - refresh every 10 seconds
        const pollInterval = setInterval(() => {
            fetchChat();
        }, 10000);

        return () => {
            clearInterval(pollInterval);
        };
    }, [phoneNumber, fetchChat, openUnread]);

    // Live, from the org Realtime bus. A whatsapp_messages event names its rows
    // by id, never the chat: INSERT = new message; UPDATE = delivery-status
    // change (sent → delivered → read, or failed) pushed by the webhook
    // status-callback handler. Read those ids for THIS chat (ids of the org's
    // other chats match nothing) and merge them; a DELETE drops its ids; a
    // truncated event (over 50 rows) or a RESYNC reloads the thread.
    const announcedIdsRef = useRef(new Set<string>());
    const fetchAnnounced = useCallback(async () => {
        const ids = Array.from(announcedIdsRef.current);
        announcedIdsRef.current.clear();
        if (ids.length === 0 || !orgId) return;
        // A burst across the org's chats: one thread read beats a huge id list
        // in the URL (the chat is open, so whatever arrived is read).
        if (ids.length > 50) {
            await fetchMessages();
            if (phoneRef.current !== phoneNumber) return; // another chat is open now
            void markChatRead();
            return;
        }
        const { data, error } = await supabase
            .from('whatsapp_messages')
            .select('*')
            .eq('org_id', orgId)
            .eq('phone_number', phoneNumber)
            .in('id', ids);
        if (error || !data || data.length === 0 || phoneRef.current !== phoneNumber) return;
        const rows = data as Message[];
        // Dedup by id: handleSend() also reloads the thread right after a send.
        listGuardRef.current.noteUpsert(rows.map((m) => m.id));
        setMessages((prev) => upsertMessages(prev, rows));
        // A customer message arriving while the chat is open is read
        // immediately — keep the badge cleared (the webhook just bumped it).
        if (rows.some((m) => m.role === 'user')) void markChatRead();
    }, [orgId, phoneNumber, supabase, markChatRead, fetchMessages]);
    // A short wait: the open chat should feel instant.
    const fetchAnnouncedSoon = useCoalesced(fetchAnnounced, { wait: 150, maxWait: 1000 });
    const fetchMessagesSoon = useCoalesced(fetchMessages);
    useOrgRealtime('whatsapp_messages', (signal) => {
        if (signal.op === 'RESYNC' || signal.truncated) {
            fetchMessagesSoon();
        } else if (signal.op === 'DELETE') {
            const gone = new Set(signal.ids);
            listGuardRef.current.noteDelete(gone);
            setMessages((prev) => prev.filter((m) => !gone.has(m.id)));
        } else {
            for (const id of signal.ids) announcedIdsRef.current.add(id);
            fetchAnnouncedSoon();
        }
    });
    // Contact row changes (rename, or klien/vendor re-classification from the
    // Contacts page, AI mode, the 24 h window) — keep the header + badge live.
    useOrgRefetch('whatsapp_chats', fetchHeader);

    const marker = unreadMarker?.phone === phoneNumber ? unreadMarker : null;
    const markerKey = marker ? `${marker.phone}:${marker.beforeId}` : null;

    useEffect(() => {
        // Opened from a search result: go to that message once, as soon as
        // its thread is on screen. Until then nothing moves (the thread of
        // the previous chat may still be the one rendered).
        if (jump && jumpDoneRef.current !== jump) {
            if (threadPhoneRef.current !== jump.phone) return;
            jumpDoneRef.current = jump;
            const target = document.getElementById(`msg-${jump.id}`);
            if (target) {
                atBottomRef.current = false;
                target.scrollIntoView({ block: 'center' });
                flashMessage(target);
                return;
            }
            // Deleted since the search: the chat opens as it usually does.
        }
        // A chat opened with unread messages lands on the divider once, so
        // reading starts at the first unread message. The scroll handler then
        // updates atBottomRef from where the view ended up. Not when the chat
        // was opened at a found message: the divider shows, the view stays.
        const divider = unreadDividerRef.current;
        if (divider && markerKey && jumpedToMarkerRef.current !== markerKey) {
            jumpedToMarkerRef.current = markerKey;
            if (!jump) {
                divider.scrollIntoView({ block: 'start' });
                return;
            }
        }
        // Follow new messages only when the user is already at the bottom; if
        // they've scrolled up to read history, leave their scroll position alone.
        if (atBottomRef.current && scrollRef.current) {
            scrollRef.current.scrollIntoView({ behavior: 'smooth' });
        }
    }, [messages, markerKey, jump]);

    const handleSend = async () => {
        if (!newMessage.trim()) return;

        // The admin just sent → jump to the bottom to show their new bubble, even
        // if they'd scrolled up. Replying also ends "belum dibaca".
        atBottomRef.current = true;
        setUnreadMarker(null);
        setSending(true);
        try {
            const response = await fetch('/api/chat/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    phone_number: phoneNumber,
                    message: newMessage,
                    context_message_id: replyingTo?.wa_message_id ?? null,
                })
            });

            if (!response.ok) {
                // Server returns { error, code?, fbtrace_id? } for Meta API
                // failures (e.g. past 24h window → code 131047). The reason
                // and code go to the console only; the admin gets a plain
                // message (the toast below).
                const payload = (await response
                    .json()
                    .catch(() => ({} as { error?: string }))) as {
                    error?: string;
                    code?: number;
                };
                throw new Error(payload.error || `HTTP ${response.status}`);
            }

            setNewMessage('');
            setReplyingTo(null);
            // Force-refresh the message list immediately so the admin sees
            // their sent bubble appear. We can't rely on realtime alone
            // (only just enabled it) and the 10s polling interval feels
            // unresponsive — admins thought the send had failed.
            await fetchChat();

        } catch (error) {
            console.error('Error sending message:', error);
            toast.error('Gagal mengirim pesan. Coba lagi; kalau tetap gagal, hubungi tim Qissah.', {
                duration: 10_000,
            });
        } finally {
            setSending(false);
        }
    };

    const handleDeleteContact = async () => {
        setDeleting(true);
        try {
            const res = await fetch(`/api/leads/${encodeURIComponent(phoneNumber)}`, {
                method: 'DELETE',
            });
            if (res.ok || res.status === 404) {
                setDeleteOpen(false);
                toast.success(res.ok ? 'Kontak dihapus permanen' : 'Kontak sudah tidak ada');
                // Close the open conversation; ChatList drops the row via realtime.
                onBack?.();
            } else {
                const err = (await res.json().catch(() => ({}))) as { error?: string };
                throw new Error(err.error ?? `HTTP ${res.status}`);
            }
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Gagal menghapus kontak', {
                duration: 8000,
            });
        } finally {
            setDeleting(false);
        }
    };

    // Object URL for the pending image preview — memoized + revoked so we don't
    // leak a new blob URL on every render.
    const previewUrl = useMemo(
        () => (pendingFile && pendingFile.type.startsWith('image/') ? URL.createObjectURL(pendingFile) : null),
        [pendingFile],
    );
    useEffect(() => {
        return () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
        };
    }, [previewUrl]);

    const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        e.target.value = ''; // let the same file be re-picked after cancel
        if (!f) return;
        const isImage = f.type.startsWith('image/');
        const max = isImage ? 5 * 1024 * 1024 : 100 * 1024 * 1024;
        if (f.size > max) {
            toast.error(`File terlalu besar (maks ${isImage ? '5' : '100'} MB).`);
            return;
        }
        setPendingFile(f);
        // Reply is text-only for now; attaching a file exits reply mode.
        setReplyingTo(null);
    };

    const handleSendMedia = async () => {
        if (!pendingFile) return;
        // The 24h window can lapse after a file was attached (windowExpired is
        // recomputed each render). Media is a free-form message, so a send now
        // would be rejected by Meta (131047) — block it here so the Enter key
        // agrees with the already-disabled Send button.
        if (isWindowExpired(lastInboundAt)) {
            toast.error('Sudah lebih dari 24 jam sejak pesan terakhir pelanggan, jadi lampiran tidak bisa dikirim. Kirim pesan template.');
            return;
        }
        setUploadingMedia(true);
        atBottomRef.current = true;
        try {
            const fd = new FormData();
            fd.append('phone_number', phoneNumber);
            fd.append('file', pendingFile);
            if (newMessage.trim()) fd.append('caption', newMessage.trim());
            const res = await fetch('/api/chat/send-media', { method: 'POST', body: fd });
            if (!res.ok) {
                const payload = (await res.json().catch(() => ({}))) as { error?: string };
                console.error('Error sending media:', payload.error || `HTTP ${res.status}`);
                // A 4xx reason is plain Indonesian for the user (file too big,
                // unsupported type); a 5xx one carries Meta / server detail.
                toast.error(
                    res.status < 500 && payload.error
                        ? payload.error
                        : 'Gagal mengirim file. Coba lagi; kalau tetap gagal, hubungi tim Qissah.',
                    { duration: 10_000 },
                );
                return;
            }
            setPendingFile(null);
            setNewMessage('');
            // Defensive: never let a reply context linger into the next text send.
            setReplyingTo(null);
            await fetchChat();
        } catch (e) {
            console.error('Error sending media:', e);
            toast.error('Gagal mengirim file. Coba lagi; kalau tetap gagal, hubungi tim Qissah.', { duration: 10_000 });
        } finally {
            setUploadingMedia(false);
        }
    };

    const groupedMessages = messages.reduce((acc, msg) => {
        const date = new Date(msg.created_at).toDateString();
        if (!acc[date]) acc[date] = [];
        acc[date].push(msg);
        return acc;
    }, {} as Record<string, Message[]>);

    const toggleAi = async (next: boolean) => {
        setCrm((c) => ({ ...c, ai_enabled: next })); // optimistic
        const { error } = await supabase
            .from('whatsapp_chats')
            .update({ ai_enabled: next })
            .eq('phone_number', phoneNumber);
        if (error) {
            setCrm((c) => ({ ...c, ai_enabled: !next })); // revert
            toast.error('Gagal mengubah mode AI');
        } else {
            toast.success(next ? 'AI aktif — balasan otomatis menyala' : 'Mode manual — AI berhenti membalas otomatis');
        }
    };

    const windowExpired = isWindowExpired(lastInboundAt);

    // What the team knows about the contact: one line under the name in the
    // header, the full list in "Info kontak".
    const isVendor = contactType === 'vendor';
    const stageLabel = crm.lead_stage ? (STAGE_LABELS[crm.lead_stage] ?? crm.lead_stage) : null;
    const pax = crm.participant_count ? `${crm.participant_count} pax` : null;
    // Stored as a lowercase key ("catering", "mc"); shown as on the Vendors page.
    const vendorCategory = !crm.vendor_category
        ? null
        : crm.vendor_category === 'mc'
          ? 'MC'
          : crm.vendor_category.charAt(0).toUpperCase() + crm.vendor_category.slice(1);
    const crmSummary = (
        isVendor
            ? [vendorCategory, crm.vendor_offering]
            : [stageLabel && `Tahap ${stageLabel}`, crm.event_interest, pax, crm.location_pref]
    )
        .filter(Boolean)
        .join(' · ');
    const notes = stripAuditLines(crm.notes) || null;
    const contactDetails: ContactDetail[] = isVendor
        ? [
              { label: 'Kategori', value: vendorCategory },
              { label: 'Tawaran', value: crm.vendor_offering },
              { label: 'Email', value: crm.email },
              { label: 'Catatan', value: notes, multiline: true },
          ]
        : [
              { label: 'Tahap', value: stageLabel },
              { label: 'Jenis acara', value: crm.event_interest },
              { label: 'Peserta', value: pax },
              { label: 'Lokasi', value: crm.location_pref },
              { label: 'Tanggal', value: crm.event_date_pref },
              { label: 'Budget', value: crm.budget_range },
              { label: 'Tujuan', value: crm.event_goals },
              { label: 'Instansi', value: contactCompany },
              { label: 'Email', value: crm.email },
              { label: 'Catatan', value: notes, multiline: true },
          ];

    const closeInfo = () => {
        setInfoOpen(false);
        infoTriggerRef.current?.focus();
    };

    // ---- Quick replies: derived menu state + insert/keyboard handlers ----
    const qrVars = { nama: contactName, perusahaan: contactCompany, event: crm.event_interest };
    const slashQuery = parseSlashQuery(newMessage);
    const slashItems =
        slashQuery !== null ? filterQuickReplies(quickReplies, slashQuery, { prefix: true }) : [];
    // The "/" menu shows only when neither the ⚡ picker nor the emoji panel is
    // open, the input is a bare slash token, there are matches, and Esc hasn't
    // dismissed it.
    const slashOpen =
        !qrPickerOpen && !emojiOpen && slashQuery !== null && slashItems.length > 0 && !slashDismissed;
    const pickerItems = filterQuickReplies(quickReplies, qrPickerSearch);

    // Refresh the list on the rising edge of "quick replies invoked" — the picker
    // opening OR a "/" command starting. Keyed on slashQuery !== null (NOT
    // slashOpen): a stale list would keep slashOpen false and never trigger a
    // refresh, so a newly authored "/promo" would stay invisible.
    const slashActive = slashQuery !== null;
    useEffect(() => {
        if (qrPickerOpen || slashActive) void fetchQuickReplies();
    }, [qrPickerOpen, slashActive, fetchQuickReplies]);

    // Close the emoji / quick-reply panels if the 24h window lapses — otherwise
    // they'd hover over a now-disabled composer.
    useEffect(() => {
        if (windowExpired) {
            setEmojiOpen(false);
            setQrPickerOpen(false);
        }
    }, [windowExpired]);

    // Escape closes the emoji panel from anywhere. The picker never holds focus
    // (Frimousse doesn't auto-focus and its emoji buttons preventDefault focus),
    // so a panel-scoped keydown handler wouldn't fire — use a document listener.
    useEffect(() => {
        if (!emojiOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setEmojiOpen(false);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [emojiOpen]);

    // ---- In-conversation search: matches + navigation + scroll-to-hit ----
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const searchMatchIds = useMemo(() => {
        if (!normalizedQuery) return [] as string[];
        return messages
            .filter((m) => m.content && m.content.toLowerCase().includes(normalizedQuery))
            .map((m) => m.id);
    }, [messages, normalizedQuery]);
    const matchCount = searchMatchIds.length;
    const clampedMatchIndex = matchCount ? Math.max(0, Math.min(matchIndex, matchCount - 1)) : 0;
    const currentMatchId = matchCount ? searchMatchIds[clampedMatchIndex] : null;

    // Reset the selection to the most recent (bottom-most) hit whenever the
    // NORMALIZED query changes — done during render (React's "reset state when a
    // value changes" pattern) so it happens synchronously before the scroll
    // effect runs (no stale-index double-scroll), and a whitespace-only edit,
    // which leaves normalizedQuery unchanged, is a no-op.
    if (indexedQuery !== normalizedQuery) {
        setIndexedQuery(normalizedQuery);
        setMatchIndex(matchCount ? matchCount - 1 : 0);
    }

    const closeSearch = () => {
        setSearchOpen(false);
        setSearchQuery('');
    };
    // Both handlers floor at 0 and no-op when there are no matches, so the index
    // can never go negative (which would strand the counter at "0/N").
    const gotoPrevMatch = () =>
        setMatchIndex((i) => (matchCount ? Math.max(0, Math.min(i, matchCount - 1) - 1) : 0));
    const gotoNextMatch = () =>
        setMatchIndex((i) =>
            matchCount ? Math.min(matchCount - 1, Math.max(0, Math.min(i, matchCount - 1)) + 1) : 0,
        );

    // Focus the search field when the bar opens.
    useEffect(() => {
        if (searchOpen) requestAnimationFrame(() => searchInputRef.current?.focus());
    }, [searchOpen]);

    // Scroll the current hit into view whenever the RESOLVED target message
    // changes. Keyed on the message id (not matchIndex/query) so it fires once
    // per real target change and stays put on the 10s poll — the id is stable
    // while the same hit remains selected.
    useEffect(() => {
        if (!searchOpen || !currentMatchId) return;
        atBottomRef.current = false;
        document.getElementById(`msg-${currentMatchId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, [currentMatchId, searchOpen]);

    // ---- Reply / quote ----
    // Resolve a quoted message locally by matching reply_to_wamid to wa_message_id.
    // System notes are skipped: a note can carry the wamid of the customer
    // message it is about (a contact card's note), and a quote must show that
    // message, not the note.
    const messageByWamid = useMemo(() => {
        const map = new Map<string, Message>();
        for (const m of messages) if (m.wa_message_id && m.role !== 'system') map.set(m.wa_message_id, m);
        return map;
    }, [messages]);

    const messageSnippet = (m: Message): string => {
        if (m.content && m.content.trim()) return m.content;
        switch (m.media_type) {
            case 'image': return '📷 Foto';
            case 'video': return '🎬 Video';
            case 'audio': return '🎤 Pesan suara';
            case 'document': return `📎 ${m.media_filename || 'Dokumen'}`;
            default: return 'Pesan';
        }
    };
    const senderLabel = (m: Message): string =>
        m.role === 'assistant' ? 'Anda' : m.role === 'system' ? 'Sistem' : contactName || phoneNumber;

    const startReply = (m: Message) => {
        setReplyingTo(m);
        // Reply is text-only, so it's mutually exclusive with a pending attachment.
        setPendingFile(null);
        setEmojiOpen(false);
        setQrPickerOpen(false);
        requestAnimationFrame(() => composerRef.current?.focus());
    };

    const scrollToMessage = (id: string) => {
        const target = document.getElementById(`msg-${id}`);
        if (!target) return;
        atBottomRef.current = false;
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        flashMessage(target);
    };

    const insertQuickReply = (qr: QuickReply) => {
        const text = applyQuickReplyVars(qr.content, qrVars);
        setNewMessage((prev) => {
            // Slash path: the whole input is the "/shortcut" token → replace it.
            if (parseSlashQuery(prev) !== null) return text;
            // Picker path with an existing draft → append so typed text isn't lost.
            if (prev.trim()) return prev.endsWith(' ') ? prev + text : `${prev} ${text}`;
            return text;
        });
        setQrPickerOpen(false);
        setQrPickerSearch('');
        setQrHighlight(0);
        // Return focus to the composer so the admin can edit/send right away.
        requestAnimationFrame(() => composerRef.current?.focus());
    };

    // Splice an emoji into the composer at the caret (not just append), then put
    // the cursor right after it. selectionStart/End and setSelectionRange share
    // UTF-16 offsets, so multi-code-unit emoji land correctly. The panel stays
    // open so several emoji can be added in a row.
    const insertAtCaret = (text: string) => {
        const el = composerRef.current;
        // Composer disabled (sending / window expired) — don't insert into a field
        // that can't be sent or is about to be cleared.
        if (el?.disabled) return;
        if (!el) {
            setNewMessage((prev) => prev + text);
            return;
        }
        const start = el.selectionStart ?? el.value.length;
        const end = el.selectionEnd ?? el.value.length;
        setNewMessage((prev) => prev.slice(0, start) + text + prev.slice(end));
        requestAnimationFrame(() => {
            el.focus();
            const pos = start + text.length;
            try {
                el.setSelectionRange(pos, pos);
            } catch {
                /* setSelectionRange can throw on some inputs — ignore */
            }
        });
    };

    const onComposerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!slashOpen) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setQrHighlight((h) => Math.min(h + 1, slashItems.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setQrHighlight((h) => Math.max(h - 1, 0));
        } else if (e.key === 'Enter') {
            // Select the highlighted reply instead of submitting the form.
            e.preventDefault();
            const pick = slashItems[Math.min(qrHighlight, slashItems.length - 1)];
            if (pick) insertQuickReply(pick);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setSlashDismissed(true);
        }
    };

    const headerAvatar = (
        <span className="h-10 w-10 rounded-full bg-[var(--wa-avatar)] flex items-center justify-center shrink-0">
            {isVendor ? (
                <Store className="w-5 h-5 text-orange-500" />
            ) : (
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6 text-[var(--wa-icon)]" aria-hidden="true">
                    <path fillRule="evenodd" d="M7.5 6a4.5 4.5 0 119 0 4.5 4.5 0 01-9 0zM3.751 20.105a8.25 8.25 0 0116.498 0 .75.75 0 01-.437.695A18.683 18.683 0 0112 22.5c-2.786 0-5.433-.608-7.812-1.7a.75.75 0 01-.437-.695z" clipRule="evenodd" />
                </svg>
            )}
        </span>
    );

    // AI/Manual takeover: in the header on a laptop, in the CRM strip on a phone.
    const aiSwitch = (
        <div
            className="flex shrink-0 items-center gap-1.5 select-none"
            title="Saat Manual, AI berhenti membalas otomatis dan Anda menangani chat ini sendiri."
        >
            <span className={cn('text-[12px] font-medium', crm.ai_enabled ? 'text-emerald-600' : 'text-zinc-500')}>
                {crm.ai_enabled ? 'AI aktif' : 'Manual'}
            </span>
            <Switch checked={crm.ai_enabled} onCheckedChange={toggleAi} aria-label="Toggle balasan otomatis AI" />
        </div>
    );

    return (
        <div className="relative flex h-full">
        <div className="flex min-w-0 flex-1 flex-col bg-[var(--wa-paper)]">
            <div className="p-3 border-b flex justify-between items-center gap-2 bg-[var(--wa-panel)] shadow-sm flex-shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                    {onBack && (
                        <button
                            type="button"
                            onClick={onBack}
                            aria-label="Kembali ke daftar chat"
                            className="md:hidden -ml-1 shrink-0 rounded-full p-1.5 text-[var(--wa-header-icon)] hover:bg-black/5 dark:hover:bg-white/10"
                        >
                            <ChevronLeft className="h-5 w-5" />
                        </button>
                    )}
                    {isDesktop ? (
                        // Laptop: one row, as in WhatsApp Web. The name opens
                        // "Info kontak"; what the team knows sits under it.
                        <h2 className="-ml-1 min-w-0">
                            <button
                                ref={infoTriggerRef}
                                type="button"
                                onClick={() => setInfoOpen((open) => !open)}
                                aria-expanded={infoOpen}
                                title="Info kontak"
                                className="-my-1 flex max-w-full items-center gap-2 rounded-lg py-1 pl-1 pr-2 text-left hover:bg-black/5 dark:hover:bg-white/10"
                            >
                                {headerAvatar}
                                <span className="min-w-0">
                                    <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[var(--wa-text)]">
                                        <span className="truncate">{contactName || phoneNumber}</span>
                                        <ContactTypeBadge type={contactType} className="shrink-0" />
                                    </span>
                                    <span className="block truncate text-xs font-normal text-[var(--wa-text-muted)]">
                                        {crmSummary || formatLastActive(lastMessageAt) || phoneNumber}
                                    </span>
                                </span>
                            </button>
                        </h2>
                    ) : (
                        <>
                            {headerAvatar}
                            <div className="min-w-0">
                                <h2 className="font-semibold text-sm text-[var(--wa-text)] flex items-center gap-2 min-w-0">
                                    <span className="truncate">{contactName || phoneNumber}</span>
                                    <ContactTypeBadge type={contactType} />
                                </h2>
                                <p className="text-xs text-[var(--wa-text-muted)] truncate">{formatLastActive(lastMessageAt) || phoneNumber}</p>
                            </div>
                        </>
                    )}
                </div>
                <div className="flex items-center gap-4 text-[var(--wa-header-icon)] shrink-0">
                    {isDesktop && aiSwitch}
                    <button
                        type="button"
                        aria-label="Cari dalam percakapan"
                        onClick={() => setSearchOpen(true)}
                        className="rounded-full p-1 hover:bg-black/5 dark:hover:bg-white/10"
                    >
                        <Search className="h-5 w-5 cursor-pointer hover:text-[var(--wa-text)]" />
                    </button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                type="button"
                                aria-label="Menu kontak"
                                className="rounded-full p-1 hover:bg-black/5 dark:hover:bg-white/10"
                            >
                                <MoreVertical className="h-5 w-5 cursor-pointer hover:text-[var(--wa-text)]" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {isDesktop && (
                                <DropdownMenuItem onClick={() => setInfoOpen(true)}>
                                    <Info className="mr-2 h-4 w-4" />
                                    Info kontak
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                                onClick={() => setDeleteOpen(true)}
                                className="text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
                            >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Hapus kontak
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            {/* Phone only: on a laptop the labels live in "Info kontak". */}
            {!isDesktop && <ChatLabelsBar phoneNumber={phoneNumber} />}

            {searchOpen && (
                <div className="flex items-center gap-2 border-b bg-[var(--wa-panel)] px-3 py-2">
                    <Search className="h-4 w-4 shrink-0 text-[var(--wa-text-muted)]" />
                    <input
                        ref={searchInputRef}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Escape') closeSearch();
                            else if (e.key === 'Enter') {
                                e.preventDefault();
                                if (matchCount === 0) return;
                                if (e.shiftKey) gotoNextMatch();
                                else gotoPrevMatch();
                            }
                        }}
                        placeholder="Cari dalam percakapan…"
                        className="min-w-0 flex-1 bg-transparent text-sm text-[var(--wa-text)] outline-none placeholder:text-[var(--wa-text-muted)]"
                    />
                    <span className="shrink-0 text-xs tabular-nums text-[var(--wa-text-muted)]">
                        {matchCount ? `${clampedMatchIndex + 1}/${matchCount}` : searchQuery.trim() ? '0/0' : ''}
                    </span>
                    <button
                        type="button"
                        onClick={gotoPrevMatch}
                        disabled={matchCount === 0}
                        aria-label="Hasil sebelumnya"
                        className="rounded-full p-1 text-[var(--wa-header-icon)] hover:bg-black/5 disabled:opacity-40 dark:hover:bg-white/10"
                    >
                        <ChevronUp className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={gotoNextMatch}
                        disabled={matchCount === 0}
                        aria-label="Hasil berikutnya"
                        className="rounded-full p-1 text-[var(--wa-header-icon)] hover:bg-black/5 disabled:opacity-40 dark:hover:bg-white/10"
                    >
                        <ChevronDown className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={closeSearch}
                        aria-label="Tutup pencarian"
                        className="rounded-full p-1 text-[var(--wa-header-icon)] hover:bg-black/5 dark:hover:bg-white/10"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}

            {/* CRM context + AI/Manual takeover toggle. Phone only: on a laptop
                the header and "Info kontak" carry both. */}
            {!isDesktop && (
            <div className="px-3 py-1.5 bg-[var(--wa-crm)] border-b flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--wa-text-muted)]">
                    {contactType === 'vendor' ? (
                        crm.vendor_category || crm.vendor_offering ? (
                            <>
                                {crm.vendor_category && (
                                    <span className="capitalize">Kategori: <span className="text-[var(--wa-text)]">{crm.vendor_category}</span></span>
                                )}
                                {crm.vendor_offering && (
                                    <span className="truncate">Tawaran: <span className="text-[var(--wa-text)]">{crm.vendor_offering}</span></span>
                                )}
                            </>
                        ) : (
                            <span className="italic">Belum ada detail vendor</span>
                        )
                    ) : crm.lead_stage || crm.event_interest || crm.participant_count || crm.location_pref ? (
                        <>
                            {crm.lead_stage && (
                                <span>Tahap: <span className="font-medium text-[var(--wa-text)]">{STAGE_LABELS[crm.lead_stage] ?? crm.lead_stage}</span></span>
                            )}
                            {crm.event_interest && <span>Acara: <span className="text-[var(--wa-text)]">{crm.event_interest}</span></span>}
                            {crm.participant_count ? <span><span className="text-[var(--wa-text)]">{crm.participant_count}</span> pax</span> : null}
                            {crm.location_pref && <span className="truncate">{crm.location_pref}</span>}
                        </>
                    ) : (
                        <span className="italic">Belum ada detail lead</span>
                    )}
                </div>
                {aiSwitch}
            </div>
            )}

            <div ref={scrollContainerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-4">
                <div className="flex flex-col space-y-4 pb-4">
                    {loadingMsgs && messages.length === 0 && <MessagesSkeleton />}
                    {Object.entries(groupedMessages).map(([date, msgs]) => (
                        <div key={date} className="flex flex-col space-y-4">
                            <div className="flex justify-center sticky top-2">
                                <span className="bg-[var(--wa-panel)] shadow-sm rounded-lg px-3 py-1 text-xs text-[var(--wa-text-muted)] font-medium">
                                    {formatDayLabel(new Date(date))}
                                </span>
                            </div>
                            {msgs.map((msg) => {
                                if (msg.role === 'system') {
                                    return (
                                        <div id={`msg-${msg.id}`} key={msg.id} className="flex justify-center my-2">
                                            <span className="bg-[#ffeecd] text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-200 text-xs px-3 py-1 rounded-lg text-center shadow-sm max-w-[80%]">
                                                {searchOpen && searchQuery.trim() ? (
                                                    <HighlightedText text={msg.content} query={searchQuery} active={msg.id === currentMatchId} />
                                                ) : (
                                                    msg.content
                                                )}
                                            </span>
                                        </div>
                                    );
                                }

                                const isOutbound = msg.role === 'assistant';
                                const failed = isOutbound && msg.status === 'failed';
                                const aiSource = isOutbound ? aiSourceOf(msg) : null;
                                const replyParent = msg.reply_to_wamid
                                    ? messageByWamid.get(msg.reply_to_wamid)
                                    : undefined;
                                return (
                                    <Fragment key={msg.id}>
                                    {marker?.beforeId === msg.id && (
                                        <div
                                            ref={unreadDividerRef}
                                            role="separator"
                                            className="-mx-4 flex scroll-mt-14 justify-center bg-black/[0.04] py-1.5 dark:bg-white/[0.05]"
                                        >
                                            <span className="rounded-full bg-[var(--wa-bubble-in)] px-3 py-1 text-xs font-medium text-[var(--wa-text-muted)] shadow-sm">
                                                {marker.count} pesan belum dibaca
                                            </span>
                                        </div>
                                    )}
                                    <div
                                        id={`msg-${msg.id}`}
                                        className={cn(
                                            "group max-w-[80%] rounded-lg p-2 px-3 text-sm shadow-sm relative",
                                            msg.role === 'user'
                                                ? "bg-[var(--wa-bubble-in)] self-start text-[var(--wa-text)] rounded-tl-none"
                                                : failed
                                                    ? "bg-red-50 border border-red-300 self-end text-black rounded-tr-none dark:bg-red-950/40 dark:border-red-900 dark:text-red-50"
                                                    : "bg-[var(--wa-bubble-out)] self-end text-[var(--wa-text)] rounded-tr-none"
                                        )}
                                    >
                                        {/* Reply affordance (hover). Only for messages that carry a wamid —
                                            the WhatsApp reply-context needs one — and while the 24h window is open. */}
                                        {/* Not on a syn. key: Meta refuses a reply context it did not issue. */}
                                        {msg.wa_message_id && !msg.wa_message_id.startsWith('syn.') && !windowExpired && (
                                            <button
                                                type="button"
                                                onClick={() => startReply(msg)}
                                                aria-label="Balas pesan ini"
                                                title="Balas"
                                                className="absolute -top-2.5 right-1 z-10 rounded-full border bg-[var(--wa-panel)] p-1 text-[var(--wa-header-icon)] opacity-0 shadow-sm transition-opacity hover:text-[var(--wa-text)] group-hover:opacity-100"
                                            >
                                                <Reply className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                        {msg.reply_to_wamid &&
                                            (replyParent ? (
                                                <QuotedMessage
                                                    className="mb-1"
                                                    sender={senderLabel(replyParent)}
                                                    snippet={messageSnippet(replyParent)}
                                                    onClick={() => scrollToMessage(replyParent.id)}
                                                />
                                            ) : (
                                                <QuotedMessage
                                                    className="mb-1"
                                                    sender="Pesan dikutip"
                                                    snippet="Pesan tidak tersedia"
                                                />
                                            ))}
                                        {msg.media_type === 'image' &&
                                            (msg.media_url ? (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setLightbox({
                                                            url: chatMediaHref(msg.id),
                                                            name: msg.media_filename || 'Gambar',
                                                        })
                                                    }
                                                    className="mb-1 block cursor-zoom-in"
                                                >
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={chatMediaHref(msg.id)}
                                                        alt={msg.media_filename || 'Gambar'}
                                                        loading="lazy"
                                                        className="max-h-64 w-auto max-w-full rounded-md object-cover"
                                                    />
                                                </button>
                                            ) : (
                                                // Storage copy failed but the photo WAS delivered — show a
                                                // placeholder so the bubble isn't blank (mirrors the doc card).
                                                <div className="mb-1 flex items-center gap-2 rounded-md bg-black/5 p-2 opacity-70 dark:bg-white/10">
                                                    <ImageOff className="h-8 w-8 shrink-0 text-[var(--wa-header-icon)]" />
                                                    <span className="min-w-0 flex-1 text-sm">
                                                        <span className="block truncate">
                                                            {msg.media_filename || 'Foto'} — pratinjau tidak tersedia
                                                        </span>
                                                        <NoCopyNote />
                                                    </span>
                                                </div>
                                            ))}
                                        {msg.media_type === 'image' &&
                                            typeof msg.metadata?.photo_reading === 'string' &&
                                            msg.metadata.photo_reading !== '' && (
                                                <div className="mb-1">
                                                    <span className="block text-[11px] text-[var(--wa-text-muted)]">
                                                        Bacaan otomatis (bisa keliru)
                                                    </span>
                                                    <p className="leading-relaxed whitespace-pre-wrap">{msg.metadata.photo_reading}</p>
                                                </div>
                                            )}
                                        {msg.media_type === 'audio' &&
                                            (msg.media_url ? (
                                                <ChatMediaPlayer
                                                    messageId={msg.id}
                                                    kind="audio"
                                                    className="mb-1 h-10 w-56 max-w-full"
                                                />
                                            ) : (
                                                <div className="mb-1 flex items-center gap-2 rounded-md bg-black/5 p-2 opacity-70 dark:bg-white/10">
                                                    <Mic className="h-8 w-8 shrink-0 text-[var(--wa-header-icon)]" />
                                                    <span className="min-w-0 flex-1 text-sm">
                                                        <span className="block truncate">Pesan suara — tidak tersedia</span>
                                                        <NoCopyNote />
                                                    </span>
                                                </div>
                                            ))}
                                        {msg.media_type === 'audio' &&
                                            typeof msg.metadata?.transcript === 'string' &&
                                            msg.metadata.transcript !== '' && (
                                                <div className="mb-1">
                                                    <span className="block text-[11px] text-[var(--wa-text-muted)]">
                                                        Transkrip otomatis (bisa keliru)
                                                    </span>
                                                    <p className="leading-relaxed whitespace-pre-wrap">{msg.metadata.transcript}</p>
                                                </div>
                                            )}
                                        {msg.media_type === 'audio' && msg.metadata?.transcript_skipped === 'too_long' && (
                                            <span className="mb-1 block text-[11px] text-[var(--wa-text-muted)]">
                                                Tidak ditranskripsi: lebih dari 5 menit
                                            </span>
                                        )}
                                        {msg.media_type === 'video' &&
                                            (msg.media_url ? (
                                                <ChatMediaPlayer
                                                    messageId={msg.id}
                                                    kind="video"
                                                    className="mb-1 max-h-64 w-auto max-w-full rounded-md"
                                                />
                                            ) : (
                                                <div className="mb-1 flex items-center gap-2 rounded-md bg-black/5 p-2 opacity-70 dark:bg-white/10">
                                                    <Film className="h-8 w-8 shrink-0 text-[var(--wa-header-icon)]" />
                                                    <span className="min-w-0 flex-1 text-sm">
                                                        <span className="block truncate">Video — tidak tersedia</span>
                                                        <NoCopyNote />
                                                    </span>
                                                </div>
                                            ))}
                                        {msg.media_type === 'document' && (
                                            <a
                                                href={msg.media_url ? chatMediaHref(msg.id) : undefined}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className={cn(
                                                    'mb-1 flex items-center gap-2 rounded-md bg-black/5 p-2 dark:bg-white/10',
                                                    !msg.media_url && 'pointer-events-none opacity-70'
                                                )}
                                            >
                                                <FileText className="h-8 w-8 shrink-0 text-[var(--wa-header-icon)]" />
                                                <span className="min-w-0 flex-1 text-sm">
                                                    <span className="block truncate">{msg.media_filename || 'Dokumen'}</span>
                                                    {!msg.media_url && <NoCopyNote />}
                                                </span>
                                                {msg.media_url && <Download className="h-4 w-4 shrink-0" />}
                                            </a>
                                        )}
                                        {msg.content && (
                                            <p className="leading-relaxed whitespace-pre-wrap">
                                                {searchOpen && searchQuery.trim() ? (
                                                    <HighlightedText text={msg.content} query={searchQuery} active={msg.id === currentMatchId} />
                                                ) : (
                                                    msg.content
                                                )}
                                            </p>
                                        )}
                                        <div className="flex items-center justify-end gap-1 mt-1 text-[10px] text-[var(--wa-text-muted)]">
                                            {aiSource && (
                                                <span
                                                    title={aiSource === 'ai_followup' ? 'Follow-up otomatis dari AI' : 'Dibalas otomatis oleh AI'}
                                                    className="inline-flex items-center gap-0.5 rounded bg-black/[0.06] px-1 py-px font-semibold dark:bg-white/10"
                                                >
                                                    <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                                                    {aiSource === 'ai_followup' ? 'AI · follow-up' : 'AI'}
                                                </span>
                                            )}
                                            <span>
                                                {formatClock(new Date(msg.created_at))}
                                            </span>
                                            {isOutbound && <MessageStatusIcon status={msg.status ?? null} />}
                                        </div>
                                        {failed && (
                                            <div className="mt-1 text-[11px] text-red-700 border-t border-red-200 pt-1 dark:text-red-300 dark:border-red-900/50">
                                                <div className="flex items-start gap-1">
                                                    <AlertCircle className="h-3 w-3 mt-0.5 flex-shrink-0" />
                                                    <div>
                                                        <div className="font-medium">Gagal terkirim</div>
                                                        {msg.error_code === 131047 && (
                                                            <div className="mt-1 italic opacity-90">
                                                                Tips: tunggu pelanggan membalas, atau kirim pesan template.
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    </Fragment>
                                );
                            })}
                        </div>
                    ))}
                    <div ref={scrollRef} />
                </div>
            </div>

            <div className="relative p-3 bg-[var(--wa-panel)] flex flex-col gap-2 flex-shrink-0">
                {(qrPickerOpen || slashOpen) && (
                    <>
                        {qrPickerOpen && (
                            <div
                                className="fixed inset-0 z-40"
                                onClick={() => setQrPickerOpen(false)}
                                aria-hidden
                            />
                        )}
                        <div className="absolute bottom-full left-3 right-3 z-50 mb-2 overflow-hidden rounded-lg border bg-[var(--wa-panel)] shadow-lg">
                            {qrPickerOpen && (
                                <div className="border-b p-2">
                                    <Input
                                        autoFocus
                                        value={qrPickerSearch}
                                        onChange={(e) => { setQrPickerSearch(e.target.value); setQrHighlight(0); }}
                                        placeholder="Cari balasan cepat…"
                                        className="h-9 border-none bg-[var(--wa-search)] text-[var(--wa-text)] focus-visible:ring-0"
                                    />
                                </div>
                            )}
                            {slashOpen && (
                                <div className="border-b px-3 py-1.5 text-[11px] text-[var(--wa-text-muted)]">
                                    Balasan cepat — ↑↓ pilih · Enter sisipkan · Esc tutup
                                </div>
                            )}
                            {quickReplies.length === 0 ? (
                                <div className="px-3 py-3 text-sm text-[var(--wa-text-muted)]">
                                    Belum ada balasan cepat. Tambah di <strong>Pengaturan → Balasan Cepat</strong>.
                                </div>
                            ) : (
                                <QuickReplyMenu
                                    items={qrPickerOpen ? pickerItems : slashItems}
                                    highlight={qrHighlight}
                                    onSelect={insertQuickReply}
                                    onHover={(i) => setQrHighlight(i)}
                                />
                            )}
                        </div>
                    </>
                )}
                {emojiOpen && (
                    <>
                        <div
                            className="fixed inset-0 z-40"
                            onClick={() => setEmojiOpen(false)}
                            aria-hidden
                        />
                        <div className="absolute bottom-full left-3 z-50 mb-2 w-80 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-lg border shadow-lg">
                            <EmojiPickerPanel onPick={insertAtCaret} />
                        </div>
                    </>
                )}
                {windowExpired && (
                    <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-100 px-2.5 py-1.5 text-[12px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                            Sudah lebih dari 24 jam sejak pesan terakhir pelanggan, jadi balasan biasa tidak bisa dikirim. Kirim <strong>pesan template</strong>.
                        </span>
                    </div>
                )}
                {replyingTo && (
                    <div className="flex items-start gap-2 rounded-md border bg-[var(--wa-search)] p-2">
                        <div className="min-w-0 flex-1">
                            <QuotedMessage
                                sender={`Membalas ${senderLabel(replyingTo)}`}
                                snippet={messageSnippet(replyingTo)}
                            />
                        </div>
                        <button
                            type="button"
                            onClick={() => setReplyingTo(null)}
                            aria-label="Batalkan balasan"
                            className="mt-0.5 rounded-full p-1 text-[var(--wa-header-icon)] hover:bg-black/10 dark:hover:bg-white/10"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                )}
                {pendingFile && (
                    <div className="flex items-center gap-2 rounded-md border bg-[var(--wa-search)] p-2">
                        {previewUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={previewUrl} alt="pratinjau" className="h-12 w-12 rounded object-cover" />
                        ) : (
                            <FileText className="h-9 w-9 text-[var(--wa-header-icon)]" />
                        )}
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm text-[var(--wa-text)]">{pendingFile.name}</p>
                            <p className="text-xs text-[var(--wa-text-muted)]">
                                {(pendingFile.size / 1024).toFixed(0)} KB · siap dikirim
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setPendingFile(null)}
                            disabled={uploadingMedia}
                            aria-label="Batalkan lampiran"
                            className="rounded-full p-1 text-[var(--wa-header-icon)] hover:bg-black/10 disabled:opacity-50 dark:hover:bg-white/10"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                )}
                {/* z-50 lifts the toolbar above the panel backdrop (z-40) so a single
                    click on any button acts immediately (e.g. switching pickers) instead
                    of only closing the open panel. */}
                <div className="relative z-50 flex items-center gap-2">
                    <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => setTemplateDialogOpen(true)}
                        title="Kirim pesan template (untuk pelanggan yang pesan terakhirnya lewat 24 jam)"
                        aria-label="Kirim pesan template"
                        className={cn(
                            "h-12 w-12 rounded-lg shrink-0",
                            windowExpired
                                ? "bg-amber-100 text-amber-800 hover:bg-amber-200 ring-1 ring-amber-300 dark:bg-amber-500/15 dark:text-amber-200 dark:ring-amber-500/30 dark:hover:bg-amber-500/25"
                                : "text-[var(--wa-header-icon)] hover:text-[var(--wa-text)] hover:bg-[var(--wa-hover)]"
                        )}
                    >
                        <FileText className="h-5 w-5" />
                    </Button>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"
                        className="hidden"
                        onChange={onPickFile}
                    />
                    <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={windowExpired || uploadingMedia}
                        title="Lampirkan foto atau file"
                        aria-label="Lampirkan file"
                        className="h-12 w-12 rounded-lg shrink-0 text-[var(--wa-header-icon)] hover:text-[var(--wa-text)] hover:bg-[var(--wa-hover)]"
                    >
                        <Paperclip className="h-5 w-5" />
                    </Button>
                    <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => { setQrPickerOpen((o) => !o); setQrPickerSearch(''); setQrHighlight(0); setEmojiOpen(false); }}
                        disabled={windowExpired || uploadingMedia}
                        title="Balasan cepat (atau ketik / di awal pesan)"
                        aria-label="Balasan cepat"
                        className={cn(
                            "h-12 w-12 rounded-lg shrink-0 hover:text-[var(--wa-text)] hover:bg-[var(--wa-hover)]",
                            qrPickerOpen ? "text-[var(--wa-text)] bg-[var(--wa-hover)]" : "text-[var(--wa-header-icon)]"
                        )}
                    >
                        <Zap className="h-5 w-5" />
                    </Button>
                    <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => { setEmojiOpen((o) => !o); setQrPickerOpen(false); }}
                        disabled={windowExpired || uploadingMedia || sending}
                        title="Emoji"
                        aria-label="Emoji"
                        aria-haspopup="dialog"
                        aria-expanded={emojiOpen}
                        className={cn(
                            "h-12 w-12 rounded-lg shrink-0 hover:text-[var(--wa-text)] hover:bg-[var(--wa-hover)]",
                            emojiOpen ? "text-[var(--wa-text)] bg-[var(--wa-hover)]" : "text-[var(--wa-header-icon)]"
                        )}
                    >
                        <Smile className="h-5 w-5" />
                    </Button>
                    <form
                        onSubmit={(e) => { e.preventDefault(); if (pendingFile) { handleSendMedia(); } else { handleSend(); } }}
                        className="flex gap-2 w-full"
                    >
                        <Input
                            ref={composerRef}
                            value={newMessage}
                            onChange={(e) => { setNewMessage(e.target.value); setSlashDismissed(false); setQrHighlight(0); }}
                            onKeyDown={onComposerKeyDown}
                            placeholder={
                                pendingFile
                                    ? 'Tambah caption (opsional)…'
                                    : windowExpired
                                        ? 'Lewat 24 jam — kirim pesan template'
                                        : 'Ketik pesan'
                            }
                            disabled={sending || uploadingMedia || (windowExpired && !pendingFile)}
                            className="bg-[var(--wa-search)] border-none focus-visible:ring-0 rounded-lg py-6 text-[var(--wa-text)] disabled:opacity-60"
                        />
                        <Button
                            type="submit"
                            size="icon"
                            disabled={sending || uploadingMedia || windowExpired || (!pendingFile && !newMessage.trim())}
                            className={cn(
                                "h-12 w-12 rounded-lg shrink-0 transition-all",
                                (pendingFile || newMessage.trim()) && !windowExpired ? "bg-[#00a884] hover:bg-[#008f6f]" : "bg-transparent text-muted-foreground hover:bg-transparent"
                            )}
                        >
                            {uploadingMedia ? (
                                <Loader2 className="h-5 w-5 animate-spin text-white" />
                            ) : (
                                <Send className={cn("h-5 w-5", (pendingFile || newMessage.trim()) && !windowExpired ? "text-white" : "text-muted-foreground")} />
                            )}
                        </Button>
                    </form>
                </div>
            </div>
        </div>

            {isDesktop && infoOpen && (
                <ContactInfoPanel
                    phoneNumber={phoneNumber}
                    contactName={contactName}
                    contactType={contactType}
                    lastActive={formatLastActive(lastMessageAt)}
                    details={contactDetails}
                    onClose={closeInfo}
                    onDelete={() => setDeleteOpen(true)}
                />
            )}

            <Dialog open={!!lightbox} onOpenChange={(o) => { if (!o) setLightbox(null); }}>
                <DialogContent className="max-w-2xl">
                    <DialogTitle className="truncate pr-8 text-sm font-medium">
                        {lightbox?.name || 'Pratinjau'}
                    </DialogTitle>
                    {lightbox && (
                        <div className="flex flex-col items-center gap-2">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={lightbox.url}
                                alt={lightbox.name}
                                className="mx-auto max-h-[75vh] w-auto max-w-full rounded-md object-contain"
                            />
                            <a
                                href={lightbox.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-muted-foreground underline hover:text-foreground"
                            >
                                Buka ukuran asli di tab baru
                            </a>
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            <ConfirmDialog
                open={deleteOpen}
                onOpenChange={setDeleteOpen}
                tone="danger"
                title="Hapus kontak ini?"
                confirmLabel="Hapus permanen"
                busyLabel="Menghapus…"
                busy={deleting}
                onConfirm={handleDeleteContact}
            >
                Seluruh <strong>chat, file media (foto, dokumen, pesan suara), proposal, memori AI, dan data kontak</strong> untuk{' '}
                <strong>{contactName || phoneNumber}</strong> akan dihapus permanen
                dan tidak bisa dikembalikan. Bila kontak punya booking, penghapusan
                ditolak demi menjaga data pesanan.
            </ConfirmDialog>

            <SendTemplateDialog
                open={templateDialogOpen}
                onOpenChange={setTemplateDialogOpen}
                phoneNumber={phoneNumber}
                onSent={fetchChat}
            />
        </div>
    );
}
