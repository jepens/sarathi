import { cookies } from "next/headers"
import { Sidebar } from "@/components/sidebar"
import { MobileNav } from "@/components/mobile-nav"
import { NavProgress } from "@/components/nav-progress"
import { NotificationProvider } from "@/components/notifications/notification-provider"
import { CurrentOrgProvider } from "@/components/current-org-provider"
import { OrgRealtimeProvider } from "@/components/realtime/org-realtime-provider"
import { SwRegister } from "@/components/sw-register"
import { redirect } from "next/navigation"
import { requireOrgContext } from "@/lib/settings/org-context"
import { getBusinessName } from "@/lib/settings/business-profile"

export default async function DashboardLayout({
    children,
}: {
    children: React.ReactNode
}) {
    // Read the persisted collapse choice server-side so the rail renders at its
    // final width immediately (no collapse/expand flash on load).
    const cookieStore = await cookies()
    const sidebarCollapsed = cookieStore.get("sidebar_collapsed")?.value === "1"
    // The inbox has its own choice and opens with the icon rail by default.
    const chatsSidebarCollapsed = cookieStore.get("sidebar_collapsed_chats")?.value !== "0"
    // Defense in depth behind the proxy redirect: no verified session → login.
    // The same cached context (React cache) is reused by pages below, and
    // gives client components that write tenant rows the user's org — the
    // same resolver as the API routes. A signed-in non-member gets orgId null
    // (writes refuse with a clear message).
    const access = await requireOrgContext()
    // Redirect ONLY when there is genuinely no session (401). If the session
    // could not be verified right now (503: Auth unreachable / retryable
    // error) the proxy may still see the user as signed in and bounce /login
    // back here — a redirect loop. Throw instead so Next renders the error
    // page (app/error.tsx — the boundary above this layout — offers a retry).
    if (!access.ok && access.status === 401) redirect("/login")
    if (!access.ok && access.status === 503) throw new Error(access.error)
    const orgId = access.ok ? access.orgId : null
    // The org's own name under the brand in the nav (D42), read with the
    // user's client (RLS). null (empty, no org, read failed) shows nothing.
    const businessName = access.ok ? await getBusinessName(access.supabase, access.orgId) : null
    return (
        // Stack on mobile (top bar + content), side-by-side rail + content on md+.
        // min-h-dvh so the shell respects mobile browser chrome. The org
        // realtime provider opens the tab's ONE private org channel (live
        // updates for every page); the notification provider inside it wraps
        // the shell so the inbound-message notifier + bell control are live on
        // every dashboard page.
        <CurrentOrgProvider orgId={orgId}>
            <OrgRealtimeProvider>
                <NotificationProvider>
                    <div className="flex min-h-dvh flex-col bg-background md:flex-row">
                        {/* Registered here, not in the root layout, so the
                            public landing page never installs the app's
                            service worker. Once registered at scope "/" it
                            still controls the whole app origin. */}
                        <SwRegister />
                        <NavProgress />
                        <Sidebar
                            defaultCollapsed={sidebarCollapsed}
                            defaultChatsCollapsed={chatsSidebarCollapsed}
                            businessName={businessName}
                        />
                        <div className="flex min-w-0 flex-1 flex-col">
                            <MobileNav businessName={businessName} />
                            {/* A page whose root carries `data-fullbleed`
                                (the inbox) fills the area edge to edge from
                                md up; every other page keeps the padding. */}
                            <main className="flex-1 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:p-8 md:has-[>[data-fullbleed]]:p-0">
                                {children}
                            </main>
                        </div>
                    </div>
                </NotificationProvider>
            </OrgRealtimeProvider>
        </CurrentOrgProvider>
    )
}
