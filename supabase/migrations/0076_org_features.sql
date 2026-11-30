-- Optional features per org. Owner decision D40 (2026-11-30): the features
-- that used to be Sailendra-only are available to every org; the ones not
-- every tenant needs are switched on or off per org by the Sarathi team
-- (scripts/org-features.mjs, PR-4: dry-run, then --confirm with the owner's
-- approval), never by the tenant. Replaces D26 (the "default org" check in
-- code) and the Sailendra-only list of D8; the template/Flow registry stays
-- deferred (D29, 2.5a). Design: docs/ORG_FEATURES_DESIGN.md (appendix A).
--
-- Why. The second tenant (IJK, D41) needs proposal email, AI Zoom booking,
-- the morning digest and AI follow-ups with its own sender, Zoom account and
-- recipients. A switch per org is data, so a feature that is ready late
-- (Meta review, the tenant's Zoom admin) is switched on later without code
-- or a deploy.
--
-- What:
--   * org_features: one row per org and feature (email, proposals, meetings,
--     zoom, digest, ai_followups): the switch, the non-secret config (a JSON
--     object of at most 16 kB, validated by the app and the script) and, for
--     zoom only, the id of the Zoom Server-to-Server client secret in Vault.
--     No row = off.
--   * Service role only, like org_quota_overrides (0071) and whatsapp_apps
--     (0073): RLS on, one deny policy, no table privilege for anon or
--     authenticated, so a tenant can neither read nor switch on anything.
--   * The org foreign key is RESTRICT (0073 pattern): an org with rows is
--     offboarded with org_features_offboard first, which deletes its Vault
--     secret too (CASCADE would orphan it).
--   * Seed: the default org (platform_settings.default_org_id, Sailendra)
--     gets email, proposals, meetings, zoom and digest ON, so its behaviour
--     does not change. Their configs are empty (the code keeps reading
--     today's env values, for the default org only, until the cleanup PR-12)
--     except proposals: the reference prefix SLDR and the AI's proposal
--     promise, verbatim from lib/ai/rag.ts. ai_followups is not seeded.
--   * Three service-role-only functions: org_feature_set_secret (stores or
--     rotates the Zoom secret; rotation updates the same Vault row, whose
--     name carries a uuid suffix so names never collide),
--     org_feature_secret (returns it only while the row is enabled, so
--     disabling the feature really stops Zoom) and org_features_offboard.
--
-- Secrets never reach chat or logs: the owner types them into the script's
-- hidden prompt (PR-4), and production verification reads non-secret
-- columns only. Nobody runs org_feature_secret or reads
-- vault.decrypted_secrets by hand in production.
--
-- Compatible with the deployed code: an EXPAND migration, nothing reads or
-- writes org_features until PR-3 (the feature readers). PR-3 must not be
-- deployed before this migration is applied: without the seed it would
-- switch Sailendra's features off. Applied after the owner's review (D1); no
-- deploy is needed.
-- Rollback (before PR-3 is deployed): run org_features_offboard for every
-- org that has a secret_id, then drop the three functions and drop table
-- org_features.
--
-- No explicit begin/commit: the migration runner wraps the file in a transaction.

create table public.org_features (
    org_id uuid not null references public.organizations(id) on delete restrict,
    feature text not null,
    enabled boolean not null default false,
    config jsonb not null default '{}'::jsonb,
    secret_id uuid,
    note text not null default '',
    updated_at timestamptz not null default now(),
    primary key (org_id, feature),
    constraint org_features_feature_check
        check (feature in ('email', 'proposals', 'meetings', 'zoom', 'digest', 'ai_followups')),
    constraint org_features_config_check
        check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 16384),
    constraint org_features_secret_check check (secret_id is null or feature = 'zoom'),
    constraint org_features_note_check check (char_length(note) <= 500)
);

alter table public.org_features enable row level security;
revoke all on table public.org_features from anon, authenticated;
create policy "service_role only" on public.org_features
    as permissive for all to anon, authenticated
    using (false) with check (false);

create trigger trg_org_features_updated_at
    before update on public.org_features
    for each row execute function public.set_updated_at();

-- The default org keeps today's behaviour (empty config = env values, default
-- org only, until PR-12).
insert into public.org_features (org_id, feature, enabled, config, note)
select o.id, f.feature, true, f.config, 'seed 0076 (D40): default org unchanged'
from public.platform_settings ps
join public.organizations o on o.id::text = ps.value
cross join (values
    ('email', '{}'::jsonb),
    ('proposals', jsonb_build_object(
        'ref_prefix', 'SLDR',
        'ai_promise', 'Siap kak, proposal akan kami siapkan dan kirimkan ke email kakak dalam 24 jam ya. Tim kami review dulu biar penawarannya pas dengan kebutuhan acara.')),
    ('meetings', '{}'),
    ('zoom', '{}'),
    ('digest', '{}')
) f(feature, config)
where ps.key = 'default_org_id';

-- ---------------------------------------------------------------------------
-- Functions: SECURITY DEFINER (owner postgres), search_path '', service role
-- only. Secret shape: visible ASCII without spaces, 16-256 characters (the
-- app secret rule of 0073; a regex bound may not exceed 255).
-- ---------------------------------------------------------------------------

-- Stores the Zoom client secret of an org (first call) or rotates it in the
-- same Vault row (later calls). The zoom row must exist (set its config first).
create function public.org_feature_set_secret(p_org uuid, p_feature text, p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_secret uuid;
begin
    if p_feature is distinct from 'zoom' then
        raise exception using errcode = '22023', message = 'org_feature_set_secret: only the zoom feature holds a secret';
    end if;
    if p_secret is null or p_secret !~ '^[!-~]+$' or length(p_secret) not between 16 and 256 then
        raise exception using errcode = '22023', message = 'org_feature_set_secret: secret must be 16-256 visible ASCII characters';
    end if;
    select f.secret_id into v_secret
      from public.org_features f
     where f.org_id = p_org and f.feature = p_feature
       for update;
    if not found then
        raise exception using errcode = '22023', message = 'org_feature_set_secret: no zoom row for this org (set its config first)';
    end if;

    if v_secret is null then
        v_secret := vault.create_secret(p_secret,
            format('org_feature:%s:%s:%s', p_org, p_feature, gen_random_uuid()),
            'Zoom S2S client secret');
    else
        perform vault.update_secret(v_secret, p_secret);
    end if;
    update public.org_features f
       set secret_id = v_secret
     where f.org_id = p_org and f.feature = p_feature;
end;
$$;

-- The feature's secret, only while its row is enabled. No row, no secret or
-- a disabled row = null.
create function public.org_feature_secret(p_org uuid, p_feature text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select s.decrypted_secret
      from public.org_features f
      join vault.decrypted_secrets s on s.id = f.secret_id
     where f.org_id = p_org and f.feature = p_feature and f.enabled;
$$;

-- Offboarding (and the only way to delete an org that has rows): the rows
-- go, then their Vault secrets.
create function public.org_features_offboard(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_secrets uuid[];
begin
    select coalesce(array_agg(f.secret_id), '{}') into v_secrets
      from public.org_features f
     where f.org_id = p_org and f.secret_id is not null;

    delete from public.org_features f where f.org_id = p_org;
    delete from vault.secrets s where s.id = any (v_secrets);
end;
$$;

revoke all on function public.org_feature_set_secret(uuid, text, text) from public, anon, authenticated;
revoke all on function public.org_feature_secret(uuid, text) from public, anon, authenticated;
revoke all on function public.org_features_offboard(uuid) from public, anon, authenticated;

grant execute on function public.org_feature_set_secret(uuid, text, text) to service_role;
grant execute on function public.org_feature_secret(uuid, text) to service_role;
grant execute on function public.org_features_offboard(uuid) to service_role;
