#!/bin/bash
# The path a live owner follows: a v1.3.2 database, then every migration in order, then verify-database.sql and every self-test.
# Real local PostgreSQL 16 with Supabase's auth/storage schemas stubbed. Needs root (uses the postgres OS user).
HERE="$(cd "$(dirname "$0")/.." && pwd)"; D=/tmp/mediary-pg-upgrade; PORT=54997; BIN=/usr/lib/postgresql/16/bin
pkill -f "postgres.*$D" 2>/dev/null; rm -rf $D; mkdir -p $D; chown postgres $D
runuser -u postgres -- $BIN/initdb -D $D/data -A trust >/dev/null && runuser -u postgres -- $BIN/pg_ctl -D $D/data -o "-p $PORT -k $D" -l $D/log -w start >/dev/null || { echo "cannot start postgres"; exit 2; }
trap 'runuser -u postgres -- $BIN/pg_ctl -D $D/data stop >/dev/null' EXIT
P="psql -h $D -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"; FAILS=0
fail(){ echo "FAIL $1"; FAILS=$((FAILS+1)); }
$P -c "create database m" >/dev/null
$P -d m >/dev/null <<'SQL'
create role anon nologin; create role authenticated nologin;
grant usage on schema public to anon, authenticated;
create schema auth; create schema storage; grant usage on schema auth to anon, authenticated;
create table auth.users(instance_id uuid, aud text, role text, id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email', current_setting('request.jwt.claim.email', true)) $$;
create table storage.buckets(id text primary key, name text, public boolean);
create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
alter table storage.objects enable row level security;
create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n, '/') $$;
SQL
$P -d m -f $HERE/tests/fixtures/schema-v1.3.2.sql >/dev/null 2>$D/err || { cat $D/err; exit 2; }
$P -d m >/dev/null <<'SQL'
insert into auth.users(id,email) values ('11111111-1111-1111-1111-111111111111','owner@pp.test');
select public.is_platform_admin();
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111'; set role authenticated;
select public.create_organization('PulsePoint Media','pulsepoint');
SQL
N=0
for f in $(ls $HERE/supabase/migrate-*.sql | sed 's/.*migrate-1\.\([0-9]*\)-.*/\1 &/' | sort -n | awk '$1>=3{print $2}'); do
  N=$((N+1)); $P -d m -f $f >/dev/null 2>$D/err || fail "$(basename $f): $(grep -m1 ERROR $D/err)"
done
echo "$N migrations applied"
# the owner makes themself platform owner once, in the SQL editor
$P -d m -c "update profiles set is_platform_admin = true where id = '11111111-1111-1111-1111-111111111111'" >/dev/null
ROWS=$($P -d m -F'|' -f $HERE/supabase/verify-database.sql); BAD=$(echo "$ROWS" | grep '|f$')
[ -n "$BAD" ] && fail "verify-database.sql: $BAD" || echo "PASS verify-database.sql ($(echo "$ROWS" | grep -c .) checks)"
for f in $HERE/supabase/*-selftest.sql; do
  $P -d m -f $f >$D/out 2>&1; rc=$?
  n=$(grep -c PASS $D/out); bad=$(grep -E 'FAIL|ERROR' $D/out | head -3)
  [ $rc = 0 ] && [ -z "$bad" ] && echo "PASS $(basename $f) ($n)" || fail "$(basename $f): $bad"
done
[ $FAILS = 0 ] && echo "UPGRADE ALL PASSED" || echo "UPGRADE $FAILS FAILED"; exit $FAILS
