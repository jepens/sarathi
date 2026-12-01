import { cn } from "@/lib/utils"
import { SarathiMark } from "@/components/sarathi-mark"

// "Sarathi by Qissah" lockup (D42): the Chakra-dial mark chip + the wordmark
// with a small "by Qissah" text credit (there is no Qissah logo). The mark chip
// stays dark in both themes (an "app icon" chip), matching the marketing/auth
// surfaces. Used by both the desktop rail and the mobile top bar. `collapsed`
// drops the wordmark to just the chip for the icon-only rail.
export function Brand({ className, collapsed = false }: { className?: string; collapsed?: boolean }) {
    return (
        <div className={cn("flex items-center gap-2.5", className)}>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-brand-brass/40 bg-brand-surface">
                <SarathiMark className="h-[22px] w-[22px]" />
            </span>
            {!collapsed && (
                <span className="flex flex-col gap-1">
                    <span className="text-lg font-semibold leading-none tracking-tight text-sidebar-foreground">
                        Sarathi
                    </span>
                    <span className="text-[10px] font-medium uppercase tracking-wide text-sidebar-foreground/50">
                        by Qissah
                    </span>
                </span>
            )}
        </div>
    )
}
