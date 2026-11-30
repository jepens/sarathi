-- Fase 2 — owner decision D33: appsecret_proof on sends. Design:
-- docs/FASE2_DESIGN.md ("wa_apps_vault (2.1b)", Send paths; review finding
-- "graphFetch does not send appsecret_proof").
--
-- Why. A client owns its Meta app (D6) and may switch on "Require App
-- Secret" (App Settings > Advanced > Security). From then on Meta refuses
-- every Graph call made with the app's token that does not carry
-- appsecret_proof = lowercase hex HMAC-SHA256(key = app secret, message =
-- access token). Before tenant 2 every send must carry it (D33). The proof is
-- computed here, so the app secret never leaves the database on the send
-- path; the app only receives the proof next to the token it already reads.
--
-- What:
--   * wa_org_send_credentials(p_org uuid) gains a LAST column
--     appsecret_proof text: encode(hmac(token, app secret, 'sha256'), 'hex').
--     The other seven columns, their order, the joins and the attributes
--     (sql, stable, security definer, search_path '') are those of 0073.
--   * The app secret is read with a LEFT JOIN: a missing app secret (no
--     Vault row) or an empty one gives a NULL proof, never a missing row
--     (pgcrypto's hmac is strict: NULL in, NULL out), and the app then sends
--     without the proof. One that Vault cannot decrypt raises, as an
--     undecryptable token does.
--   * CREATE OR REPLACE cannot change a function's result columns, so the
--     function is dropped and created again with 0073's privileges (EXECUTE
--     for service_role only).
--
-- Compatible with the deployed code (#72, f37f965) in either order: the build
-- reads the result columns by name, so an older build ignores the new
-- column; the new build without this migration reads no proof and sends as
-- today. Applied only with the owner's approval (D1); independent of 0074.
-- Fail-open covers only an absent proof: Meta rejects a wrong one whether or
-- not "Require App Secret" is on, so once this migration and the build are
-- live, an app secret in Vault that does not belong to the token's app breaks
-- that org's sends (wa-provision --phase=verify shows it beforehand).
-- After the apply and the deploy, real sends are verified (text, media
-- upload, template, inbound media) before anyone switches on "Require App
-- Secret" for an app. As with 0073, nobody calls wa_org_send_credentials by
-- hand in production (supabase/README.md).
-- Rollback (first switch "Require App Secret" off on every app that has it
-- on, or every Graph call of those apps is refused; the same applies before
-- reverting to a build without the proof): drop the function and re-create
-- 0073's definition (seven columns) with the same revoke/grant.
--
-- No explicit begin/commit: the migration runner wraps the file in a transaction.

drop function public.wa_org_send_credentials(uuid);

-- For every send (2.2c, D33): the org's number, its app's token and the
-- appsecret_proof of that token. The caller refuses to send unless both
-- statuses are active. No row = not configured; a NULL proof = sent without.
create function public.wa_org_send_credentials(p_org uuid)
returns table (
    integration_id uuid,
    app_id uuid,
    phone_number_id text,
    waba_id text,
    access_token text,
    status text,
    app_status text,
    appsecret_proof text
)
language sql
stable
security definer
set search_path = ''
as $$
    select i.id, a.id, i.phone_number_id, i.waba_id, s.decrypted_secret, i.status, a.status,
           encode(extensions.hmac(s.decrypted_secret, nullif(k.decrypted_secret, ''), 'sha256'), 'hex')
      from public.whatsapp_integrations i
      join public.whatsapp_apps a on a.id = i.app_id
      join vault.decrypted_secrets s on s.id = a.access_token_secret_id
      left join vault.decrypted_secrets k on k.id = a.app_secret_id
     where i.org_id = p_org;
$$;

revoke all on function public.wa_org_send_credentials(uuid) from public, anon, authenticated;
grant execute on function public.wa_org_send_credentials(uuid) to service_role;
