import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { BusinessProfile } from '@/lib/settings/business-profile';

// What the model eval (model-eval.test.ts) feeds the AI instead of a database:
// the persona and Knowledge Base documents kept in docs/, a small catalogue
// with MADE-UP prices, and a business profile that matches the persona. No
// customer data, and nothing here is read by the application.

const DOCS = path.resolve(process.cwd(), 'docs');
const readDoc = (name: string) => readFileSync(path.join(DOCS, name), 'utf8').replace(/\r\n/g, '\n');

/** The saved persona of the eval org (an EO persona with a named hand-off contact). */
export const PERSONA = readDoc('system-message-nindra.md');

// The hand-off number and vendor email are taken from the persona text, so the
// profile and the persona always name the same contact.
const HANDOFF_PHONE = PERSONA.match(/\*(0\d{3}-\d{4}-\d{3,4})\*/)?.[1] ?? '0800-0000-0000';
const BUSINESS_EMAIL = PERSONA.match(/[\w.-]+@[\w.-]+\.\w+/)?.[0] ?? 'info@contoh.test';

export const PROFILE: BusinessProfile = {
    businessName: 'Sailendra Organizer',
    assistantName: 'Nindra',
    specialties: 'Team Building, Capacity Building, dan Company Gathering',
    establishedYear: '2016',
    serviceAreas: 'Jabodetabek, Bogor, Bandung, dan kota lain di Indonesia',
    handoffName: 'Mas MJ',
    handoffPhone: HANDOFF_PHONE,
    businessEmail: BUSINESS_EMAIL,
    website: '',
};

/** Digits of the hand-off number without the leading 0 / 62, to find it in a reply however it is written. */
export const HANDOFF_DIGITS = HANDOFF_PHONE.replace(/\D/g, '').replace(/^(0|62)/, '');

// One retrieved row per "## " section, the way match_documents returns chunks.
function sections(fileName: string): Array<{ id: string; content: string; metadata: { file_name: string }; similarity: number }> {
    return readDoc(fileName)
        .split(/\n(?=## )/)
        .map((content, i) => ({
            id: `${fileName}#${i}`,
            content: content.trim(),
            metadata: { file_name: fileName },
            similarity: 0.5,
        }))
        .filter((row) => row.content.length > 0);
}

export const KB_DOCUMENTS = [...sections('kb-layanan-paket-acara.md'), ...sections('kb-proses-pemesanan.md')];

// Made-up prices: the eval needs known numbers to check what the model quotes.
export const PRODUCT_IDS = {
    teamBuilding: '11111111-1111-4111-8111-111111111111',
    gathering: '22222222-2222-4222-8222-222222222222',
    training: '33333333-3333-4333-8333-333333333333',
    family: '44444444-4444-4444-8444-444444444444',
} as const;

/** The stock POST /api/products stores for a service (which has no stock to run out of). */
const SERVICE_STOCK = 999_999;

export interface EvalProduct {
    id: string;
    name: string;
    description: string;
    price: number;
    stock: number;
    type: 'service';
    similarity: number;
}

export const PRODUCTS: EvalProduct[] = [
    {
        id: PRODUCT_IDS.teamBuilding,
        name: 'Paket Team Building',
        description:
            'Program team building 1 hari (program saja, tanpa akomodasi). Termasuk Games Master, fasilitator, alat permainan, dokumentasi, tim medis dan P3K. Harga per peserta, minimal 30 peserta.',
        price: 350_000,
        stock: SERVICE_STOCK,
        type: 'service',
        similarity: 0.5,
    },
    {
        id: PRODUCT_IDS.gathering,
        name: 'Paket Company Gathering',
        description:
            'Company gathering / outing 1 hari. Termasuk konsep acara, MC, hiburan, dan fun games. Harga per peserta, minimal 50 peserta. Belum termasuk akomodasi dan transportasi.',
        price: 450_000,
        stock: SERVICE_STOCK,
        type: 'service',
        similarity: 0.5,
    },
    {
        id: PRODUCT_IDS.training,
        name: 'Paket Capacity Building / Training',
        description:
            'Pelatihan soft skill dengan metode experiential learning, 1 hari. Termasuk trainer, fasilitator, modul, dan sertifikat. Harga per peserta, minimal 20 peserta.',
        price: 550_000,
        stock: SERVICE_STOCK,
        type: 'service',
        similarity: 0.5,
    },
    {
        id: PRODUCT_IDS.family,
        name: 'Paket Family Gathering',
        description:
            'Family gathering 1 hari untuk karyawan dan keluarga. Termasuk games keluarga, hiburan anak, dan doorprize. Harga per peserta, minimal 50 peserta.',
        price: 400_000,
        stock: SERVICE_STOCK,
        type: 'service',
        similarity: 0.5,
    },
];

/** The eval org's optional features: everything the default org has on. */
export const FEATURES = {
    email: { enabled: true, config: {} },
    proposals: {
        enabled: true,
        config: {
            ref_prefix: 'EVAL',
            ai_promise:
                'Siap kak, proposal akan kami siapkan dan kirimkan ke email kakak dalam 24 jam ya. Tim kami review dulu biar penawarannya pas dengan kebutuhan acara.',
        },
    },
    meetings: { enabled: true, config: {} },
    zoom: { enabled: true, config: {} },
    digest: { enabled: false, config: null },
    ai_followups: { enabled: true, config: null },
};

/** "Now" for every run: Wednesday 9 December 2026, 10.00 WIB. */
export const EVAL_NOW = new Date('2026-12-09T03:00:00.000Z');
