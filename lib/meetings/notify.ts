import type { BusinessProfile } from '@/lib/settings/business-profile';
import { buildMeetingIcs } from './ics';
import { MEETING_TZ } from './rules';

// Email the meeting details + a calendar invite (.ics) to the org's sales team
// and the customer via Resend, as the org: its sender (resolveSender), its
// sales emails (resolveMeetings) and its Business Profile name and website.
// The caller skips the invite when the org has no sender; without
// RESEND_API_KEY it returns { sent:false } and the booking still succeeds.

export interface MeetingNotifyInput {
    uid: string;
    title: string;
    start: Date;
    durationMin: number;
    joinUrl: string;
    meetingPassword?: string | null;
    notes?: string | null;
    customer: { name?: string | null; email?: string | null };
}

export interface MeetingInviteOrg {
    sender: { from: string; replyTo?: string };
    salesEmails: string[];
    profile: Pick<BusinessProfile, 'businessName' | 'website'>;
}

export interface MeetingNotifyResult {
    sent: boolean;
    skippedReason?: string;
    recipients: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isEmail(x: string | null | undefined): x is string {
    return !!x && EMAIL_RE.test(x.trim());
}

// A sender may be "Name <address@domain>": pull the bare address out for the
// iCalendar ORGANIZER field.
function bareEmail(from: string): string {
    const m = from.match(/<([^>]+)>/);
    return (m ? m[1] : from).trim();
}

export async function sendMeetingInvite(
    input: MeetingNotifyInput,
    org: MeetingInviteOrg,
): Promise<MeetingNotifyResult> {
    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey) {
        return { sent: false, skippedReason: 'RESEND_API_KEY not set', recipients: [] };
    }

    // De-duplicate; only include the customer when their email is valid.
    const salesEmails = org.salesEmails.filter(isEmail);
    const recipients = Array.from(
        new Set(
            [...salesEmails, input.customer.email]
                .filter(isEmail)
                .map((e) => e.trim().toLowerCase()),
        ),
    );
    if (recipients.length === 0) {
        return { sent: false, skippedReason: 'no valid recipients', recipients: [] };
    }

    const whenLabel =
        new Intl.DateTimeFormat('id-ID', {
            timeZone: MEETING_TZ,
            dateStyle: 'full',
            timeStyle: 'short',
        }).format(input.start) + ' WIB';

    const businessName = org.profile.businessName;
    const organizerEmail = bareEmail(org.sender.replyTo ?? org.sender.from);
    const ics = buildMeetingIcs({
        uid: input.uid,
        title: input.title,
        description: buildPlainDescription(input, whenLabel),
        start: input.start,
        durationMin: input.durationMin,
        location: input.joinUrl,
        organizer: { name: businessName, email: organizerEmail },
        attendees: [
            ...salesEmails.map((email) => ({ name: `Tim ${businessName}`, email })),
            ...(isEmail(input.customer.email)
                ? [{ name: input.customer.name ?? 'Customer', email: input.customer.email }]
                : []),
        ],
    });

    try {
        const { Resend } = await import('resend');
        const resend = new Resend(resendKey);

        const attachments = ics
            ? [{ filename: 'undangan-meeting.ics', content: Buffer.from(ics, 'utf-8') }]
            : undefined;

        const { error } = await resend.emails.send({
            from: org.sender.from,
            ...(org.sender.replyTo ? { replyTo: org.sender.replyTo } : {}),
            to: recipients,
            subject: `Meeting terjadwal: ${input.title} — ${whenLabel}`,
            html: buildEmailHtml(input, whenLabel, org.profile),
            attachments,
        });
        if (error) {
            return { sent: false, skippedReason: error.message, recipients };
        }
        return { sent: true, recipients };
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'Resend send failed';
        return { sent: false, skippedReason: msg, recipients };
    }
}

function buildPlainDescription(input: MeetingNotifyInput, whenLabel: string): string {
    return [
        `Meeting online: ${input.title}`,
        `Waktu: ${whenLabel} (${input.durationMin} menit)`,
        `Link: ${input.joinUrl}`,
        input.meetingPassword ? `Passcode: ${input.meetingPassword}` : null,
        input.notes ? `Catatan: ${input.notes}` : null,
    ]
        .filter(Boolean)
        .join('\n');
}

function buildEmailHtml(input: MeetingNotifyInput, whenLabel: string, profile: MeetingInviteOrg['profile']): string {
    const rows: string[] = [
        `<p><strong>Waktu:</strong> ${escapeHtml(whenLabel)} (${input.durationMin} menit)</p>`,
        `<p><strong>Link meeting:</strong> <a href="${escapeAttr(input.joinUrl)}">${escapeHtml(input.joinUrl)}</a></p>`,
    ];
    if (input.meetingPassword) {
        rows.push(`<p><strong>Passcode:</strong> ${escapeHtml(input.meetingPassword)}</p>`);
    }
    if (input.notes) {
        rows.push(`<p><strong>Catatan:</strong> ${escapeHtml(input.notes)}</p>`);
    }
    // The org's name, plus its website without the scheme or a trailing slash.
    const website = profile.website.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const footer = escapeHtml(profile.businessName) + (website ? ` · ${escapeHtml(website)}` : '');

    return `<!DOCTYPE html>
<html><body style="font-family:-apple-system,Segoe UI,sans-serif;color:#0f172a;max-width:560px;margin:0 auto;padding:24px;">
  <p>Halo,</p>
  <p>Sebuah meeting online telah dijadwalkan:</p>
  <h2 style="font-size:18px;margin:8px 0;">${escapeHtml(input.title)}</h2>
  ${rows.join('\n  ')}
  <p style="margin-top:16px;">Undangan kalender terlampir (file .ics) — klik untuk menambahkannya ke Google/Outlook/Apple Calendar.</p>
  <p style="margin-top:24px;color:#64748b;font-size:13px;">${footer}</p>
</body></html>`;
}

function escapeHtml(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// For href attributes: escape quotes/brackets so a crafted URL can't break out.
function escapeAttr(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
