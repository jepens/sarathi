import { cn } from "@/lib/utils"
import { QissahMark } from "@/components/landing/qissah-mark"

// The Qissah lockup: the mark in a chip, then the name. The chip stays dark in
// both themes (an "app icon" chip), matching the auth surfaces. Used by both
// the desktop rail and the mobile top bar. `collapsed` drops the name to just
// the chip for the icon-only rail.
export function Brand({ className, collapsed = false }: { className?: string; collapsed?: boolean }) {
    return (
        <div className={cn("flex items-center gap-2.5", className)}>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-brand-brass/40 bg-brand-surface text-brand-bone">
                <QissahMark className="h-[22px] w-[22px]" />
            </span>
            {!collapsed && (
                <span className="text-lg font-semibold leading-none tracking-tight text-sidebar-foreground">
                    Qissah
                </span>
            )}
        </div>
    )
}
