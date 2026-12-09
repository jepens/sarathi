import type { OrgFeatureKey } from '@/lib/settings/org-features';
import { FEATURE_KEYS } from '@/lib/settings/org-features-config.mjs';

// The rows of the read-only "Fitur" tab (OrgFeaturesCard): what each optional
// feature of the org (org_features, D40) does, in plain words, and whether it
// is on. Status only: no config value (emails, numbers, prompts, hours, Zoom
// ids) ever reaches this list. Each sentence describes what the code does
// today; update it when the feature changes.

const FEATURE_TEXT: Record<OrgFeatureKey, { name: string; description: string }> = {
    email: {
        name: 'Email',
        description: 'Proposal dan undangan meeting dikirim lewat email dari alamat bisnis Anda.',
    },
    proposals: {
        name: 'Proposal',
        description:
            'Dari halaman Pipeline, tim Anda dapat mengunggah PDF proposal, membuat ringkasan kebutuhan (FNA) dengan AI, dan mengirim proposal ke email lead (bila fitur Email aktif).',
    },
    zoom: {
        name: 'Zoom',
        description: 'Meeting yang dijadwalkan AI otomatis mendapat link Zoom dari akun Zoom organisasi Anda.',
    },
    meetings: {
        name: 'Meeting online',
        description:
            'AI dapat menawarkan meeting online, mengecek jadwal yang kosong, dan menjadwalkan meeting langsung dari chat WhatsApp.',
    },
    digest: {
        name: 'Ringkasan pagi',
        description:
            'Sekali sehari, nomor WhatsApp tim Anda menerima ringkasan jumlah lead yang perlu follow-up dan booking dalam 7 hari ke depan; tidak dikirim bila keduanya kosong.',
    },
    ai_followups: {
        name: 'Follow-up AI',
        description:
            'Bila lead belum membalas jawaban AI, AI mengirim pesan susulan paling banyak 2 kali, hanya selama jendela 24 jam WhatsApp masih terbuka dan, bila diatur, di dalam jam kirim.',
    },
    voice_notes: {
        name: 'Transkrip pesan suara',
        description:
            'Pesan suara dari pelanggan (sampai 5 menit) diubah menjadi teks dan tampil di bawah rekamannya di halaman Chat. Transkrip dibuat otomatis dan bisa keliru; AI tidak membalas pesan suara, tim Anda yang membalas.',
    },
    photo_reading: {
        name: 'Bacaan foto',
        description:
            'Foto dari pelanggan diberi catatan singkat tentang isinya (misalnya rincian bukti transfer) dan tampil di bawah fotonya di halaman Chat. Catatan dibuat otomatis dan bisa keliru: bukti transfer tetap dicek di mutasi rekening. AI tidak membalas foto, tim Anda yang membalas.',
    },
};

export interface OrgFeatureRow {
    key: OrgFeatureKey;
    name: string;
    description: string;
    active: boolean;
    status: 'Aktif' | 'Tidak aktif';
}

/** One row per feature, in the order of FEATURE_KEYS, with its on/off status. */
export function orgFeatureRows(enabled: Record<OrgFeatureKey, boolean>): OrgFeatureRow[] {
    return FEATURE_KEYS.map((key) => {
        const active = enabled[key] === true;
        return { key, ...FEATURE_TEXT[key], active, status: active ? 'Aktif' : 'Tidak aktif' };
    });
}
