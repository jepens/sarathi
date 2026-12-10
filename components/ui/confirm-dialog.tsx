"use client"

import type { ReactNode } from "react"
import { AlertTriangle, Info } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { qissahFontVariables } from "@/lib/site/fonts"
import { cn } from "@/lib/utils"

const TONES = {
    // Deleting, cancelling: the action cannot be taken back.
    danger: {
        Icon: AlertTriangle,
        chip: "bg-destructive/10 text-destructive",
        confirm: "bg-destructive text-white hover:bg-destructive/90 dark:bg-destructive/70",
    },
    // Everything else: the brand's one accent (kunyit) with ink text on it.
    default: {
        Icon: Info,
        chip: "bg-q-kunyit/20 text-q-malam dark:bg-q-kunyit/15 dark:text-q-kunyit",
        confirm: "bg-q-kunyit text-[#14183a] hover:bg-q-kunyit/90",
    },
} as const

/**
 * The app's one confirmation box, in the Qissah look (docs/brand): the title
 * in the display face, kunyit for the action, red only when something is
 * destroyed. It asks one question and offers two answers; the confirm label
 * names the action ("Hapus label"), never a bare "OK".
 *
 * With `cancelLabel={null}` it is a notice with a single button, for the rare
 * message that must be acknowledged (a passing notice is a toast instead).
 *
 * While `busy` the box cannot be closed and both buttons are disabled, so an
 * action in flight is not fired twice or abandoned halfway.
 */
export function ConfirmDialog({
    open,
    onOpenChange,
    tone = "default",
    title,
    children,
    details,
    confirmLabel,
    busyLabel,
    cancelLabel = "Batal",
    busy = false,
    onConfirm,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    tone?: keyof typeof TONES
    title: ReactNode
    /** One or two sentences: what will happen. */
    children?: ReactNode
    /** Extra facts under the description, e.g. which record is affected. */
    details?: ReactNode
    confirmLabel: string
    /** Shown on the confirm button while `busy`, e.g. "Menghapus…". */
    busyLabel?: string
    cancelLabel?: string | null
    busy?: boolean
    onConfirm: () => void
}) {
    const { Icon, chip, confirm } = TONES[tone]
    return (
        <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
            <DialogContent
                // A decision, not a form: announced as an alert to screen readers.
                role="alertdialog"
                showCloseButton={false}
                className={cn(qissahFontVariables, "gap-5 sm:max-w-md")}
            >
                <DialogHeader className="gap-3 text-left">
                    <span aria-hidden="true" className={cn("grid size-10 place-items-center rounded-xl", chip)}>
                        <Icon className="size-5" />
                    </span>
                    <DialogTitle className="q-display text-xl leading-tight">{title}</DialogTitle>
                    {children ? (
                        <DialogDescription className="leading-relaxed">{children}</DialogDescription>
                    ) : null}
                </DialogHeader>
                {details}
                <DialogFooter>
                    {cancelLabel !== null && (
                        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                            {cancelLabel}
                        </Button>
                    )}
                    <Button onClick={onConfirm} disabled={busy} className={confirm}>
                        {busy && busyLabel ? busyLabel : confirmLabel}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
