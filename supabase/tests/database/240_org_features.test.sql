-- Optional features per org (0076; owner decision D40). org_features is for
-- the service role only (the members of both orgs are checked in 010, the
-- functions' EXECUTE for anon and authenticated in 050): this file pins its
-- catalog, its checks, the seed of the default org, and the behaviour of the
-- three service-role functions: the Zoom secret is stored encrypted in Vault
-- and rotated in place, returned only while the feature is enabled, and
-- offboarding leaves no row or Vault secret behind. 0077 adds voice_notes to
-- the accepted features (owner decision D52) and 0078 photo_reading (D53).
-- Fake secrets only.
begin;
select plan(46);

select tests.create_two_orgs();

create temp table t_default on commit drop as
select value::uuid as org_id from public.platform_settings where key = 'default_org_id';

-- ---------------------------------------------------------------------------
-- 1. Catalog
-- ---------------------------------------------------------------------------
select ok(
    (select relrowsecurity from pg_class where oid = 'public.org_features'::regclass),
    'org_features has RLS enabled');
select ok(
    not has_table_privilege('authenticated', 'public.org_features',
        'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN'),
    'authenticated holds no table privilege on org_features');
select ok(
    not has_any_column_privilege('authenticated', 'public.org_features',
        'SELECT, INSERT, UPDATE, REFERENCES'),
    'authenticated holds no column privilege on org_features');
select ok(
    not has_table_privilege('anon', 'public.org_features',
        'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN'),
    'anon holds no table privilege on org_features');
select ok(
    has_table_privilege('service_role', 'public.org_features', 'SELECT')
    and has_table_privilege('service_role', 'public.org_features', 'INSERT')
    and has_table_privilege('service_role', 'public.org_features', 'UPDATE')
    and has_table_privilege('service_role', 'public.org_features', 'DELETE'),
    'the service role reads and writes org_features');
select is(
    (select string_agg(format('%s | %s | %s | %s | %s | %s',
                              policyname, permissive, cmd,
                              array_to_string(array(select unnest(roles) order by 1), ','),
                              coalesce(qual, '-'), coalesce(with_check, '-')), '; ')
       from pg_policies
      where schemaname = 'public' and tablename = 'org_features'),
    'service_role only | PERMISSIVE | ALL | anon,authenticated | false | false',
    'the only policy on org_features is the service-role-only deny policy');
select has_trigger('public', 'org_features', 'trg_org_features_updated_at',
    'updated_at follows every change');
select ok(has_function_privilege('service_role', f, 'execute'),
          format('%s: executable by service_role', f))
from unnest(array['public.org_feature_set_secret(uuid, text, text)',
                  'public.org_feature_secret(uuid, text)',
                  'public.org_features_offboard(uuid)']) f;

-- ---------------------------------------------------------------------------
-- 2. Seed: the default org keeps today's behaviour, no other org has a row
-- ---------------------------------------------------------------------------
select results_eq(
    $$ select feature, enabled, secret_id is null from public.org_features
        where org_id = (select org_id from t_default) order by feature $$,
    $$ values ('digest'::text, true, true), ('email', true, true), ('meetings', true, true),
              ('proposals', true, true), ('zoom', true, true) $$,
    'the default org has exactly 5 enabled rows without a secret (no ai_followups)');
select is(
    (select count(*)::int from public.org_features
      where org_id = (select org_id from t_default) and feature <> 'proposals' and config = '{}'::jsonb),
    4,
    'the seeded configs are empty except proposals (env values, default org only, until PR-12)');
select results_eq(
    $$ select config ->> 'ref_prefix', config ->> 'ai_promise' like 'Siap kak, proposal akan kami siapkan%'
         from public.org_features
        where org_id = (select org_id from t_default) and feature = 'proposals' $$,
    $$ values ('SLDR'::text, true) $$,
    'proposals keeps the SLDR prefix and the AI''s proposal promise');
select is(
    (select count(*)::int from public.org_features where org_id <> (select org_id from t_default)),
    0,
    'no other org has a row (every feature is off)');

-- ---------------------------------------------------------------------------
-- 3. Clients: no access at all
-- ---------------------------------------------------------------------------
select tests.authenticate_as_anon();
select throws_ok(
    'select 1 from public.org_features',
    '42501', 'permission denied for table org_features',
    'anon cannot read org_features');
select throws_ok(
    $$ select public.org_feature_secret(tests.seed_org(), 'zoom') $$,
    '42501', 'permission denied for function org_feature_secret',
    'anon cannot read a feature secret');

select tests.authenticate_as(tests.user_a1());
select throws_ok(
    $$ insert into public.org_features (org_id, feature, enabled) values (tests.org_a(), 'zoom', true) $$,
    '42501', 'permission denied for table org_features',
    'an org owner cannot switch a feature on for its own org');
select throws_ok(
    $$ select public.org_feature_set_secret(tests.org_a(), 'zoom', 'zoom-secret-palsu-0001') $$,
    '42501', 'permission denied for function org_feature_set_secret',
    'an org owner cannot set a feature secret');
select tests.clear_authentication();

-- ---------------------------------------------------------------------------
-- 4. Checks
-- ---------------------------------------------------------------------------
select throws_ok(
    $$ insert into public.org_features (org_id, feature) values (tests.org_a(), 'portal') $$,
    '23514', null,
    'an unknown feature is refused');
select lives_ok(
    $$ insert into public.org_features (org_id, feature) values (tests.org_a(), 'voice_notes') $$,
    'voice_notes is an accepted feature (0077)');
delete from public.org_features where org_id = tests.org_a() and feature = 'voice_notes';
select lives_ok(
    $$ insert into public.org_features (org_id, feature) values (tests.org_a(), 'photo_reading') $$,
    'photo_reading is an accepted feature (0078)');
delete from public.org_features where org_id = tests.org_a() and feature = 'photo_reading';
select throws_ok(
    $$ insert into public.org_features (org_id, feature, config) values (tests.org_a(), 'email', '[]') $$,
    '23514', null,
    'a config that is not a JSON object is refused');
select throws_ok(
    $$ insert into public.org_features (org_id, feature, config)
       values (tests.org_a(), 'email',
               jsonb_build_object('x', (select string_agg(md5(i::text), '') from generate_series(1, 2000) i))) $$,
    '23514', null,
    'a config over 16 kB is refused');
select throws_ok(
    $$ insert into public.org_features (org_id, feature, secret_id) values (tests.org_a(), 'email', gen_random_uuid()) $$,
    '23514', null,
    'only the zoom row may hold a secret id');
select throws_ok(
    $$ insert into public.org_features (org_id, feature, note) values (tests.org_a(), 'email', repeat('x', 501)) $$,
    '23514', null,
    'a note over 500 characters is refused');
select throws_ok(
    $$ insert into public.org_features (org_id, feature) values (tests.seed_org(), 'email') $$,
    '23505', null,
    'one row per org and feature');

-- ---------------------------------------------------------------------------
-- 5. The Zoom secret (as the service role would call it)
-- ---------------------------------------------------------------------------
select throws_ok(
    $$ select public.org_feature_set_secret(tests.org_b(), 'zoom', 'zoom-secret-palsu-0001') $$,
    '22023', 'org_feature_set_secret: no zoom row for this org (set its config first)',
    'a secret before the org''s zoom row exists is refused');

insert into public.org_features (org_id, feature, enabled, config) values
    (tests.org_b(), 'zoom', true, '{"account_id": "akun-palsu", "client_id": "klien-palsu"}'),
    (tests.org_b(), 'email', true, '{}');

select throws_ok(
    $$ select public.org_feature_set_secret(tests.org_b(), 'email', 'zoom-secret-palsu-0001') $$,
    '22023', 'org_feature_set_secret: only the zoom feature holds a secret',
    'a secret for another feature is refused');
select throws_ok(
    $$ select public.org_feature_set_secret(tests.org_b(), 'zoom', 'pendek') $$,
    '22023', 'org_feature_set_secret: secret must be 16-256 visible ASCII characters',
    'a short secret is refused');
select throws_ok(
    $$ select public.org_feature_set_secret(tests.org_b(), 'zoom', 'zoom secret palsu 0001') $$,
    '22023', 'org_feature_set_secret: secret must be 16-256 visible ASCII characters',
    'a secret with spaces is refused');
select is(public.org_feature_secret(tests.org_b(), 'zoom'), null::text, 'no secret yet: null');

select lives_ok(
    $$ select public.org_feature_set_secret(tests.org_b(), 'zoom', 'zoom-secret-palsu-0001') $$,
    'the Zoom secret is stored');

create temp table t_secret on commit drop as
select secret_id from public.org_features where org_id = tests.org_b() and feature = 'zoom';

select isnt((select secret_id from t_secret), null::uuid, 'the zoom row keeps the Vault secret id');
select is(
    (select s.secret <> 'zoom-secret-palsu-0001' from vault.secrets s where s.id = (select secret_id from t_secret)),
    true,
    'Vault stores the secret encrypted');
select matches(
    (select s.name from vault.secrets s where s.id = (select secret_id from t_secret)),
    format('^org_feature:%s:zoom:[0-9a-f-]{36}$', tests.org_b()),
    'the Vault name carries the org, the feature and a uuid suffix');
select is(public.org_feature_secret(tests.org_b(), 'zoom'), 'zoom-secret-palsu-0001',
    'org_feature_secret returns it while the feature is enabled');
select is(public.org_feature_secret(tests.org_a(), 'zoom'), null::text, 'an org without the row gets null');

select lives_ok(
    $$ select public.org_feature_set_secret(tests.org_b(), 'zoom', 'zoom-secret-baru-0002') $$,
    'the Zoom secret is rotated');
select is(
    (select secret_id from public.org_features where org_id = tests.org_b() and feature = 'zoom'),
    (select secret_id from t_secret),
    'rotation keeps the same Vault id');
select is(
    (select count(*)::int from vault.secrets where name like format('org_feature:%s:%%', tests.org_b())),
    1,
    'rotation keeps exactly one Vault secret (updated in place)');
select is(public.org_feature_secret(tests.org_b(), 'zoom'), 'zoom-secret-baru-0002',
    'the rotated secret is returned at once');

update public.org_features set enabled = false where org_id = tests.org_b() and feature = 'zoom';
select is(public.org_feature_secret(tests.org_b(), 'zoom'), null::text,
    'nothing is returned while the feature is disabled');

-- ---------------------------------------------------------------------------
-- 6. Offboarding: an org with rows cannot be deleted until it is offboarded
-- ---------------------------------------------------------------------------
select throws_ok(
    format($$ delete from public.organizations where id = %L $$, tests.org_b()),
    '23503',
    'update or delete on table "organizations" violates foreign key constraint "org_features_org_id_fkey" on table "org_features"',
    'an org with feature rows cannot be deleted directly');
select lives_ok(
    $$ select public.org_features_offboard(tests.org_b()) $$,
    'the org''s features are offboarded');
select is(
    (select count(*)::int from public.org_features where org_id = tests.org_b())
    + (select count(*)::int from vault.secrets where name like format('org_feature:%s:%%', tests.org_b())),
    0,
    'offboarding leaves no row or Vault secret behind');
select is(
    (select count(*)::int from public.org_features where org_id = (select org_id from t_default)),
    5,
    'the default org''s rows are untouched');

select * from finish();
rollback;
