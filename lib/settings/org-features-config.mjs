// The config of each optional feature per org (org_features.config, migration
// 0076, owner decision D40). Shared by the app (lib/settings/org-features.ts)
// and the team's script (scripts/org-features.mjs), so both accept exactly
// the same JSON. Plain ESM + JSDoc: the script runs it with node, without a
// build. Design: docs/ORG_FEATURES_DESIGN.md, appendix B.
//
// Every field is optional, so the seeded `{}` validates. A field left out
// means its default, or (until the cleanup PR-12) the env value for the
// default org only. Defaults: proposals.ref_prefix PRP; meetings.duration_min
// 40, notify_template meeting_notify, notify_lang id; digest.hour 8, template
// followup_digest, lang id; ai_followups.handoff_after_last false.
// voice_notes (migration 0077) and photo_reading (0078) have no setting: their
// config is always {}. Unknown keys are refused, so a typo never passes as a
// valid config. Secrets never live here: the Zoom client secret is in Vault
// (org_feature_set_secret).

import { z } from 'zod';

/** No control characters (a newline, a tab): the text goes into prompts and headers. */
const NO_CONTROL_RE = /^[^\u0000-\u001f\u007f]*$/;
/** "Name <address@domain>", the form Resend takes as a sender. */
const FROM_RE = /^[^<>"\u0000-\u001f\u007f]{1,100} <[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}>$/;

/**
 * Free text of `min`..`max` characters with something besides spaces.
 * @param {number} max
 */
const text = (max) =>
    z
        .string()
        .min(1)
        .max(max)
        .regex(NO_CONTROL_RE, 'must not contain control characters (newline, tab)')
        .regex(/\S/, 'must not be blank');

/** A WhatsApp number: digits only, country code first (62...). */
const waNumber = z.string().regex(/^\d{8,15}$/, 'must be 8-15 digits, country code first, no + or spaces');
const templateName = z.string().regex(/^[a-z0-9_]{1,512}$/, 'must be a Meta template name (a-z, 0-9, _)');
const templateLang = z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, 'must be a template language code such as id or en_US');
/** A Zoom account or client id: visible ASCII, no spaces. */
const zoomId = z.string().regex(/^[!-~]{1,200}$/, 'must be 1-200 visible characters without spaces');

const followupStep = z.strictObject({
    delay_min: z.number().int().min(5).max(1380),
    prompt: text(2000),
});

export const FEATURE_CONFIG_SCHEMAS = {
    email: z.strictObject({
        from: z.string().regex(FROM_RE, 'must look like "Name <address@domain>"').optional(),
        reply_to: z.email().optional(),
    }),
    proposals: z.strictObject({
        ref_prefix: z.string().regex(/^[A-Z0-9]{2,6}$/, 'must be 2-6 characters A-Z or 0-9').optional(),
        // null (or left out): a neutral sentence without a time promise.
        ai_promise: text(500).nullable().optional(),
    }),
    meetings: z.strictObject({
        duration_min: z.number().int().min(15).max(240).optional(),
        sales_emails: z.array(z.email()).max(5).optional(),
        notify_wa: z.array(waNumber).max(5).optional(),
        notify_template: templateName.optional(),
        notify_lang: templateLang.optional(),
    }),
    zoom: z.strictObject({
        account_id: zoomId.optional(),
        client_id: zoomId.optional(),
        // An explicit host email: "me" would book on whichever user owns the app.
        host_user: z.email('must be the email of the Zoom host user ("me" is not accepted)').optional(),
    }),
    digest: z.strictObject({
        // Must not be the org's own display number: the script checks that.
        to: z.array(waNumber).min(1).max(5).optional(),
        hour: z.number().int().min(0).max(23).optional(),
        template: templateName.optional(),
        lang: templateLang.optional(),
    }),
    ai_followups: z.strictObject({
        steps: z
            .array(followupStep)
            .min(1)
            .max(2)
            .refine((steps) => steps.every((s, i) => i === 0 || s.delay_min > steps[i - 1].delay_min), {
                error: 'delay_min must increase from one step to the next',
            })
            .optional(),
        handoff_after_last: z.boolean().optional(),
        // Send window in WIB hours; left out = 8 to 20 (D45), null = any time.
        send_hours: z
            .strictObject({
                start: z.number().int().min(0).max(23),
                end: z.number().int().min(1).max(24),
            })
            .refine((h) => h.start < h.end, { error: 'start must be before end' })
            .nullable()
            .optional(),
    }),
    // A switch only: the limits are the same for every org
    // (lib/whatsapp/voice-transcript.ts).
    voice_notes: z.strictObject({}),
    // A switch only, too (lib/whatsapp/photo-reading.ts).
    photo_reading: z.strictObject({}),
};

/** @typedef {keyof typeof FEATURE_CONFIG_SCHEMAS} FeatureKey */

/**
 * The feature keys, in the order the team switches them on (design 3.8).
 * @type {FeatureKey[]}
 */
export const FEATURE_KEYS = ['email', 'proposals', 'zoom', 'meetings', 'digest', 'ai_followups', 'voice_notes', 'photo_reading'];

/**
 * @param {unknown} key
 * @returns {key is FeatureKey}
 */
export function isFeatureKey(key) {
    return typeof key === 'string' && Object.prototype.hasOwnProperty.call(FEATURE_CONFIG_SCHEMAS, key);
}

/**
 * Why `config` is not a valid config of `key`: one line per problem, naming
 * the field and the rule, never the value (a config holds emails and numbers).
 * An empty list means valid.
 * @param {FeatureKey} key
 * @param {unknown} config
 * @returns {string[]}
 */
export function featureConfigProblems(key, config) {
    const result = FEATURE_CONFIG_SCHEMAS[key].safeParse(config);
    if (result.success) return [];
    return result.error.issues.map((issue) => `${issue.path.length ? issue.path.join('.') : '(config)'}: ${issue.message}`);
}
