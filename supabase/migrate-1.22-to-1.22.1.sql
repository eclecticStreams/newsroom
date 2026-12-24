-- Mediary 1.22.0 -> 1.22.1. Run in the Supabase SQL Editor, then verify-database.sql.
-- 1.22.1: projects that auto-grant new objects to API roles kept rights the app never uses (safe to run again)
revoke all on public.account_overrides, public.export_log, public.platform_config from authenticated;
revoke insert, update, delete on public.plans, public.subscriptions from authenticated;
revoke update on public.invites from authenticated;
revoke insert, update, delete on public.memberships from authenticated;
revoke insert, delete on public.organizations, public.profiles from authenticated;
revoke execute on function public.platform_log(text, text, text, text, jsonb), public.assert_platform_admin(), public.assignment_check() from public, anon, authenticated;
