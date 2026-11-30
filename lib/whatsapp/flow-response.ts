import type { SupabaseClient } from '@supabase/supabase-js';
import { sendWhatsAppMessage } from '@/lib/whatsapp/client';
import type { WaCreds } from '@/lib/whatsapp/wa-creds';
import { resolveSendTarget } from '@/lib/whatsapp/recipient';
import { logSystemMessage } from '@/lib/whatsapp/history';
import { sanitizeForPg } from '@/lib/whatsapp/webhook/payload';
import { whatsappLogger } from '@/lib/utils/logger';
import { saveLeadInfo, updateLeadStage } from '@/lib/ai/tools';
import { getBusinessProfile } from '@/lib/settings/business-profile';
import { getOrgFeature } from '@/lib/settings/org-features';

// ---------------------------------------------------------------------------
// WhatsApp Flow submission handler (interactive → nfm_reply).
//
// Pairs the "Brief Acara" Flow (docs/flow-brief-acara.json — v1 Flow ID
// 1338308915130746, v2 "Brief Acara - Sailendra v2" Flow ID 1790632228793903
// with cakupan_paket) with the Nindra RAG assistant:
//
//   1. Store the submission in chat history (resets the 24h window, shows in
//      the inbox like any customer message). The wa_message_id unique index is
//      the idempotency gate — Meta delivers webhooks at-least-once, and a
//      duplicate delivery must not double-create the lead or double-send the
//      confirmation.
//   2. Upsert the structured answers into the CRM via the same guarded path
//      the AI uses (saveLeadInfo) + advance lead_stage new → qualifying.
//   3. logSystemMessage a summary so the brief lands in Nindra's conversation
//      context — the assistant must NOT re-ask what the form already answered.
//   4. Send a deterministic confirmation reply (no AI round-trip needed).
//
// Field ids/labels are kept in sync with docs/flow-brief-acara.json.
// ---------------------------------------------------------------------------

const JENIS_ACARA_LABELS: Record<string, string> = {
    team_building: 'Team Building',
    capacity_building: 'Capacity Building',
    company_gathering: 'Company Gathering',
    family_gathering: 'Family Gathering',
    outing: 'Outing / Outbound',
    corporate_event: 'Corporate Event',
    lainnya: 'Lainnya',
};

// mid = single-number approximation for whatsapp_chats.participant_count
// (integer column; the AI tool uses range midpoints the same way).
const JUMLAH_PESERTA_OPTIONS: Record<string, { label: string; mid: number }> = {
    lt_50: { label: '< 50 orang', mid: 30 },
    '50_100': { label: '50-100 orang', mid: 75 },
    '100_300': { label: '100-300 orang', mid: 200 },
    gt_300: { label: '> 300 orang', mid: 350 },
};

const BUDGET_LABELS: Record<string, string> = {
    lt_50jt: '< Rp50 juta',
    '50_100jt': 'Rp50-100 juta',
    '100_250jt': 'Rp100-250 juta',
    gt_250jt: '> Rp250 juta',
    tbd: 'Belum ditentukan',
};

const CAKUPAN_PAKET_LABELS: Record<string, string> = {
    all_in: 'All-in / paket lengkap (akomodasi, meals, transportasi, program)',
    program_saja: 'Program saja (outbound, team building, fun games)',
    belum_tahu: 'Belum tahu / perlu konsultasi',
};

export interface NfmReplyPayload {
    name?: unknown; // "flow"
    body?: unknown; // "Sent"
    response_json?: unknown; // JSON string with the flow's complete-payload
}

export interface HandleFlowReplyParams {
    supabase: SupabaseClient;
    orgId: string;
    /** The receiving number's credentials: the confirmation goes out from it. */
    creds: WaCreds;
    /** Canonical CRM key (phone_number PK in whatsapp_chats). */
    contactKey: string;
    bsuid: string | null;
    waId: string | null;
    inboundWamid: string | null;
    nfmReply: NfmReplyPayload;
}

/** Parse nfm_reply.response_json defensively. Returns null when unusable. */
export function parseFlowResponse(raw: unknown): Record<string, unknown> | null {
    if (typeof raw !== 'string' || raw.length === 0) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
        return null;
    } catch {
        return null;
    }
}

/** Non-empty trimmed string, else null. */
function str(data: Record<string, unknown>, key: string): string | null {
    const v = data[key];
    if (typeof v !== 'string') return null;
    const t = v.trim();
    return t.length > 0 ? t : null;
}

/** "2026-09-01 s/d 2026-09-03" | single date | null. */
function formatDateRange(mulai: string | null, selesai: string | null): string | null {
    if (mulai && selesai) return mulai === selesai ? mulai : `${mulai} s/d ${selesai}`;
    return mulai ?? selesai;
}

interface BriefAcara {
    jenisLabel: string | null;
    pesertaLabel: string | null;
    pesertaMid: number | null;
    tanggal: string | null;
    lokasi: string | null;
    cakupanId: string | null;
    cakupanLabel: string | null;
    budgetLabel: string | null;
    namaPerusahaan: string | null;
    namaPic: string | null;
    emailPic: string | null;
    catatan: string | null;
}

function extractBrief(data: Record<string, unknown>): BriefAcara {
    const jenisId = str(data, 'jenis_acara');
    const pesertaId = str(data, 'jumlah_peserta');
    const budgetId = str(data, 'budget');
    const cakupanId = str(data, 'cakupan_paket');
    const peserta = pesertaId ? JUMLAH_PESERTA_OPTIONS[pesertaId] ?? null : null;
    return {
        jenisLabel: jenisId ? JENIS_ACARA_LABELS[jenisId] ?? jenisId : null,
        pesertaLabel: peserta?.label ?? pesertaId,
        pesertaMid: peserta?.mid ?? null,
        tanggal: formatDateRange(str(data, 'tanggal_mulai'), str(data, 'tanggal_selesai')),
        lokasi: str(data, 'lokasi'),
        cakupanId,
        cakupanLabel: cakupanId ? CAKUPAN_PAKET_LABELS[cakupanId] ?? cakupanId : null,
        budgetLabel: budgetId ? BUDGET_LABELS[budgetId] ?? budgetId : null,
        namaPerusahaan: str(data, 'nama_perusahaan'),
        namaPic: str(data, 'nama_pic'),
        emailPic: str(data, 'email_pic'),
        catatan: str(data, 'catatan'),
    };
}

function briefSummaryLines(b: BriefAcara): string[] {
    const lines: string[] = [];
    if (b.jenisLabel) lines.push(`Jenis acara: ${b.jenisLabel}`);
    if (b.pesertaLabel) lines.push(`Jumlah peserta: ${b.pesertaLabel}`);
    if (b.tanggal) lines.push(`Tanggal: ${b.tanggal}`);
    if (b.lokasi) lines.push(`Lokasi: ${b.lokasi}`);
    if (b.cakupanLabel) lines.push(`Cakupan paket: ${b.cakupanLabel}`);
    if (b.budgetLabel) lines.push(`Budget: ${b.budgetLabel}`);
    if (b.namaPerusahaan) lines.push(`Perusahaan/instansi: ${b.namaPerusahaan}`);
    if (b.namaPic) lines.push(`PIC: ${b.namaPic}`);
    if (b.emailPic) lines.push(`Email: ${b.emailPic}`);
    if (b.catatan) lines.push(`Catatan: ${b.catatan}`);
    return lines;
}

// The confirmation speaks as the receiving org (its business profile), never
// as another business (F10).
function confirmationMessage(b: BriefAcara, businessName: string | undefined): string {
    const sapaan = b.namaPic ? `Terima kasih, ${b.namaPic}!` : 'Terima kasih!';
    const acara = b.jenisLabel ? ` untuk ${b.jenisLabel}` : '';
    const tim = businessName?.trim() ? `Tim ${businessName.trim()}` : 'Tim kami';
    return (
        `${sapaan} Brief acara${acara} sudah kami terima. ` +
        `${tim} akan menyiapkan penawarannya dan segera menghubungi Anda. ` +
        'Sambil menunggu, silakan tanyakan apa saja soal paket, venue, atau aktivitas — saya siap bantu.'
    );
}

/**
 * What handleFlowReply did, for the webhook's answer to Meta:
 * - 'gate_failed': its own insert of the submission (the redelivery gate)
 *   failed other than as a duplicate. Only the chat summary upsert ran before
 *   it (and runs again on the resend); no lead, stage, note or confirmation.
 *   The webhook answers 503 so Meta's resend does the whole submission once
 *   (PR-C2).
 * - 'unreadable': response_json is missing or not a JSON object. Nothing was
 *   written; the webhook stores a placeholder and alerts, so the submission
 *   is never dropped silently.
 */
export type FlowReplyOutcome =
    | { status: 'handled' }
    | { status: 'duplicate' }
    | { status: 'unreadable' }
    | { status: 'gate_failed'; error: unknown; httpStatus: number };

/**
 * Handle one nfm_reply submission end-to-end. Throws only an unexpected error
 * raised before its gate insert stored the submission: a bug of this code,
 * which the webhook answers with 503 so that Meta resends the submission
 * until it is fixed (owner decision D24). Every failure after the gate is
 * logged (the lead and the confirmation matter more than a clean history), a
 * failed gate is reported in the result.
 */
export async function handleFlowReply(params: HandleFlowReplyParams): Promise<FlowReplyOutcome> {
    const {
        supabase, orgId, creds,
        contactKey, bsuid, waId, inboundWamid, nfmReply,
    } = params;
    // Set once the gate insert stored the submission. From then on an error
    // must not make the webhook answer 503: Meta's resend would be a
    // duplicate, and the rest of the follow-ups would never run.
    let gated = false;

    try {
        // Sanitised after parsing: the answers travel inside response_json as
        // JSON escapes (\u0000, a lone \udXXX surrogate), which only JSON.parse
        // turns into the code units Postgres refuses (22P05).
        const parsed = parseFlowResponse(nfmReply.response_json);
        const data = parsed ? sanitizeForPg(parsed) : null;
        if (!data) {
            whatsappLogger.warn('nfm_reply had no parsable response_json — reported as unreadable');
            return { status: 'unreadable' };
        }

        const brief = extractBrief(data);
        const lines = briefSummaryLines(brief);
        const historyContent = lines.length > 0
            ? `📋 Brief Acara (via form WhatsApp)\n${lines.join('\n')}`
            : '📋 Brief Acara (via form WhatsApp) — form dikirim tanpa isian terbaca';
        const nowIso = new Date().toISOString();

        // -- 1a. Chat summary upsert (mirrors the inbound-text path; resets the
        //        24h window via last_inbound_at).
        const chatPatch: Record<string, unknown> = {
            org_id: orgId,
            phone_number: contactKey,
            last_message: '📋 Mengisi form Brief Acara',
            last_message_at: nowIso,
            last_inbound_at: nowIso,
            updated_at: nowIso,
        };
        if (bsuid) chatPatch.bsuid = bsuid;
        if (waId) chatPatch.verified_phone = waId;
        const { error: chatError } = await supabase
            .from('whatsapp_chats')
            .upsert(chatPatch, { onConflict: 'org_id,phone_number' });
        if (chatError) whatsappLogger.error('flow-response: chat summary upsert failed', chatError);

        // -- 1b. History insert = idempotency gate. Meta redelivers webhooks;
        //        the unique index on wa_message_id turns a duplicate into 23505,
        //        and we stop BEFORE lead writes / confirmation send.
        const { error: msgError, status: msgStatus } = await supabase
            .from('whatsapp_messages')
            .insert({
                org_id: orgId,
                phone_number: contactKey,
                role: 'user',
                content: historyContent,
                wa_message_id: inboundWamid,
            });
        if (msgError) {
            if (msgError.code === '23505') {
                whatsappLogger.info(`Duplicate flow reply ${inboundWamid} — already processed, skipping`);
                return { status: 'duplicate' };
            }
            // Any other failure: stop before the lead, the stage, the note and
            // the confirmation. The webhook answers 503 and Meta's resend does
            // the whole submission once (part 1 answered 200 whatever happened,
            // so it went on without the row and a resend could not repeat it).
            whatsappLogger.error('flow-response: history insert failed — retryable', msgError);
            return { status: 'gate_failed', error: msgError, httpStatus: msgStatus };
        }
        gated = true;

        // -- 2a. CRM upsert through the same guarded path the AI uses (name
        //        lock, junk filter, company-email guard all apply).
        const profile = await getBusinessProfile(supabase, orgId);
        const saveResult = await saveLeadInfo(
            orgId,
            contactKey,
            {
                name: brief.namaPic,
                company: brief.namaPerusahaan,
                email: brief.emailPic,
                event_interest: brief.jenisLabel,
                participant_count: brief.pesertaMid,
                location_pref: brief.lokasi,
                event_date_pref: brief.tanggal,
                budget_range: brief.budgetLabel,
                source: 'whatsapp_flow',
                notes: (() => {
                    // Cakupan paket rides in notes (v1 minimal path — no schema
                    // migration). Promote to a dedicated column later if the
                    // pipeline needs to filter on it.
                    const parts: string[] = [];
                    if (brief.cakupanLabel) parts.push(`Cakupan paket: ${brief.cakupanLabel}`);
                    if (brief.catatan) parts.push(brief.catatan);
                    return parts.length > 0 ? `[Brief Acara] ${parts.join(' — ')}` : null;
                })(),
                contact_type: 'lead',
            },
            profile,
            // notes are appended (never overwritten) with this author label —
            // the brief comes from the customer's form, not from the AI.
            'WhatsApp Flow'
        );
        whatsappLogger.info(`flow-response: saveLeadInfo → ${saveResult}`);

        // -- 2b. Advance the pipeline, but never DOWNGRADE: only new/unset
        //        moves to qualifying (a quoted/scheduled/booked lead who re-fills
        //        the form keeps their stage). A stage that could not be read is
        //        not taken for unset: the lead keeps it. protectHumanStages
        //        makes the write itself refuse a stage the team set meanwhile
        //        (booked/won/lost, KEA-12).
        const { data: stageRow, error: stageError } = await supabase
            .from('whatsapp_chats')
            .select('lead_stage')
            .eq('org_id', orgId)
            .eq('phone_number', contactKey)
            .maybeSingle();
        if (stageError) {
            whatsappLogger.error('flow-response: lead stage could not be read — stage left unchanged', stageError);
        } else {
            const currentStage = stageRow?.lead_stage ?? null;
            if (currentStage === null || currentStage === 'new') {
                await updateLeadStage(orgId, contactKey, 'qualifying', 'Mengisi form Brief Acara (WhatsApp Flow)', {
                    protectHumanStages: true,
                });
            }
        }

        // -- 3. Context for Nindra: the brief becomes a system message in the
        //       conversation history, so the RAG assistant knows what was
        //       answered and moves the conversation FORWARD instead of re-asking.
        //       It offers a meeting/survey only while the org's meetings
        //       feature is on (D40); a read that fails counts as off and never
        //       blocks the note or the confirmation. The belum_tahu hint makes
        //       no product claim beyond the form's own labels: the services
        //       come from the org's knowledge base.
        const belumTahuCakupan = brief.cakupanId === 'belum_tahu';
        let meetingsOn = false;
        try {
            meetingsOn = (await getOrgFeature(orgId, 'meetings')).enabled;
        } catch (featureErr) {
            whatsappLogger.warn('flow-response: meetings feature could not be read — note written without a meeting offer', featureErr);
        }
        const tawaran = meetingsOn ? 'tawarkan jadwal meeting/survei' : 'tawarkan tindak lanjut oleh tim kami';
        await logSystemMessage(
            orgId,
            contactKey,
            `Customer mengisi form Brief Acara (WhatsApp Flow). ${lines.join(' · ')}. ` +
            'Data sudah tersimpan ke CRM dan lead stage sudah disesuaikan. ' +
            'JANGAN tanyakan ulang data di atas — lanjutkan dengan langkah berikutnya ' +
            `(rekomendasikan paket yang cocok, ${tawaran}, atau jawab pertanyaan lain).` +
            (belumTahuCakupan
                ? ' PENTING: customer BELUM menentukan cakupan paket — jelaskan perbedaan ' +
                  `"${CAKUPAN_PAKET_LABELS.all_in}" dan "${CAKUPAN_PAKET_LABELS.program_saja}" ` +
                  'sesuai layanan di basis pengetahuan (jangan janjikan komponen yang tidak tercantum di sana), ' +
                  'lalu bantu memilih.'
                : '')
        );

        // -- 4. Deterministic confirmation (no AI round-trip; the assistant
        //       takes over naturally on the customer's next free-text message).
        try {
            const confirmText = confirmationMessage(brief, profile?.businessName);
            // Send to the resolved target (recovered phone if known, else the
            // key/BSUID), not the raw inbound `from`.
            const target = await resolveSendTarget(supabase, orgId, contactKey);
            const sendResult = await sendWhatsAppMessage(creds, target, confirmText);
            const { error: outError } = await supabase
                .from('whatsapp_messages')
                .insert({
                    org_id: orgId,
                    phone_number: contactKey,
                    role: 'assistant',
                    content: confirmText,
                    wa_message_id: sendResult.waMessageId,
                    status: 'sent',
                    status_updated_at: new Date().toISOString(),
                });
            if (outError) whatsappLogger.error('flow-response: confirmation history write failed (NOT resending)', outError);
        } catch (sendErr) {
            whatsappLogger.error(`flow-response: confirmation send to ${contactKey} failed`, sendErr);
        }

        whatsappLogger.info(`Flow "Brief Acara" processed for ${contactKey} (${lines.length} field(s))`);
    } catch (error) {
        // Before the gate the submission itself is not stored (at most the
        // chat summary is): a bug there goes to the webhook, which answers 503
        // (D24).
        if (!gated) throw error;
        whatsappLogger.error('flow-response: unexpected error handling nfm_reply', error);
    }
    return { status: 'handled' };
}
