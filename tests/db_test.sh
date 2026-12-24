#!/bin/bash
# v1.4.0 database tests on a REAL local PostgreSQL (Supabase's auth/storage schemas are stubbed). Needs root (uses the postgres OS user).
# Usage: bash tests/db_test.sh [auto|locked]   auto = project that auto-grants new tables to API roles, locked = project that does not.
MODE=${1:-locked}; HERE="$(cd "$(dirname "$0")/.." && pwd)"; OLD=${OLD_SCHEMA:-$HERE/tests/fixtures/schema-v1.3.2.sql}
D=/tmp/mediary-pg-$MODE; PORT=$([ $MODE = auto ] && echo 54998 || echo 54999); BIN=/usr/lib/postgresql/16/bin
pkill -f "postgres.*$D" 2>/dev/null; rm -rf $D; mkdir -p $D; chown postgres $D
runuser -u postgres -- $BIN/initdb -D $D/data -A trust >/dev/null && runuser -u postgres -- $BIN/pg_ctl -D $D/data -o "-p $PORT -k $D" -l $D/log -w start >/dev/null || { echo "cannot start postgres"; exit 2; }
P="psql -h $D -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"; FAILS=0
ok(){ if [ "$2" = "t" ] || [ "$2" = "$3" ]; then echo "PASS [$MODE] $1"; else echo "FAIL [$MODE] $1 (got: $2, wanted: ${3:-t})"; FAILS=$((FAILS+1)); fi; }
q(){ $P -d m -c "$1" 2>&1 | tr -d '\n'; }
$P -c "create database m" >/dev/null
$P -d m >/dev/null <<SQL
create role anon nologin; create role authenticated nologin;
grant usage on schema public to anon, authenticated;
create schema auth; create schema storage; grant usage on schema auth to anon, authenticated;
create table auth.users(id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid \$\$;
create function auth.jwt() returns jsonb language sql stable as \$\$ select jsonb_build_object('email', current_setting('request.jwt.claim.email', true)) \$\$;
create table storage.buckets(id text primary key, name text, public boolean);
create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(n text) returns text[] language sql as \$\$ select string_to_array(n, '/') \$\$;
SQL
[ $MODE = auto ] && $P -d m -c "alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant all on functions to anon, authenticated;" >/dev/null
# ---- start from the real v1.3.2 database, with data
$P -d m -f "$OLD" >/dev/null 2>$D/err || { echo "old schema failed"; cat $D/err; exit 2; }
U1=11111111-1111-1111-1111-111111111111; U2=22222222-2222-2222-2222-222222222222
$P -d m >/dev/null <<SQL
insert into auth.users(id,email) values ('$U1','owner@pp.test'),('$U2','writer@pp.test');
select public.is_platform_admin();
set request.jwt.claim.sub = '$U1'; set role authenticated;
select public.create_organization('PulsePoint Media','pulsepoint');
reset role;
SQL
O1=$($P -d m -c "select id from organizations where slug='pulsepoint'")
$P -d m >/dev/null <<SQL
insert into memberships(org_id,user_id,role) values ('$O1','$U2','contributor');
insert into stories(org_id,id,headline,category,status,slug,created_ms,updated_ms,author_id,body,published_ms) values
 ('$O1','p1','Published one','Politics','published','published-one',1,1,'$U1','Public body',5),
 ('$O1','d1','Secret draft','Politics','draft','secret-draft',1,1,'$U2','x',null),
 ('$O1','a1','Approved','Politics','approved','approved',1,1,'$U1','x',null),
 ('$O1','r1','Pending','Politics','pending','pending',1,1,'$U2','x',null);
insert into story_private(org_id,story_id,verification_notes) values ('$O1','p1','TOP SECRET NOTE');
insert into settings(org_id,key,value,updated_ms) values ('$O1','brand','{"outletName":"PulsePoint"}',1),('$O1','pulseDraft','{"x":1}',1);
SQL
echo "--- upgrade 1.3.2 -> 1.4.0"
$P -d m -f $HERE/supabase/migrate-1.3-to-1.4.sql >/dev/null 2>$D/err; ok "migration runs on a v1.3.2 database" $([ $? = 0 ] && echo t || echo "$(cat $D/err)")
$P -d m -f $HERE/supabase/schema.sql >/dev/null 2>$D/err; ok "schema.sql runs on top" $([ $? = 0 ] && echo t || echo "$(head -c 300 $D/err)")
$P -d m -f $HERE/supabase/schema.sql >/dev/null 2>$D/err; ok "schema.sql is safe to run again" $([ $? = 0 ] && echo t || echo "$(head -c 300 $D/err)")
$P -d m -f $HERE/supabase/migrate-1.3-to-1.4.sql >/dev/null 2>$D/err; ok "migration is safe to run again" $([ $? = 0 ] && echo t || echo "$(cat $D/err)")
$P -d m -f $HERE/supabase/grants.sql >/dev/null 2>$D/err; ok "grants.sql runs" $([ $? = 0 ] && echo t || echo "$(head -c 300 $D/err)")
ok "existing data survived" "$(q "select count(*) from stories")" 4
echo "--- verify-database.sql"
ROWS=$($P -d m -F'|' -f $HERE/supabase/verify-database.sql)
BAD=$(echo "$ROWS" | grep -c '|f$'); TOT=$(echo "$ROWS" | grep -c .); ok "verify-database.sql: all $TOT checks true" $([ "$BAD" = 0 ] && echo t || echo "$(echo "$ROWS" | grep '|f$' | head -5)")
# verify must catch a broken database: put the old over-wide grant back
$P -d m -c "grant select on public.stories to anon" >/dev/null; ROWS=$($P -d m -F'|' -f $HERE/supabase/verify-database.sql); ok "verify-database.sql notices a visitor over-grant" $(echo "$ROWS" | grep -q 'can NOT read story column author_id|f' && echo t || echo f)
$P -d m -c "revoke select on public.stories from anon; grant select (org_id, id, headline, category, summary, body, photo_url, pub_date, source, url, byline, author_name, tags, seo_title, seo_description, frontpage_eligible, published_ms, status, link_mode, slug, created_ms, updated_ms) on public.stories to anon" >/dev/null
# ---- what a website visitor (anon) can do
as(){ # as <role> <uid|-> <sql>
  local pre="set role $1;"; [ "$2" != "-" ] && pre="set request.jwt.claim.sub='$2'; set request.jwt.claim.email='x@y.z'; $pre"
  $P -d m -c "$pre $3" 2>&1 | tr '\n' ' ' | sed 's/ *$//'; }
PUB="headline, category, summary, body, photo_url, pub_date, byline, author_name, tags, slug, link_mode, url, published_ms, updated_ms"
echo "--- visitor (anon)"
ok "sees only published stories" "$(as anon - "select string_agg(id, ',' order by id) from stories")" "p1" 2>/dev/null
R=$(as anon - "select string_agg(id, ',' order by id) from (select id from stories) s"); ok "visitor query on stories (only 'id' column) returns published only" "$R" "p1"
ok "visitor cannot select author_id" "$(as anon - 'select author_id from stories' | grep -c 'permission denied')" 1
ok "visitor cannot select updated_by" "$(as anon - 'select updated_by from stories' | grep -c 'permission denied')" 1
ok "visitor cannot use select *" "$(as anon - 'select * from stories' | grep -c 'permission denied')" 1
ok "visitor can read every column the public site asks for" "$(as anon - "select count(*) from (select org_id,id,$PUB from stories where status='published') s")" 1
ok "visitor cannot read story_private" "$(as anon - 'select * from story_private' | grep -c 'permission denied')" 1
ok "visitor cannot read profiles" "$(as anon - 'select email from profiles' | grep -c 'permission denied')" 1
ok "visitor cannot read memberships" "$(as anon - 'select * from memberships' | grep -c 'permission denied')" 1
ok "visitor cannot read graphics" "$(as anon - 'select id from graphics' | grep -c 'permission denied')" 1
ok "visitor reads outlet name+slug" "$(as anon - "select name||'/'||slug from organizations")" "PulsePoint Media/pulsepoint"
ok "visitor cannot read organizations.created_by" "$(as anon - 'select created_by from organizations' | grep -c 'permission denied')" 1
ok "visitor reads only the brand setting" "$(as anon - "select string_agg(key, ',') from settings")" "brand"
ok "visitor cannot read settings.updated_by" "$(as anon - 'select updated_by from settings' | grep -c 'permission denied')" 1
ok "visitor cannot insert a story" "$(as anon - "insert into stories(org_id,id,headline,status,created_ms,updated_ms) values ('$O1','h','hack','published',1,1)" | grep -c 'permission denied')" 1
ok "visitor cannot update a story" "$(as anon - "update stories set headline='hacked'" | grep -c 'permission denied')" 1
ok "visitor cannot delete a story" "$(as anon - "delete from stories" | grep -c 'permission denied')" 1
ok "visitor cannot create an outlet" "$(as anon - "select create_organization('x','xx')" | grep -c 'permission denied')" 1
echo "--- signed-in people (unchanged behaviour)"
ok "owner sees all 4 stories" "$(as authenticated $U1 'select count(*) from stories')" 4
ok "owner can select * (the app does)" "$(as authenticated $U1 'select count(*) from (select * from stories) s')" 4
ok "owner reads private notes" "$(as authenticated $U1 'select verification_notes from story_private')" "TOP SECRET NOTE"
ok "contributor sees published + own (3)" "$(as authenticated $U2 'select count(*) from stories')" 3
ok "contributor cannot read others' private notes" "$(as authenticated $U2 'select count(*) from story_private')" 0
ok "contributor cannot publish" "$(as authenticated $U2 "update stories set status='published' where id='d1'" | grep -c 'row-level security')" 1
ok "owner reads organizations.created_by" "$(as authenticated $U1 'select count(created_by) from organizations')" 1
ok "owner embeds organizations via memberships (app login query)" "$(as authenticated $U1 "select count(*) from memberships m join organizations o on o.id=m.org_id where m.user_id='$U1'")" 1
echo "--- reserved outlet addresses"
for r in app api article assets www admin mediary; do ok "address '$r' refused" "$(as authenticated $U2 "select create_organization('Try','$r')" | grep -c 'reserved')" 1; done
ok "address 'App' (capital) refused too" "$(as authenticated $U2 "select create_organization('Try','App')" | grep -c 'reserved')" 1
ok "normal address accepted" "$(as authenticated $U2 "select (create_organization('Beta News','beta-news')).slug")" "beta-news"
ok "taken address still reports taken" "$(as authenticated $U1 "select create_organization('Dup','pulsepoint')" | grep -c 'already taken')" 1
ok "a Free account is refused a second outlet" "$(as authenticated $U2 "select create_organization('Second','second-news')" | grep -ci 'plan')" 1
echo "--- 1.7.0 Owner Console"
$P -d m -f $HERE/supabase/migrate-1.6-to-1.7.sql >/dev/null 2>$D/err; ok "migrate-1.6-to-1.7 runs" $([ $? = 0 ] && echo t || echo "$(head -c 300 $D/err)")
$P -d m -f $HERE/supabase/migrate-1.6-to-1.7.sql >/dev/null 2>$D/err; ok "migrate-1.6-to-1.7 is safe to run again" $([ $? = 0 ] && echo t || echo "$(head -c 300 $D/err)")
ROWS=$($P -d m -F'|' -f $HERE/supabase/verify-database.sql); BAD=$(echo "$ROWS" | grep -c '|f$'); ok "verify-database.sql (with console checks) all true" $([ "$BAD" = 0 ] && echo t || echo "$(echo "$ROWS" | grep '|f$' | head -5)")
ok "platform owner reads the overview" "$(as authenticated $U1 "select (platform_overview()->>'outlets')::int >= 1")" t
ok "a normal person is refused the overview" "$(as authenticated $U2 'select platform_overview()' | grep -c 'Platform owner access only')" 1
ok "a visitor cannot run owner functions" "$(as anon - 'select platform_overview()' | grep -c 'permission denied')" 1
ok "a normal person cannot read the owner notes table" "$(as authenticated $U1 'select * from platform_notes' | grep -c 'permission denied')" 1
ok "a normal person cannot read the audit table" "$(as authenticated $U2 'select * from platform_audit' | grep -c 'permission denied')" 1
ok "a normal person cannot suspend an outlet" "$(as authenticated $U2 "select platform_set_outlet('$O1','suspended','x','{}','{}','')" | grep -c 'Platform owner access only')" 1
ok "an outlet owner cannot edit limits through the table" "$(as authenticated $U1 "update organizations set limits='{\"max_stories\":1}' where id='$O1'" | grep -c 'permission denied')" 1
ok "outlet list shows counts" "$(as authenticated $U1 "select (select (x->>'stories')::int from jsonb_array_elements(platform_outlets()) x where x->>'slug'='pulsepoint')")" 4
as authenticated $U1 "select platform_set_outlet('$O1','suspended','Unpaid invoice','{}','{}','called owner')" >/dev/null
ok "suspended outlet: visitor sees no published stories" "$(as anon - "select count(*) from stories")" 0
ok "suspended outlet: owner sees no stories" "$(as authenticated $U1 'select count(*) from stories')" 0
ok "suspended outlet: contributor sees no stories" "$(as authenticated $U2 'select count(*) from stories')" 0
ok "suspended outlet: writing is refused" "$(as authenticated $U1 "insert into stories(org_id,id,headline,status,created_ms,updated_ms,author_id) values ('$O1','z1','nope','draft',1,1,'$U1')" | grep -c 'row-level security')" 1
ok "suspended outlet: people can still see why (status + reason)" "$(as authenticated $U2 "select status||':'||suspended_reason from organizations where id='$O1'")" "suspended:Unpaid invoice"
ok "suspended outlet: visitor can read status" "$(as anon - "select status from organizations where id='$O1'")" suspended
as authenticated $U1 "select platform_set_outlet('$O1','active',null,'{\"max_stories\":4,\"max_members\":2}','{\"tones\":[\"dark\"]}','')" >/dev/null
ok "restored outlet: stories are back" "$(as authenticated $U1 'select count(*) from stories')" 4
ok "restored outlet: visitor sees the published story again" "$(as anon - "select count(*) from stories")" 1
ok "limit: a 5th story is refused" "$(as authenticated $U1 "insert into stories(org_id,id,headline,status,created_ms,updated_ms,author_id) values ('$O1','z2','over','draft',1,1,'$U1')" | grep -c 'reached its limit of 4 stories')" 1
ok "limit: editing an existing story still works at the limit (upsert)" "$(as authenticated $U1 "insert into stories(org_id,id,headline,status,created_ms,updated_ms,author_id) values ('$O1','p1','Edited','published',1,2,'$U1') on conflict (org_id,id) do update set headline=excluded.headline returning headline")" "Edited"
U3=33333333-3333-3333-3333-333333333333; $P -d m -c "insert into auth.users(id,email) values ('$U3','third@pp.test')" >/dev/null
ok "limit: a 3rd team member is refused" "$($P -d m -c "insert into memberships(org_id,user_id,role) values ('$O1','$U3','editor')" 2>&1 | grep -c 'reached its limit of 2 team members')" 1
ok "features are stored for the app to read" "$(as authenticated $U2 "select features->'tones'->>0 from organizations where id='$O1'")" dark
ok "suspending yourself is refused" "$(as authenticated $U1 "select platform_set_user('$U1', true)" | grep -c 'cannot suspend your own')" 1
as authenticated $U1 "select platform_set_user('$U2', true)" >/dev/null
ok "suspended person loses access to drafts and team data (only the public story remains)" "$(as authenticated $U2 'select count(*) from stories')" 1
ok "suspended person cannot unsuspend themselves" "$(as authenticated $U2 "update profiles set suspended=false where id='$U2'" | grep -c 'permission denied')" 1
as authenticated $U1 "select platform_set_user('$U2', false)" >/dev/null
ok "restored person sees stories again" "$(as authenticated $U2 'select count(*) from stories')" 3
ok "the last platform owner cannot be removed" "$(as authenticated $U1 "select platform_set_admin('$U1', false)" | grep -c 'cannot remove your own')" 1
ok "people list includes outlets" "$(as authenticated $U1 "select jsonb_array_length(x->'outlets') from jsonb_array_elements(platform_users()) x where x->>'email'='writer@pp.test'")" 2
ok "audit log recorded the actions" "$(as authenticated $U1 "select count(*) from jsonb_array_elements(platform_audit_log(50)) x where x->>'action' in ('outlet.suspend','outlet.restore','outlet.limits','outlet.features','user.suspend','user.restore')")" 6
as authenticated $U2 "select touch_seen()" >/dev/null; ok "last seen is recorded" "$($P -d m -c "select last_seen_at is not null from profiles where id='$U2'")" t
echo "--- 1.9.0 assignments, schedule, profiles"
$P -d m -f $HERE/supabase/migrate-1.8-to-1.9.sql >/dev/null 2>$D/err; ok "migrate-1.8-to-1.9 runs" $([ $? = 0 ] && echo t || echo "$(head -c 300 $D/err)")
$P -d m -f $HERE/supabase/migrate-1.8-to-1.9.sql >/dev/null 2>$D/err; ok "migrate-1.8-to-1.9 is safe to run again" $([ $? = 0 ] && echo t || echo "$(head -c 300 $D/err)")
$P -d m -f $HERE/supabase/schema.sql >/dev/null 2>$D/err; ok "schema.sql (with 1.9 section) is safe to run again" $([ $? = 0 ] && echo t || echo "$(head -c 300 $D/err)")
ROWS=$($P -d m -F'|' -f $HERE/supabase/verify-database.sql); BAD=$(echo "$ROWS" | grep -c '|f$'); ok "verify-database.sql (with 1.9 checks) all true" $([ "$BAD" = 0 ] && echo t || echo "$(echo "$ROWS" | grep '|f$' | head -5)")
ok "verify includes the assignment checks" $([ "$(echo "$ROWS" | grep -c '^assignments|')" -ge 10 ] && echo t || echo no)
as authenticated $U1 "insert into assignments(org_id,id,title,assignee_id,assignee_name,status,created_ms,updated_ms) values ('$O1','a1','For writer','$U2','Writer','open',1,1)" >/dev/null
as authenticated $U1 "insert into assignments(org_id,id,title,status,created_ms,updated_ms) values ('$O1','a2','Pitch','open',1,1)" >/dev/null
as authenticated $U1 "insert into assignments(org_id,id,title,assignee_id,status,created_ms,updated_ms) values ('$O1','a3','For the owner','$U1','open',1,1)" >/dev/null
ok "owner sees all 3 assignments" "$(as authenticated $U1 'select count(*) from assignments')" 3
ok "writer sees own + pitch board only (2)" "$(as authenticated $U2 'select count(*) from assignments')" 2
ok "writer cannot see someone else's assignment" "$(as authenticated $U2 "select count(*) from assignments where id='a3'")" 0
ok "writer cannot create assignments" "$(as authenticated $U2 "insert into assignments(org_id,id,title,status,created_ms,updated_ms) values ('$O1','x','x','open',1,1)" | grep -c 'row-level security')" 1
ok "writer cannot edit assignment fields directly (update touches no rows)" "$(as authenticated $U2 "with u as (update assignments set title='hacked' where id='a1' returning 1) select count(*) from u")" 0
ok "writer cannot delete assignments" "$(as authenticated $U2 "with d as (delete from assignments where id='a1' returning 1) select count(*) from d")" 0
ok "assignee must belong to the outlet" "$(as authenticated $U1 "insert into assignments(org_id,id,title,assignee_id,status,created_ms,updated_ms) values ('$O1','a4','x','$U3','open',1,1)" | grep -c 'not a member')" 1
ok "writer accepts their assignment" "$(as authenticated $U2 "select (respond_assignment('$O1','a1','accepted','on it')).status")" accepted
ok "writer links their own story and submits" "$(as authenticated $U2 "select (respond_assignment('$O1','a1','submitted',null,'d1')).story_id")" d1
ok "writer cannot mark done" "$(as authenticated $U2 "select respond_assignment('$O1','a1','done')" | grep -c 'Writers can accept')" 1
ok "writer cannot touch someone else's assignment" "$(as authenticated $U2 "select respond_assignment('$O1','a3','accepted')" | grep -c 'belongs to someone else')" 1
ok "writer cannot link another person's story" "$(as authenticated $U2 "select respond_assignment('$O1','a1','submitted',null,'p1')" | grep -c 'only link your own')" 1
ok "writer claims a pitch" "$(as authenticated $U2 "select (respond_assignment('$O1','a2','accepted')).assignee_id")" "$U2"
ok "editor can mark done" "$(as authenticated $U1 "select (respond_assignment('$O1','a1','done')).status")" done
ok "writer cannot reopen a closed assignment" "$(as authenticated $U2 "select respond_assignment('$O1','a1','accepted')" | grep -c 'already closed')" 1
ok "a visitor cannot read assignments" "$(as anon - 'select * from assignments' | grep -c 'permission denied')" 1
ok "a visitor cannot run respond_assignment" "$(as anon - "select respond_assignment('$O1','a1','done')" | grep -c 'permission denied')" 1
ok "visitor cannot read stories.planned_date" "$(as anon - 'select planned_date from stories' | grep -c 'permission denied')" 1
ok "owner can set a planned date" "$(as authenticated $U1 "with u as (update stories set planned_date='2026-12-20' where id='a1' returning 1) select count(*) from u")" 1
ok "people can edit their own bio and byline" "$(as authenticated $U2 "with u as (update profiles set bio='Covers the council', beat='Metro', default_byline='W. Writer' where id='$U2' returning 1) select count(*) from u")" 1
ok "people cannot make themselves platform owner" "$(as authenticated $U2 "update profiles set is_platform_admin=true where id='$U2'" | grep -c 'permission denied')" 1
ok "people cannot unsuspend themselves (still)" "$(as authenticated $U2 "update profiles set suspended=false where id='$U2'" | grep -c 'permission denied')" 1
ok "people cannot edit someone else's profile" "$(as authenticated $U2 "with u as (update profiles set bio='x' where id='$U1' returning 1) select count(*) from u")" 0
ok "an over-long bio is refused" "$(as authenticated $U2 "update profiles set bio=repeat('x',601) where id='$U2'" | grep -c 'violates check')" 1
as authenticated $U1 "select platform_set_outlet('$O1','suspended','test','{}','{}','')" >/dev/null
ok "suspended outlet: assignments are hidden" "$(as authenticated $U1 'select count(*) from assignments')" 0
as authenticated $U1 "select platform_set_outlet('$O1','active',null,'{\"max_stories\":4,\"max_members\":2}','{}','')" >/dev/null
echo "--- index used by public pages"
$P -d m -c "set enable_seqscan=off; explain select id from stories where org_id='$O1' and status='published' and category='Politics' order by pub_date desc" | grep -q stories_public_category; ok "category page query can use its index" $([ $? = 0 ] && echo t || echo f)
runuser -u postgres -- $BIN/pg_ctl -D $D/data stop >/dev/null; [ $FAILS = 0 ] && echo "DB [$MODE] ALL PASSED" || echo "DB [$MODE] $FAILS FAILED"; exit $FAILS
