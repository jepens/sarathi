import { createClient } from '@/lib/supabase/server';
import { getBusinessProfile, type BusinessProfile } from '@/lib/settings/business-profile';
import { envFallbackAllowed, resolveSender } from '@/lib/settings/org-features';
import { shouldBumpToQuoted } from './ref';
import { stripAuditLines, extractAuditLines } from './notes';
import type { FnaSnapshot } from './fna';

// Proposal preview + send pipeline. Only an admin-uploaded PDF ('uploaded',
// stored in Supabase Storage) is sent. Rows with source 'generated' are the
// history of the old built-in template (ProposalDocument, which carries the
// default org's identity): they can still be previewed, re-rendered on
// demand, but no new one is made.
//
// Every send updates the `proposals` row created at upload time (sent_at=null
// until then) for audit. The email speaks as the org: its sender (and
// reply-to) from org_features, its subject and signature from its Business
// Profile.

type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

export interface SendProposalResult {
    ok: boolean;
    error?: string;
    sent?: boolean;
    email_id?: string;
    proposal_id?: string;
    proposal_ref?: string;
    skipped_reason?: string;
}

interface ChatRow {
    contact_name: string | null;
    email: string | null;
    event_interest: string | null;
    participant_count: number | null;
    location_pref: string | null;
    event_date_pref: string | null;
    event_goals: string | null;
    budget_range: string | null;
    notes: string | null;
}

interface ProductRow {
    name: string;
    description: string | null;
    price: number;
}

interface ProposalRow {
    id: string;
    lead_phone: string;
    source: 'generated' | 'uploaded';
    file_path: string | null;
    intro_note: string | null;
    proposal_ref: string;
    sent_at: string | null;
}

interface ProposalContext {
    lead: ChatRow;
    recommended: ProductRow[];
    issuedAt: Date;
}

// ── helpers ──────────────────────────────────────────────────────────────

// Lead, chat and product reads and the chat update below also filter by the
// caller's org: RLS scopes the cookie-bound client already, but a member of
// two orgs could match a row of each. The proposal row is read by org, then
// updated by its id; its PDF is read by its org-prefixed Storage path.
async function loadLead(
    phoneNumber: string,
    orgId: string,
    supabase: SupabaseServer
): Promise<
    | { ok: true; lead: ChatRow }
    | { ok: false; status: number; error: string }
> {
    const { data, error } = await supabase
        .from('whatsapp_chats')
        .select(
            'contact_name, email, event_interest, participant_count, location_pref, event_date_pref, event_goals, budget_range, notes'
        )
        .eq('org_id', orgId)
        .eq('phone_number', phoneNumber)
        .maybeSingle<ChatRow>();

    if (error) return { ok: false, status: 500, error: error.message };
    if (!data) return { ok: false, status: 404, error: 'Lead not found' };
    return { ok: true, lead: data };
}

async function loadRecommendedPackages(
    interestRaw: string | null,
    orgId: string,
    supabase: SupabaseServer
): Promise<ProductRow[]> {
    // Sanitise the interest string before injecting into a PostgREST .or()
    // filter: commas split the OR into separate expressions, parens are
    // syntax, LIKE wildcards widen unexpectedly.
    const interest = (interestRaw ?? '')
        .replace(/[,()%_]/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');

    let rows: ProductRow[] = [];
    if (interest) {
        const { data } = await supabase
            .from('products')
            .select('name, description, price')
            .or(`name.ilike.%${interest}%,description.ilike.%${interest}%`)
            .eq('org_id', orgId)
            .eq('type', 'service')
            .limit(3);
        rows = (data ?? []) as ProductRow[];
    }
    if (rows.length === 0) {
        const { data } = await supabase
            .from('products')
            .select('name, description, price')
            .eq('org_id', orgId)
            .eq('type', 'service')
            .order('created_at', { ascending: false })
            .limit(3);
        rows = (data ?? []) as ProductRow[];
    }
    return rows;
}

// The template's inputs, for the preview of an old 'generated' row.
async function buildGeneratedContext(
    phoneNumber: string,
    orgId: string,
    supabase: SupabaseServer
): Promise<
    | { ok: true; context: ProposalContext }
    | { ok: false; status: number; error: string }
> {
    const loaded = await loadLead(phoneNumber, orgId, supabase);
    if (!loaded.ok) return loaded;
    const lead = loaded.lead;

    const recommended = await loadRecommendedPackages(lead.event_interest, orgId, supabase);

    return {
        ok: true,
        context: { lead, recommended, issuedAt: new Date() },
    };
}

// Render a template proposal to PDF Buffer. Lazy imports so heavy deps
// stay out of bundles that don't render PDFs.
async function renderGeneratedPdf(
    context: ProposalContext,
    phoneNumber: string,
    introNote: string | null
): Promise<Buffer> {
    const [{ renderToBuffer }, { ProposalDocument }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('./ProposalDocument'),
    ]);

    return renderToBuffer(
        ProposalDocument({
            lead: {
                name: context.lead.contact_name ?? 'Calon Klien',
                email: context.lead.email ?? '',
                phone: phoneNumber,
                event_interest: context.lead.event_interest,
                participant_count: context.lead.participant_count,
                location_pref: context.lead.location_pref,
                event_date_pref: context.lead.event_date_pref,
                event_goals: context.lead.event_goals,
                budget_range: context.lead.budget_range,
            },
            packages: context.recommended,
            introNote,
            issuedAt: context.issuedAt,
        })
    );
}

// Fetch an uploaded PDF from Storage. The bucket is private, so we go
// through the authenticated server client — RLS enforces access.
async function downloadUploadedPdf(
    filePath: string,
    supabase: SupabaseServer
): Promise<
    | { ok: true; buffer: Buffer }
    | { ok: false; status: number; error: string }
> {
    const { data, error } = await supabase.storage
        .from('proposals')
        .download(filePath);
    if (error || !data) {
        return {
            ok: false,
            status: 500,
            error: `Storage download failed: ${error?.message ?? 'unknown'}`,
        };
    }
    const buffer = Buffer.from(await data.arrayBuffer());
    return { ok: true, buffer };
}

// ── public: build a Buffer for preview ───────────────────────────────────

export interface PreviewParams {
    orgId: string;               // caller's org (requireFeature)
    phoneNumber: string;
    proposalId: string;          // an existing proposal of the lead
    introNote?: string | null;   // applies to an old 'generated' row
}

export async function buildProposalPreview(
    params: PreviewParams
): Promise<
    | { ok: true; buffer: Buffer; filename: string }
    | { ok: false; status: number; error: string }
> {
    const supabase = await createClient();

    const { data, error } = await supabase
        .from('proposals')
        .select('id, lead_phone, source, file_path, intro_note, proposal_ref, sent_at')
        .eq('org_id', params.orgId)
        .eq('id', params.proposalId)
        .maybeSingle<ProposalRow>();
    if (error) return { ok: false, status: 500, error: error.message };
    if (!data) return { ok: false, status: 404, error: 'Proposal not found' };
    if (data.lead_phone !== params.phoneNumber) {
        return { ok: false, status: 403, error: 'Proposal does not belong to this lead' };
    }

    if (data.source === 'uploaded' && data.file_path) {
        const dl = await downloadUploadedPdf(data.file_path, supabase);
        if (!dl.ok) return dl;
        return {
            ok: true,
            buffer: dl.buffer,
            filename: `${data.proposal_ref}.pdf`,
        };
    }

    // An old 'generated' row (the history dialog): re-render the template.
    const built = await buildGeneratedContext(params.phoneNumber, params.orgId, supabase);
    if (!built.ok) return built;
    const buffer = await renderGeneratedPdf(
        built.context,
        params.phoneNumber,
        params.introNote ?? null
    );
    return {
        ok: true,
        buffer,
        filename: `${data.proposal_ref}.pdf`,
    };
}

// ── public: send an uploaded proposal ────────────────────────────────────

export interface SendParams {
    // Caller's org (requireFeature): scopes the proposal, lead and chat
    // queries (see the helpers' note), and picks the email's sender and
    // Business Profile.
    orgId: string;
    phoneNumber: string;
    proposalId: string;  // the uploaded PDF to send (from /upload)
    introNote?: string | null;
    fnaSnapshot?: FnaSnapshot | null;  // client-needs snapshot frozen onto the row
}

export async function sendProposalEmail(
    params: SendParams
): Promise<SendProposalResult> {
    const supabase = await createClient();

    const { data: proposalRow, error: rowError } = await supabase
        .from('proposals')
        .select('id, lead_phone, source, file_path, intro_note, proposal_ref, sent_at')
        .eq('org_id', params.orgId)
        .eq('id', params.proposalId)
        .maybeSingle<ProposalRow>();
    if (rowError) return { ok: false, error: rowError.message };
    if (!proposalRow) return { ok: false, error: 'Proposal not found' };
    if (proposalRow.lead_phone !== params.phoneNumber) {
        return { ok: false, error: 'Proposal does not belong to this lead' };
    }
    if (proposalRow.source !== 'uploaded' || !proposalRow.file_path) {
        return { ok: false, error: 'Proposal row is not an uploaded file' };
    }

    const leadRes = await loadLead(params.phoneNumber, params.orgId, supabase);
    if (!leadRes.ok) return { ok: false, error: leadRes.error };
    const lead = leadRes.lead;

    const dl = await downloadUploadedPdf(proposalRow.file_path, supabase);
    if (!dl.ok) return { ok: false, error: dl.error };
    const pdfBuffer = dl.buffer;
    const proposalRef = proposalRow.proposal_ref;

    if (!lead.email) {
        return {
            ok: false,
            error: 'Lead has no email on file. Add the email before sending.',
        };
    }

    const sentToEmail = lead.email;
    const introNote = params.introNote ?? null;

    const resendKey = process.env.RESEND_API_KEY;
    // The org's own sender, or (transitionally) the default org's env sender;
    // null for an org with neither, whose proposal is skipped below (KEA-7).
    const sender = await resolveSender(params.orgId);

    // Without Resend credentials we still want a successful response — admin
    // can re-send later when credentials are configured. Stage is bumped
    // either way to reflect the human decision to commit.
    if (!resendKey || !sender) {
        const skippedReason = !resendKey
            ? 'RESEND_API_KEY not set'
            : (await envFallbackAllowed(params.orgId, 'email'))
              ? 'SAILENDRA_FROM_EMAIL not set'
              : 'email sender not configured for this org';
        const auditId = await updateSentRecord({
            supabase,
            proposalRow,
            introNote,
            sentToEmail,
            emailProviderId: null,
            skippedReason,
            fnaSnapshot: params.fnaSnapshot ?? null,
        });
        await markQuoted(supabase, params.orgId, params.phoneNumber, proposalRef, false, params.fnaSnapshot ?? null);
        return {
            ok: true,
            sent: false,
            skipped_reason: skippedReason,
            proposal_id: auditId,
            proposal_ref: proposalRef,
        };
    }

    try {
        const { Resend } = await import('resend');
        const resend = new Resend(resendKey);

        const profile = await getBusinessProfile(supabase, params.orgId);
        const html = buildEmailBody({
            name: lead.contact_name ?? 'Kak',
            introNote,
            profile,
        });
        // Tenant-controlled text in a header: no line breaks.
        const businessName = profile.businessName.replace(/[\r\n]+/g, ' ');

        const { data, error } = await resend.emails.send({
            from: sender.from,
            ...(sender.replyTo ? { replyTo: sender.replyTo } : {}),
            to: [sentToEmail],
            subject: `Penawaran Awal Acara dari ${businessName} (${proposalRef})`,
            html,
            attachments: [
                {
                    filename: `${proposalRef}.pdf`,
                    content: pdfBuffer,
                },
            ],
        });

        if (error) {
            return { ok: false, error: error.message, proposal_ref: proposalRef };
        }

        const auditId = await updateSentRecord({
            supabase,
            proposalRow,
            introNote,
            sentToEmail,
            emailProviderId: data?.id ?? null,
            skippedReason: null,
            fnaSnapshot: params.fnaSnapshot ?? null,
        });
        await markQuoted(supabase, params.orgId, params.phoneNumber, proposalRef, true, params.fnaSnapshot ?? null);

        return {
            ok: true,
            sent: true,
            email_id: data?.id,
            proposal_id: auditId,
            proposal_ref: proposalRef,
        };
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'Resend send failed';
        return { ok: false, error: msg, proposal_ref: proposalRef };
    }
}

// Stamp the send on the proposal's row (created at upload time). Returns the
// proposal id.
async function updateSentRecord(args: {
    supabase: SupabaseServer;
    proposalRow: ProposalRow;
    introNote: string | null;
    sentToEmail: string;
    emailProviderId: string | null;
    skippedReason: string | null;
    fnaSnapshot: FnaSnapshot | null;
}): Promise<string | undefined> {
    const { data, error } = await args.supabase
        .from('proposals')
        .update({
            intro_note: args.introNote,
            sent_at: new Date().toISOString(),
            sent_to_email: args.sentToEmail,
            email_provider_id: args.emailProviderId,
            skipped_reason: args.skippedReason,
            fna_snapshot: args.fnaSnapshot,
        })
        .eq('id', args.proposalRow.id)
        .select('id')
        .single();
    if (error) {
        console.error('Failed to update proposals row', error);
        return args.proposalRow.id;
    }
    return data?.id;
}

async function markQuoted(
    supabase: SupabaseServer,
    orgId: string,
    phoneNumber: string,
    proposalRef: string,
    emailSent: boolean,
    fnaSnapshot: FnaSnapshot | null
) {
    // Read current notes + stage so we can (1) append an audit line and
    // (2) decide whether to bump the stage. Sending a follow-up proposal to a
    // booked / won / lost lead must NOT regress them back to 'quoted'.
    const { data: row } = await supabase
        .from('whatsapp_chats')
        .select('notes, lead_stage')
        .eq('org_id', orgId)
        .eq('phone_number', phoneNumber)
        .maybeSingle<{ notes: string | null; lead_stage: string | null }>();
    const stamp = new Date().toISOString();
    const line = `[${stamp}] proposal ${proposalRef} ${emailSent ? 'sent' : 'generated (email skipped)'}`;

    // notes = human note + proposal audit trail. The FNA editor only ever sends
    // the human portion (audit lines are hidden from it), so use the admin's
    // edited note as the human part — falling back to the existing human note if
    // they left it blank — then re-attach the preserved audit trail plus this
    // send's line. This keeps history intact without ever surfacing audit lines
    // back into the editor.
    const humanNote =
        fnaSnapshot?.notes != null
            ? stripAuditLines(fnaSnapshot.notes)
            : stripAuditLines(row?.notes);
    const auditLines = [...extractAuditLines(row?.notes), line];
    const newNotes = [humanNote, ...auditLines].filter(Boolean).join('\n');

    const patch: Record<string, unknown> = {
        notes: newNotes,
        updated_at: stamp,
    };
    if (shouldBumpToQuoted(row?.lead_stage ?? null)) {
        patch.lead_stage = 'quoted';
    }

    // Sync edited FNA fields back to the CRM record. Fill-don't-clear: only
    // non-null values are written, mirroring the saveLeadInfo convention — so
    // an empty field in the dialog never wipes existing CRM data.
    if (fnaSnapshot) {
        if (fnaSnapshot.event_interest !== null) patch.event_interest = fnaSnapshot.event_interest;
        if (fnaSnapshot.participant_count !== null) patch.participant_count = fnaSnapshot.participant_count;
        if (fnaSnapshot.location_pref !== null) patch.location_pref = fnaSnapshot.location_pref;
        if (fnaSnapshot.event_date_pref !== null) patch.event_date_pref = fnaSnapshot.event_date_pref;
        if (fnaSnapshot.event_goals !== null) patch.event_goals = fnaSnapshot.event_goals;
        if (fnaSnapshot.budget_range !== null) patch.budget_range = fnaSnapshot.budget_range;
    }

    await supabase
        .from('whatsapp_chats')
        .update(patch)
        .eq('org_id', orgId)
        .eq('phone_number', phoneNumber);
}

// The email speaks as the org: names, hand-off contact and website from its
// Business Profile (tenant-controlled, so every value is escaped). Without a
// hand-off phone the contact line only asks for a reply.
function buildEmailBody({
    name,
    introNote,
    profile,
}: {
    name: string;
    introNote: string | null;
    profile: BusinessProfile;
}): string {
    const intro =
        introNote?.trim() ??
        `Terima kasih sudah menghubungi ${profile.businessName}. Berikut penawaran awal acara untuk kakak — silakan dilihat di lampiran PDF.`;
    const handoffPhone = profile.handoffPhone.trim();
    const contact = handoffPhone
        ? `Balas email ini atau hubungi langsung ${escapeHtml(profile.handoffName)} di ${escapeHtml(handoffPhone)}.`
        : 'Silakan balas email ini.';
    const website = profile.website.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const footer = escapeHtml(profile.businessName) + (website ? ` · ${escapeHtml(website)}` : '');

    return `<!DOCTYPE html>
<html><body style="font-family:-apple-system,Segoe UI,sans-serif;color:#0f172a;max-width:560px;margin:0 auto;padding:24px;">
  <p>Halo Kak ${escapeHtml(name)},</p>
  <p>${escapeHtml(intro)}</p>
  <p>Untuk diskusi detail program, konsep, dan jadwal pembayaran, tim kami siap kapan saja. ${contact}</p>
  <p style="margin-top:24px;color:#64748b;font-size:13px;">Salam hangat,<br/>${escapeHtml(profile.assistantName)}<br/>${footer}</p>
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
