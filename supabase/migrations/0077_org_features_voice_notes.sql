-- Voice note transcripts as an optional feature per org. Owner decision D52
-- (2026-12-09): a customer's voice note is turned into text for the team by
-- OpenAI's transcription endpoint (lib/whatsapp/voice-transcript.ts); the AI
-- does not answer it. The recording leaves the platform for the transcription
-- and each minute of audio costs money, so it is a switch per org, off unless
-- the Qissah team switches it on (scripts/org-features.mjs, D40).
--
-- What: the list of features that org_features accepts (0076) gains
-- 'voice_notes'. Nothing else changes: no row is added, so the feature is off
-- for every org until the script writes its row (config {}: it has no
-- setting).
--
-- Compatible with the deployed code in either order: the build before this
-- feature skips a feature key it does not know (isFeatureKey), and the build
-- with it reads "no row" as off. The switch can be set once both the build
-- and this migration are live. Applied after the owner's review (D1); no
-- deploy is needed.
-- Rollback: delete the voice_notes rows
-- (delete from public.org_features where feature = 'voice_notes'), then
-- restore the 0076 list in the same way as below.
--
-- No explicit begin/commit: the migration runner wraps the file in a transaction.

alter table public.org_features
    drop constraint org_features_feature_check,
    add constraint org_features_feature_check
        check (feature in ('email', 'proposals', 'meetings', 'zoom', 'digest', 'ai_followups', 'voice_notes'));
