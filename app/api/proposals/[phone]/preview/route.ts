import { accessDeniedResponse, requireFeature } from '@/lib/settings/org-context';
import { NextResponse } from 'next/server';
import { buildProposalPreview } from '@/lib/proposals/send';

// Fetches the PDF of an existing proposal (`?proposal_id=...`, required) for
// the admin "Review & Send Proposal" and "Riwayat Proposal" dialogs:
//   - an uploaded proposal → its PDF from Storage;
//   - an old source='generated' row (sent from the built-in template before
//     uploads became the only way) → the template re-rendered, with
//     `?intro_note=...` if given.
// Without `proposal_id` → 400: a fresh template proposal is no longer
// rendered, since the template carries the default org's identity.
//
// Opens inline in the browser; never writes any DB state.

export const runtime = 'nodejs';

export async function GET(
    request: Request,
    { params }: { params: Promise<{ phone: string }> }
) {
    // Membership gate; buildProposalPreview reads through its own cookie-bound
    // (RLS) client, filtered by the caller's org, so it only ever sees this
    // org's leads/proposals. Proposals are switched on per org (D40).
    const access = await requireFeature('proposals');
    if (!access.ok) return accessDeniedResponse(access);

    const { phone } = await params;
    if (!phone) {
        return NextResponse.json({ error: 'Phone required' }, { status: 400 });
    }

    const url = new URL(request.url);
    const introNote = url.searchParams.get('intro_note');
    const proposalId = url.searchParams.get('proposal_id');
    if (!proposalId) {
        return NextResponse.json({ error: 'proposal_id wajib: unggah PDF penawaran dulu.' }, { status: 400 });
    }

    const result = await buildProposalPreview({
        orgId: access.orgId,
        phoneNumber: phone,
        proposalId,
        introNote,
    });
    if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
    }

    // Wrap Buffer in Uint8Array so the Web Response BodyInit type accepts it
    // (Node Buffer is accepted at runtime but not in the TS BodyInit union).
    return new Response(new Uint8Array(result.buffer), {
        status: 200,
        headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `inline; filename="${result.filename}"`,
            'Cache-Control': 'no-store, must-revalidate',
        },
    });
}
