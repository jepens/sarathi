import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The meeting invite speaks as the booking org: its sender and reply-to, its
// sales emails, its Business Profile name and website (PR-6). The default
// org's (Sailendra's) subject and html stay exactly as before. Fake addresses.

const h = vi.hoisted(() => ({ send: vi.fn(), keys: [] as string[] }));

vi.mock('resend', () => ({
    Resend: class {
        emails = { send: h.send };
        constructor(key: string) {
            h.keys.push(key);
        }
    },
}));

import { sendMeetingInvite, type MeetingInviteOrg, type MeetingNotifyInput } from '@/lib/meetings/notify';

const START = new Date('2030-06-04T07:00:00Z'); // Tue 4 Jun 2030, 14:00 WIB
const ZOOM_KODE = '4821'; // fake meeting passcode
const INPUT: MeetingNotifyInput = {
    uid: 'meeting-m1@sarathi',
    title: 'PT Maju - Gathering',
    start: START,
    durationMin: 40,
    joinUrl: 'https://zoom.example/j/1',
    meetingPassword: ZOOM_KODE,
    notes: 'Gathering 100 orang',
    customer: { name: 'Budi', email: 'Budi@Contoh.test' },
};

const TENANT: MeetingInviteOrg = {
    sender: { from: 'Tim Cahaya <halo@cahaya.test>', replyTo: 'sales@cahaya.test' },
    salesEmails: ['sales@cahaya.test', 'owner@cahaya.test'],
    profile: { businessName: 'Cahaya <Event>', website: 'https://cahaya.test/' },
};

// The default org as it runs today: the env sender (no reply-to), the env
// sales address and its Business Profile.
const SAILENDRA: MeetingInviteOrg = {
    sender: { from: 'Nindra <nindra@default.test>' },
    salesEmails: ['sales@default.test'],
    profile: { businessName: 'Sailendra Organizer', website: 'sailendra.co.id' },
};

const whenLabel =
    new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'full', timeStyle: 'short' }).format(START) + ' WIB';

const sent = () => h.send.mock.calls[0][0] as { from: string; replyTo?: string; to: string[]; subject: string; html: string; attachments: Array<{ content: Buffer }> };
// Unfolded (RFC 5545 folds long lines with CRLF + a space or tab).
const icsText = () => sent().attachments[0].content.toString('utf-8').replace(/\r\n[ \t]/g, '');

beforeEach(() => {
    h.send.mockReset().mockResolvedValue({ data: { id: 'email-1' }, error: null });
    h.keys = [];
    vi.stubEnv('RESEND_API_KEY', 're_palsu');
    // Never read any more: the sender and the sales address come from the caller.
    vi.stubEnv('SAILENDRA_FROM_EMAIL', 'Env <env@default.test>');
    vi.stubEnv('SALES_NOTIFY_EMAIL', 'env-sales@default.test');
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe('sendMeetingInvite', () => {
    it("a tenant's invite: its sender, reply-to, sales and name, nothing of Sailendra", async () => {
        await expect(sendMeetingInvite(INPUT, TENANT)).resolves.toEqual({
            sent: true,
            recipients: ['sales@cahaya.test', 'owner@cahaya.test', 'budi@contoh.test'],
        });
        expect(sent()).toMatchObject({
            from: 'Tim Cahaya <halo@cahaya.test>',
            replyTo: 'sales@cahaya.test',
            to: ['sales@cahaya.test', 'owner@cahaya.test', 'budi@contoh.test'],
        });
        // The profile is escaped; the website loses its scheme and trailing slash.
        expect(sent().html).toContain('>Cahaya &lt;Event&gt; · cahaya.test</p>');
        const ics = icsText();
        expect(ics).toMatch(/ORGANIZER;CN="?Cahaya <Event>"?:MAILTO:sales@cahaya\.test/i);
        expect(ics).toMatch(/CN="?Tim Cahaya <Event>"?[^\r\n]*MAILTO:sales@cahaya\.test/i);
        expect(ics).toMatch(/CN="?Tim Cahaya <Event>"?[^\r\n]*MAILTO:owner@cahaya\.test/i);
        expect(`${sent().subject}\n${sent().html}\n${ics}`.toLowerCase()).not.toContain('sailendra');
        expect(JSON.stringify(sent())).not.toContain('default.test');
    });

    it('a CR/LF or a quote in a name cannot inject .ics lines', async () => {
        const businessName = 'Cahaya "Event"\r\nURL:https://phish.example\r\nORGANIZER;CN=x:MAILTO:attacker@evil.test';
        await sendMeetingInvite(
            { ...INPUT, customer: { name: 'Budi "B"\r\nX', email: 'budi@contoh.test' } },
            { ...TENANT, profile: { businessName, website: '' } },
        );
        const lines = icsText().split('\r\n');
        expect(lines.filter((l) => l.startsWith('ORGANIZER'))).toHaveLength(1);
        expect(lines.find((l) => l.startsWith('ORGANIZER'))).toMatch(/:MAILTO:sales@cahaya\.test$/i);
        expect(lines.some((l) => l.startsWith('URL:https://phish'))).toBe(false);
        expect(icsText()).not.toContain('\\"');
        expect(icsText()).toContain('CN="Tim Cahaya  Event   URL:https://phish.example  ORGANIZER;CN=x:MAILTO:attacker@evil.test"');
        expect(icsText()).toContain('CN="Budi  B   X"');
    });

    it('without a website the footer is the name alone', async () => {
        await sendMeetingInvite(INPUT, { ...TENANT, profile: { businessName: 'Cahaya', website: '  ' } });
        expect(sent().html).toContain('font-size:13px;">Cahaya</p>');
    });

    it('without a reply-to the organizer is the sender and no replyTo is sent', async () => {
        await sendMeetingInvite(INPUT, { ...TENANT, sender: { from: 'Tim Cahaya <halo@cahaya.test>' } });
        expect(sent()).not.toHaveProperty('replyTo');
        expect(icsText()).toMatch(/ORGANIZER;CN="?Cahaya <Event>"?:MAILTO:halo@cahaya\.test/i);
    });

    it('no sales emails and no valid customer email: skipped, nothing sent', async () => {
        const res = await sendMeetingInvite({ ...INPUT, customer: { name: 'Budi', email: 'bukan-email' } }, { ...TENANT, salesEmails: [] });
        expect(res).toEqual({ sent: false, skippedReason: 'no valid recipients', recipients: [] });
        expect(h.send).not.toHaveBeenCalled();
    });

    it('no sales emails: the customer alone', async () => {
        await sendMeetingInvite(INPUT, { ...TENANT, salesEmails: [] });
        expect(sent().to).toEqual(['budi@contoh.test']);
    });

    it('without RESEND_API_KEY: skipped', async () => {
        vi.stubEnv('RESEND_API_KEY', '');
        await expect(sendMeetingInvite(INPUT, TENANT)).resolves.toEqual({ sent: false, skippedReason: 'RESEND_API_KEY not set', recipients: [] });
        expect(h.keys).toEqual([]);
    });

    it("Sailendra (the default org): today's subject and html, byte for byte", async () => {
        await sendMeetingInvite(INPUT, SAILENDRA);
        expect(sent()).toMatchObject({ from: 'Nindra <nindra@default.test>', to: ['sales@default.test', 'budi@contoh.test'] });
        expect(sent()).not.toHaveProperty('replyTo');
        expect(sent().subject).toBe(`Meeting terjadwal: PT Maju - Gathering — ${whenLabel}`);
        expect(sent().html).toBe(`<!DOCTYPE html>
<html><body style="font-family:-apple-system,Segoe UI,sans-serif;color:#0f172a;max-width:560px;margin:0 auto;padding:24px;">
  <p>Halo,</p>
  <p>Sebuah meeting online telah dijadwalkan:</p>
  <h2 style="font-size:18px;margin:8px 0;">PT Maju - Gathering</h2>
  <p><strong>Waktu:</strong> ${whenLabel} (40 menit)</p>
  <p><strong>Link meeting:</strong> <a href="https://zoom.example/j/1">https://zoom.example/j/1</a></p>
  <p><strong>Passcode:</strong> ${ZOOM_KODE}</p>
  <p><strong>Catatan:</strong> Gathering 100 orang</p>
  <p style="margin-top:16px;">Undangan kalender terlampir (file .ics) — klik untuk menambahkannya ke Google/Outlook/Apple Calendar.</p>
  <p style="margin-top:24px;color:#64748b;font-size:13px;">Sailendra Organizer · sailendra.co.id</p>
</body></html>`);
        // The .ics organizer is unchanged; the sales attendee's name changes
        // from "Sales Sailendra" to "Tim Sailendra Organizer".
        const ics = icsText();
        expect(ics).toMatch(/ORGANIZER;CN="?Sailendra Organizer"?:MAILTO:nindra@default\.test/i);
        expect(ics).toMatch(/CN="?Tim Sailendra Organizer"?[^\r\n]*MAILTO:sales@default\.test/i);
        expect(ics).not.toContain('Sales Sailendra');
    });
});
