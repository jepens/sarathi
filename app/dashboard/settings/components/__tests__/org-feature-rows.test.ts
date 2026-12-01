import { describe, it, expect } from 'vitest';
import { FEATURE_KEYS } from '@/lib/settings/org-features-config.mjs';
import type { OrgFeatureKey } from '@/lib/settings/org-features';
import { orgFeatureRows } from '../org-feature-rows';

// The read-only "Fitur" tab of Settings (PR-10, D40): one row per optional
// feature, status only, in plain words for any org.

const allOff = Object.fromEntries(FEATURE_KEYS.map((key) => [key, false])) as Record<OrgFeatureKey, boolean>;

describe('orgFeatureRows', () => {
    it('has one row per feature key, in the FEATURE_KEYS order, each with a name and a sentence', () => {
        const rows = orgFeatureRows(allOff);
        expect(rows.map((r) => r.key)).toEqual(FEATURE_KEYS);
        for (const row of rows) {
            expect(row.name.trim()).not.toBe('');
            expect(row.description.trim()).not.toBe('');
        }
    });

    it('shows each feature as Aktif or Tidak aktif from its boolean', () => {
        const enabled = { ...allOff, proposals: true, digest: true };
        const rows = orgFeatureRows(enabled);
        for (const row of rows) {
            expect(row.active).toBe(enabled[row.key]);
            expect(row.status).toBe(enabled[row.key] ? 'Aktif' : 'Tidak aktif');
        }
        expect(orgFeatureRows(allOff).every((r) => r.status === 'Tidak aktif')).toBe(true);
    });

    it('never names Sailendra', () => {
        const text = orgFeatureRows(allOff)
            .map((r) => `${r.name} ${r.description}`)
            .join(' ');
        expect(text).not.toMatch(/sailendra/i);
    });
});
