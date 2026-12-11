"use client";

import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
    BookOpen,
    Home,
    MessageSquare,
    Settings,
    ShoppingBag,
    MessageCircle,
    LogOut,
    Users,
    ClipboardList,
    Bug,
    Kanban,
    Calendar,
    Building2,
    BarChart3,
    ListChecks,
    PanelLeftClose,
    PanelLeftOpen,
    type LucideIcon,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { ModeToggle } from "@/components/mode-toggle"
import { Brand } from "@/components/brand"
import { FollowupBadge } from "@/components/followup-badge"
import { NotificationBell } from "@/components/notifications/notification-bell"
import { unsubscribeFromPushOnLogout } from "@/lib/notifications/push"

type NavItem = {
    href: string
    label: string
    icon: LucideIcon
    // Detail routes (e.g. /dashboard/chats?phone=…) keep the parent active.
    match?: "exact" | "startsWith"
}

// Single source of truth for the nav — consumed by both the desktop rail and the
// mobile drawer so the two can never drift apart.
const NAV_ITEMS: NavItem[] = [
    { href: "/dashboard", label: "Beranda", icon: Home },
    { href: "/dashboard/chats", label: "WhatsApp", icon: MessageCircle, match: "startsWith" },
    { href: "/dashboard/knowledge", label: "Knowledge Base", icon: BookOpen },
    { href: "/dashboard/products", label: "Paket Acara", icon: ShoppingBag },
    { href: "/dashboard/orders", label: "Bookings", icon: ClipboardList },
    { href: "/dashboard/pipeline", label: "Pipeline", icon: Kanban },
    { href: "/dashboard/followup", label: "Follow-up", icon: ListChecks },
    { href: "/dashboard/calendar", label: "Kalender", icon: Calendar },
    { href: "/dashboard/reports", label: "Laporan", icon: BarChart3 },
    { href: "/dashboard/chat", label: "AI Chat", icon: MessageSquare },
    { href: "/dashboard/contacts", label: "Kontak", icon: Users, match: "startsWith" },
    { href: "/dashboard/vendors", label: "Vendors", icon: Building2, match: "startsWith" },
    { href: "/dashboard/settings", label: "Pengaturan", icon: Settings },
]

// Persisted like shadcn/ui's sidebar: a cookie so the choice survives reloads and,
// read server-side in the dashboard layout, sets the initial width with no
// collapse/expand flash on load.
const COLLAPSE_COOKIE = "sidebar_collapsed"
// The inbox keeps a choice of its own. It is an edge-to-edge workspace (see
// app/dashboard/chats/page.tsx) that opens with the icon rail, as in WhatsApp
// Web, until the user shows the menu there; the choice made on the other
// pages is left alone.
const CHATS_COLLAPSE_COOKIE = "sidebar_collapsed_chats"

// Row height of the icon rail. The rail holds 18 rows (brand, toggle, 13
// destinations, 3 utilities); at the default 36px plus the roomier spacing of
// the full menu it is 800px tall, more than a laptop window (about 630 to 730px
// of page height). At 32px with tight spacing it is about 650px. A window
// shorter than that scrolls the rail.
const RAIL_ROW = "h-8"

function isActive(pathname: string, item: NavItem): boolean {
    return item.match === "startsWith"
        ? pathname.startsWith(item.href)
        : pathname === item.href
}

// Active state is a left "you are here" rail (a 2px --primary bar inset on the
// edge) plus a quiet accent fill — a tab-style marker rather than a filled
// button, shared identically by the rail and the drawer. Collapsed centres the
// icon and drops the gap/padding so it reads as a pure icon rail; its rows are
// a step shorter (see RAIL_ROW) so the whole rail fits a laptop window.
function navItemClasses(active: boolean, collapsed: boolean): string {
    return cn(
        "relative w-full font-normal text-sidebar-foreground/70",
        collapsed ? cn(RAIL_ROW, "justify-center gap-0 px-0") : "justify-start gap-2",
        "hover:bg-sidebar-accent hover:text-sidebar-foreground",
        active &&
            "bg-sidebar-accent font-medium text-sidebar-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-brand-gold before:content-['']"
    )
}

/**
 * The nav body shared by the desktop rail and the mobile drawer.
 * `onNavigate` lets the drawer close itself the moment a link is tapped.
 * `collapsed` renders the icon-only rail; `onToggleCollapse` (desktop only) adds
 * the collapse/expand control. Collapsed items expose their label via `title`.
 * `businessName` (the org's own Profil Bisnis name, D42) shows under the brand
 * on one truncated line; hidden when collapsed or null.
 */
export function SidebarNav({
    onNavigate,
    collapsed = false,
    onToggleCollapse,
    businessName,
}: {
    onNavigate?: () => void
    collapsed?: boolean
    onToggleCollapse?: () => void
    businessName?: string | null
}) {
    const pathname = usePathname()
    const router = useRouter()
    const supabase = createClient()

    const handleLogout = async () => {
        onNavigate?.()
        // Drop this device's Web Push subscription BEFORE signOut (the server
        // call needs the session). Best-effort and time-boxed — never blocks
        // logout.
        await unsubscribeFromPushOnLogout()
        // Only THIS device. The default scope ('global') revokes every session
        // of the account, and a tenant whose staff share one login (IJK, D41)
        // would see one person's "Keluar" log everyone else out (audit
        // 2026-12-11, KEA-104).
        await supabase.auth.signOut({ scope: "local" })
        router.push("/login")
        router.refresh()
    }

    return (
        // `relative` keeps absolutely positioned bits (the sr-only label of the
        // theme button) inside this scroller; without it they sit at their
        // unscrolled position and make the page itself scrollable.
        <div className="relative flex flex-1 flex-col justify-between overflow-y-auto [scrollbar-color:color-mix(in_srgb,var(--sidebar-foreground)_25%,transparent)_transparent] [scrollbar-width:thin]">
            <div className={collapsed ? "py-2" : "py-4"}>
                <div className={collapsed ? "px-2" : "px-3 py-2"}>
                    <div
                        className={cn(
                            "flex items-center",
                            collapsed ? "mb-2 flex-col gap-1" : "mb-3 gap-1 px-4"
                        )}
                    >
                        <Brand collapsed={collapsed} />
                        {onToggleCollapse && (
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label={collapsed ? "Tampilkan menu" : "Ciutkan menu"}
                                title={collapsed ? "Tampilkan menu (Ctrl/⌘ B)" : "Ciutkan menu (Ctrl/⌘ B)"}
                                onClick={onToggleCollapse}
                                className={cn(
                                    "size-8 shrink-0 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                                    !collapsed && "ml-auto"
                                )}
                            >
                                {collapsed ? (
                                    <PanelLeftOpen className="size-4" />
                                ) : (
                                    <PanelLeftClose className="size-4" />
                                )}
                            </Button>
                        )}
                    </div>
                    {businessName && !collapsed && (
                        <p
                            title={businessName}
                            className="-mt-1 mb-3 truncate px-4 text-xs font-medium text-sidebar-foreground/70"
                        >
                            {businessName}
                        </p>
                    )}
                    <nav className={collapsed ? "space-y-0.5" : "space-y-1"}>
                        {NAV_ITEMS.map((item) => {
                            const Icon = item.icon
                            return (
                                <Button
                                    key={item.href}
                                    asChild
                                    variant="ghost"
                                    title={collapsed ? item.label : undefined}
                                    className={navItemClasses(isActive(pathname, item), collapsed)}
                                >
                                    <Link href={item.href} onClick={onNavigate}>
                                        <Icon className="size-4 shrink-0" />
                                        {!collapsed && item.label}
                                        {item.href === "/dashboard/followup" && (
                                            <FollowupBadge collapsed={collapsed} />
                                        )}
                                    </Link>
                                </Button>
                            )
                        })}
                        {process.env.NODE_ENV === "development" && (
                            <Button
                                asChild
                                variant="ghost"
                                title={collapsed ? "Debug Chats" : undefined}
                                className={cn(
                                    navItemClasses(pathname === "/dashboard/debug-chats", collapsed),
                                    "text-orange-500/80 hover:text-orange-500 dark:text-orange-400/80 dark:hover:text-orange-400"
                                )}
                            >
                                <Link href="/dashboard/debug-chats" onClick={onNavigate}>
                                    <Bug className="size-4 shrink-0" />
                                    {!collapsed && "Debug Chats"}
                                </Link>
                            </Button>
                        )}
                    </nav>
                </div>
            </div>
            <div
                className={
                    collapsed
                        ? "space-y-0.5 px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
                        : "space-y-1 px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
                }
            >
                {collapsed ? (
                    <div className={cn(RAIL_ROW, "flex items-center justify-center")}>
                        <NotificationBell variant="icon" />
                    </div>
                ) : (
                    <NotificationBell variant="row" />
                )}
                <ModeToggle collapsed={collapsed} className={collapsed ? RAIL_ROW : undefined} />
                <Button
                    variant="ghost"
                    title={collapsed ? "Keluar" : undefined}
                    className={cn(
                        "w-full gap-2 text-red-500 hover:bg-red-500/10 hover:text-red-600 dark:hover:bg-red-950/40",
                        collapsed ? cn(RAIL_ROW, "justify-center px-0") : "justify-start"
                    )}
                    onClick={handleLogout}
                >
                    <LogOut className="size-4 shrink-0" />
                    {!collapsed && "Keluar"}
                </Button>
            </div>
        </div>
    )
}

type SidebarProps = React.HTMLAttributes<HTMLDivElement> & {
    /** Initial collapsed state, read from the cookie server-side (avoids a flash). */
    defaultCollapsed?: boolean
    /** The same for the inbox, which opens collapsed unless the user chose otherwise. */
    defaultChatsCollapsed?: boolean
    /** The org's own business name (D42), or null to show none. */
    businessName?: string | null
}

/**
 * Desktop rail. Hidden below md, where <MobileNav /> takes over with a drawer.
 * Collapses to an icon-only rail (WhatsApp-Web style); the choice persists via a
 * cookie and toggles with the control in the header or Cmd/Ctrl+B. The inbox
 * remembers its own choice (see CHATS_COLLAPSE_COOKIE).
 */
export function Sidebar({
    className,
    defaultCollapsed = false,
    defaultChatsCollapsed = true,
    businessName,
}: SidebarProps) {
    const [collapsed, setCollapsed] = useState(defaultCollapsed)
    const [chatsCollapsed, setChatsCollapsed] = useState(defaultChatsCollapsed)
    const inChats = usePathname().startsWith("/dashboard/chats")

    const toggle = useCallback(() => {
        const set = inChats ? setChatsCollapsed : setCollapsed
        const cookie = inChats ? CHATS_COLLAPSE_COOKIE : COLLAPSE_COOKIE
        set((c) => {
            const next = !c
            document.cookie = `${cookie}=${next ? "1" : "0"}; path=/; max-age=31536000; SameSite=Lax`
            return next
        })
    }, [inChats])

    // Cmd/Ctrl+B toggles the rail — same shortcut shadcn/ui's sidebar uses. The
    // setState lives in a keydown handler (not the effect body), so it stays clear
    // of the repo's no-setState-in-effect rule.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key.toLowerCase() === "b" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                toggle()
            }
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [toggle])

    const isCollapsed = inChats ? chatsCollapsed : collapsed

    return (
        <aside
            className={cn(
                "hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-in-out md:flex",
                // The inbox is exactly one screen tall, so a long menu scrolls
                // inside the sidebar instead of moving the conversation.
                inChats ? "md:h-dvh" : "md:min-h-dvh",
                isCollapsed ? "w-16" : "w-64",
                className
            )}
        >
            <SidebarNav collapsed={isCollapsed} onToggleCollapse={toggle} businessName={businessName} />
        </aside>
    )
}
