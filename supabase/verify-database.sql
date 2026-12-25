-- Mediary v1.4.0 — verify a live database against schema.sql. READ-ONLY: it changes nothing.
-- Run in the Supabase SQL Editor. Every row should show ok = true. Anything false names what to fix (usually: run schema.sql again).
with checks(area, what, ok) as (
  -- tables and row-level security
  select 'tables', 'table ' || t || ' exists', to_regclass('public.' || t) is not null
    from unnest(array['profiles','organizations','memberships','invites','stories','story_private','graphics','settings','saved_articles']) t
  union all
  select 'security', 'row-level security ON for ' || t, coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false)
    from unnest(array['profiles','organizations','memberships','invites','stories','story_private','graphics','settings','saved_articles']) t
  -- story columns the app and the public site use
  union all
  select 'columns', 'stories.' || c, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stories' and column_name = c)
    from unnest(array['author_id','author_name','tags','seo_title','seo_description','frontpage_eligible','published_ms','slug','link_mode','status','photo_url','pub_date','category','summary','body','byline','source','url','updated_ms']) c
  union all
  select 'columns', 'story status allows pending/approved/archived', coalesce((select pg_get_constraintdef(oid) like '%archived%' and pg_get_constraintdef(oid) like '%pending%' from pg_constraint where conname = 'stories_status_check' and conrelid = 'public.stories'::regclass), false)
  -- functions
  union all
  select 'functions', 'function ' || f, exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f)
    from unnest(array['is_member','is_org_owner','can_edit','member_role','story_author','is_platform_admin','shares_org','is_member_text','create_organization','set_member_role','remove_member','accept_invite','reserved_outlet_slugs']) f
  union all
  select 'functions', 'create_organization refuses reserved addresses', coalesce((select prosrc like '%reserved_outlet_slugs%' from pg_proc where proname = 'create_organization' and pronamespace = 'public'::regnamespace), false)
  union all
  select 'functions', 'no existing outlet uses a reserved address', not exists (select 1 from public.organizations where slug = any (public.reserved_outlet_slugs()))
  -- policies
  union all
  select 'policies', 'policy "' || p || '" on ' || t, exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = p)
    from (values ('stories','stories read'),('stories','stories insert'),('stories','stories update'),('stories','stories delete'),('story_private','story_private read'),
                 ('settings','settings public brand'),('settings','settings read'),('settings','settings write'),('organizations','orgs public read'),('graphics','graphics read')) v(t, p)
  union all
  select 'policies', 'public story rule only exposes published stories', coalesce((select qual like '%published%' from pg_policies where schemaname = 'public' and tablename = 'stories' and policyname = 'stories read'), false)
  union all
  select 'policies', 'public settings rule only exposes the brand setting', coalesce((select qual like '%brand%' from pg_policies where schemaname = 'public' and tablename = 'settings' and policyname = 'settings public brand'), false)
  -- what signed-in people can reach
  union all
  select 'grants', 'signed-in can read ' || t, has_table_privilege('authenticated', 'public.' || t, 'select')
    from unnest(array['organizations','profiles','memberships','invites','stories','story_private','graphics','settings','saved_articles']) t
  union all
  select 'grants', 'signed-in can write stories, story_private, graphics, settings', has_table_privilege('authenticated', 'public.stories', 'insert') and has_table_privilege('authenticated', 'public.story_private', 'insert')
    and has_table_privilege('authenticated', 'public.graphics', 'insert') and has_table_privilege('authenticated', 'public.settings', 'insert')
  -- what the PUBLIC (anonymous visitors) can reach
  union all
  select 'public', 'visitors CAN read story column ' || c, has_column_privilege('anon', 'public.stories', c, 'select')
    from unnest(array['org_id','id','headline','category','summary','body','photo_url','pub_date','byline','author_name','tags','seo_title','seo_description','published_ms','status','link_mode','slug','url','source','updated_ms']) c
  union all
  select 'public', 'visitors can NOT read story column ' || c, not has_column_privilege('anon', 'public.stories', c, 'select')
    from unnest(array['author_id','updated_by','include_in_pulse']) c
  union all
  select 'public', 'visitors can NOT read ' || t, not has_table_privilege('anon', 'public.' || t, 'select') and not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t and has_column_privilege('anon', 'public.' || t, c.column_name, 'select'))
    from unnest(array['story_private','profiles','memberships','invites','graphics','saved_articles']) t
  union all
  select 'public', 'visitors can NOT read organizations.created_by', not has_column_privilege('anon', 'public.organizations', 'created_by', 'select')
  union all
  select 'public', 'visitors can NOT read settings.updated_by', not has_column_privilege('anon', 'public.settings', 'updated_by', 'select')
  union all
  select 'public', 'visitors can NOT change anything', not exists (select 1 from unnest(array['organizations','stories','settings','story_private','graphics','profiles','memberships','invites','saved_articles']) t
                                                                  where has_table_privilege('anon', 'public.' || t, 'insert') or has_table_privilege('anon', 'public.' || t, 'update') or has_table_privilege('anon', 'public.' || t, 'delete'))
  union all
  select 'graphics', 'graphics accept Graphic Studio designs (kind studio)', coalesce((select pg_get_constraintdef(oid) like '%studio%' from pg_constraint where conrelid = 'public.graphics'::regclass and conname = 'graphics_kind_check'), false)
  union all
  select 'graphics', 'graphics accept Frontpages (kind frontpage)', coalesce((select pg_get_constraintdef(oid) like '%frontpage%' from pg_constraint where conrelid = 'public.graphics'::regclass and conname = 'graphics_kind_check'), false)
  union all
  select 'console', 'organizations.' || c, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'organizations' and column_name = c)
    from unnest(array['status','suspended_reason','limits','features']) c
  union all
  select 'console', 'profiles.' || c, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = c)
    from unnest(array['suspended','last_seen_at']) c
  union all
  select 'console', 'owner table ' || t || ' is private (row-level security on, no access for app users)', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false) and not has_table_privilege('authenticated', 'public.' || t, 'select')
    from unnest(array['platform_notes','platform_audit']) t
  union all
  select 'console', 'function ' || f, exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f)
    from unnest(array['org_active','user_ok','touch_seen','platform_overview','platform_outlets','platform_outlet_members','platform_users','platform_set_outlet','platform_set_user','platform_set_admin','platform_audit_log','enforce_outlet_limit']) f
  union all
  select 'console', 'owner functions are not open to visitors', not has_function_privilege('anon', 'public.platform_overview()', 'execute')
  union all
  select 'console', 'outlet limit triggers installed', (select count(*) from pg_trigger where tgname in ('limit_stories','limit_graphics','limit_members') and not tgisinternal) = 3
  union all
  select 'console', 'at least one platform owner exists', exists (select 1 from public.profiles where is_platform_admin)
  -- 1.9.0 assignments, schedule, profiles
  union all
  select 'assignments', 'table assignments exists with row-level security on', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.assignments')), false)
  union all
  select 'assignments', 'assignments.' || c, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'assignments' and column_name = c)
    from unnest(array['title','brief','category','priority','assignee_id','assignee_name','due_date','status','story_id','editor_note','response_note','created_by','created_ms','updated_ms']) c
  union all
  select 'assignments', 'policy "' || p || '" on assignments', exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'assignments' and policyname = p)
    from unnest(array['assignments read','assignments insert','assignments update','assignments delete']) p
  union all
  select 'assignments', 'function ' || f, exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f) from unnest(array['respond_assignment','assignment_check']) f
  union all
  select 'assignments', 'signed-in people can use assignments', has_table_privilege('authenticated', 'public.assignments', 'select') and has_table_privilege('authenticated', 'public.assignments', 'insert')
  union all
  select 'assignments', 'visitors can NOT reach assignments', not has_table_privilege('anon', 'public.assignments', 'select') and not has_table_privilege('anon', 'public.assignments', 'insert')
  union all
  select 'assignments', 'visitors can NOT run respond_assignment', not has_function_privilege('anon', 'public.respond_assignment(uuid, text, text, text, text)', 'execute')
  union all
  select 'schedule', 'stories.planned_date exists', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stories' and column_name = 'planned_date')
  union all
  select 'schedule', 'visitors can NOT read stories.planned_date', not has_column_privilege('anon', 'public.stories', 'planned_date', 'select')
  union all
  select 'profile', 'profiles.' || c, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = c) from unnest(array['bio','beat','default_byline']) c
  union all
  select 'profile', 'people can edit their own profile text but not is_platform_admin or suspended', has_column_privilege('authenticated', 'public.profiles', 'bio', 'update') and not has_column_privilege('authenticated', 'public.profiles', 'is_platform_admin', 'update') and not has_column_privilege('authenticated', 'public.profiles', 'suspended', 'update')
  -- 1.10.0 plans and limits
  union all
  select 'plans', 'table ' || t || ' exists with row-level security on and no visitor access', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false) and not has_table_privilege('anon', 'public.' || t, 'select')
    from unnest(array['plans','subscriptions','account_overrides','export_log','platform_config']) t
  union all
  select 'plans', 'people cannot read or write the private tables directly', not has_table_privilege('authenticated', 'public.account_overrides', 'select') and not has_table_privilege('authenticated', 'public.export_log', 'insert') and not has_table_privilege('authenticated', 'public.subscriptions', 'insert')
  union all
  select 'plans', 'plan ' || p || ' exists', exists (select 1 from public.plans where id = p) from unnest(array['free','starter','pro','founding']) p
  union all
  select 'plans', 'every outlet has an owner account', not exists (select 1 from public.organizations where owner_id is null)
  union all
  select 'plans', 'stories.created_at and graphics.created_at exist', (select count(*) from information_schema.columns where table_schema = 'public' and column_name = 'created_at' and table_name in ('stories','graphics')) = 2
  union all
  select 'plans', 'function ' || f || ' exists', to_regproc('public.' || f) is not null
    from unnest(array['my_entitlements','org_entitlements','record_export','template_allowed','platform_plans','platform_save_plan','platform_accounts','platform_set_account','platform_usage','platform_storage']) f
  union all
  select 'plans', 'trigger ' || t || ' is installed', exists (select 1 from pg_trigger where tgname = t and not tgisinternal)
    from unnest(array['limit_contributors_members','limit_contributors_invites','collab_members','collab_invites','story_quota','graphic_rules','assignments_feature','brand_kit_rule']) t
  union all
  select 'plans', 'photo uploads are checked against the outlet storage allowance', exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'photos members insert' and (with_check like '%media_registered%' or with_check like '%storage_ok%'))  -- 1.11.0 moved the allowance check into request_upload(); the policy only accepts files registered through it
  -- 1.11.0 storage service
  union all
  select 'storage', 'table ' || t || ' exists with row-level security on and no visitor access', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false) and not has_table_privilege('anon', 'public.' || t, 'select') and not has_table_privilege('authenticated', 'public.' || t, 'select')
    from unnest(array['media_files','media_errors']) t
  union all
  select 'storage', 'function ' || f || ' exists', to_regproc('public.' || f) is not null
    from unnest(array['request_upload','confirm_upload','media_registered','platform_media_to_move','platform_media_mark_moved','platform_media_rewrite_urls','platform_media_orphans','platform_media_delete','platform_media_legacy','media_for_signing']) f
  union all
  select 'storage', 'every stored photo has a file record (run this file again if not)', not exists (select 1 from storage.objects so join public.organizations o on o.id::text = split_part(so.name, '/', 1) where so.bucket_id = 'photos' and not exists (select 1 from public.media_files m where m.provider in ('supabase') and m.path = so.name) and not exists (select 1 from public.media_files m where m.legacy_path = so.name))
  union all
  select 'storage', 'photo uploads must be registered first', exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'photos members insert' and with_check like '%media_registered%')
  -- 1.12.0 billing
  union all
  select 'billing', 'table ' || t || ' exists with row-level security on and no visitor access', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false) and not has_table_privilege('anon', 'public.' || t, 'select')
    from unnest(array['payments','billing_events','billing_secrets']) t
  union all
  select 'billing', 'people can read their own payments but cannot write them, and cannot read the secret or the event log', has_table_privilege('authenticated', 'public.payments', 'select') and not has_table_privilege('authenticated', 'public.payments', 'insert') and not has_table_privilege('authenticated', 'public.payments', 'update')
    and not has_table_privilege('authenticated', 'public.billing_secrets', 'select') and not has_table_privilege('authenticated', 'public.billing_events', 'select')
  union all
  select 'billing', 'payments are readable only by their own account', exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'payments' and policyname = 'payments read own')
  union all
  select 'billing', 'subscriptions.' || c, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'subscriptions' and column_name = c) from unnest(array['pending_plan_id','pending_cycle','cancelled_at','last_payment_id']) c
  union all
  select 'billing', 'function ' || f || ' exists', to_regproc('public.' || f) is not null
    from unnest(array['my_billing','billing_start_checkout','billing_cancel','billing_resume','billing_confirm_payment','billing_secret_ok','billing_price','platform_payments']) f
  union all
  select 'billing', 'only the payment server path can confirm a payment: visitors may call it (it needs the secret) but cannot call the account functions', has_function_privilege('anon', 'public.billing_confirm_payment(text,text,bigint,text,text,text,timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.my_billing()', 'execute') and not has_function_privilege('anon', 'public.billing_start_checkout(text,text,boolean,text)', 'execute') and not has_function_privilege('anon', 'public.billing_secret_ok(text)', 'execute')
  -- notifications (1.13.0)
  union all
  select 'notifications', 'table ' || t || ' exists with row security on', to_regclass('public.' || t) is not null and coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false)
    from unnest(array['notifications','notification_prefs']) t
  union all
  select 'notifications', 'function ' || f || ' exists', to_regproc('public.' || f) is not null
    from unnest(array['notify','my_notifications','mark_notifications_read','set_notification_prefs','notifications_sweep','notifications_claim_email','notifications_email_result','export_my_data','delete_my_account','public_plans','platform_email_status']) f
  union all
  select 'notifications', 'people cannot read the notifications table directly', not has_table_privilege('authenticated', 'public.notifications', 'select') and not has_table_privilege('anon', 'public.notifications', 'select')
  union all
  select 'notifications', 'visitors can read the public pricing feed but not the inbox or account tools', has_function_privilege('anon', 'public.public_plans()', 'execute')
    and not has_function_privilege('anon', 'public.my_notifications(integer)', 'execute') and not has_function_privilege('anon', 'public.delete_my_account()', 'execute')
  -- money rules (1.14.0)
  union all
  select 'autorenew', 'function ' || f || ' exists', to_regproc('public.' || f) is not null
    from unnest(array['billing_quote','billing_credit','billing_quote_calc','billing_min_charge','billing_set_auto_renew','billing_remove_method','billing_save_method','billing_due_charges','billing_charge_failed','billing_retired_methods','billing_retired_done','billing_pending_auto']) f
  union all
  select 'autorenew', 'table ' || t || ' exists with row security on and no direct access for people', to_regclass('public.' || t) is not null and coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false)
    and not has_table_privilege('authenticated', 'public.' || t, 'select') and not has_table_privilege('anon', 'public.' || t, 'select')
    from unnest(array['payment_methods','payment_methods_retired']) t
  union all
  select 'autorenew', 'the card queue functions are closed to people unless they hold the secret (they check it themselves)', has_function_privilege('authenticated', 'public.billing_due_charges(text,integer)', 'execute') and not has_function_privilege('public', 'public.billing_due_charges(text,integer)', 'execute')
  union all
  select 'autorenew', 'people can switch auto-renew and remove their card; visitors cannot', has_function_privilege('authenticated', 'public.billing_set_auto_renew(boolean)', 'execute') and not has_function_privilege('anon', 'public.billing_set_auto_renew(boolean)', 'execute') and not has_function_privilege('anon', 'public.billing_remove_method()', 'execute')
  -- 1.15.0 founding partners
  union all
  select 'founding', 'table ' || t || ' exists with row-level security on and no direct access for people', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false)
      and not has_table_privilege('authenticated', 'public.' || t, 'select') and not has_table_privilege('anon', 'public.' || t, 'select')
    from unnest(array['founding_programme','partner_applications','partner_enrolments','partner_discounts','partner_referrals','partner_rewards','partner_feedback','partner_feedback_replies','partner_notes']) t
  union all
  select 'founding', 'the programme settings row exists', exists (select 1 from public.founding_programme where id = 1)
  union all
  select 'founding', 'one enrolment per account and one reward per referral are enforced', exists (select 1 from pg_indexes where tablename = 'partner_enrolments' and indexdef ilike '%unique%(account_id)%') and exists (select 1 from pg_indexes where tablename = 'partner_rewards' and indexdef ilike '%unique%(referral_id)%') and exists (select 1 from pg_indexes where tablename = 'partner_referrals' and indexdef ilike '%unique%(referred_account)%')
  union all
  select 'founding', 'a verified payment records discounts and qualifies referrals (trigger on payments)', exists (select 1 from pg_trigger where tgname = 'payments_founding' and not tgisinternal)
  union all
  select 'founding', 'visitors can read the public programme and footer; only owners can change them', has_function_privilege('anon', 'public.founding_public()', 'execute') and has_function_privilege('anon', 'public.app_attribution()', 'execute') and not has_function_privilege('anon', 'public.attribution_save(boolean, text, text)', 'execute') and not has_function_privilege('anon', 'public.founding_admin_save(jsonb)', 'execute')
  union all
  select 'founding', 'people cannot call the internal discount functions', not has_function_privilege('authenticated', 'public.founding_price_calc(uuid, public.plans, text, bigint, timestamptz)', 'execute') and not has_function_privilege('authenticated', 'public.founding_enrol_internal(uuid, uuid, uuid, uuid)', 'execute') and not has_function_privilege('authenticated', 'public.billing_quote_calc(uuid, text, text, text)', 'execute')
  union all
  select 'founding', 'the daily founding sweep is secret-guarded', pg_get_functiondef('public.founding_sweep(text)'::regprocedure) ilike '%billing_secret_ok%'
  union all
  select 'founding', 'payments record the original price and discounts', (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'payments' and column_name in ('list_kobo','founding_kobo','reward_kobo','reward_use')) = 4
  -- 1.16.0 trials and promo codes
  union all
  select 'offers', 'table ' || t || ' exists with row-level security on and no direct access for people', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), false)
    and not has_table_privilege('authenticated', 'public.' || t, 'select') and not has_table_privilege('anon', 'public.' || t, 'select')
    from unnest(array['account_trials','promo_codes','promo_redemptions']) t
  union all
  select 'offers', 'a trial is once per account (the account is the primary key)', exists (select 1 from pg_index i where i.indrelid = 'public.account_trials'::regclass and i.indisprimary)
  union all
  select 'offers', 'a subscription can have source trial', pg_get_constraintdef((select oid from pg_constraint where conname = 'subscriptions_source_check' and conrelid = 'public.subscriptions'::regclass)) like '%trial%'
  union all
  select 'offers', 'promo code names are unique ignoring case', to_regclass('public.promo_codes_code_uq') is not null
  union all
  select 'offers', 'a payment can be recorded against a code only once per account', exists (select 1 from pg_constraint where conrelid = 'public.promo_redemptions'::regclass and contype = 'u' and pg_get_constraintdef(oid) like '%promo_id, account_id%')
  union all
  select 'offers', 'people can start a trial and see offers; only the owner functions manage them',
    has_function_privilege('authenticated', 'public.trial_start()', 'execute') and not has_function_privilege('anon', 'public.trial_start()', 'execute')
    and not has_function_privilege('authenticated', 'public.promo_check(uuid, text, public.plans, text, bigint)', 'execute') and not has_function_privilege('authenticated', 'public.trial_eligible(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.promo_admin_save(jsonb)', 'execute') and not has_function_privilege('anon', 'public.promo_admin_save(jsonb)', 'execute')
  union all
  select 'offers', 'the trial and renewal reminder jobs are guarded by the shared secret and not open to the public', not has_function_privilege('public', 'public.trial_sweep(text)', 'execute') and has_function_privilege('anon', 'public.trial_sweep(text)', 'execute')
  union all
  select 'offers', 'the payment trigger that records codes exists', exists (select 1 from pg_trigger where tgname = 'payments_offers' and not tgisinternal)
  -- 1.17.0 bank transfers recorded by hand
  union all
  select 'transfers', 'the same bank reference cannot be recorded twice', to_regclass('public.payments_manual_ref_uq') is not null
  union all
  select 'transfers', 'only signed-in people can call the transfer functions, and each one checks for the owner itself',
    has_function_privilege('authenticated', 'public.payment_manual_record(uuid, text, text, bigint, text, timestamptz, text, text)', 'execute') and not has_function_privilege('anon', 'public.payment_manual_record(uuid, text, text, bigint, text, timestamptz, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.payment_review_resolve(uuid, boolean, text)', 'execute') and not has_function_privilege('anon', 'public.payment_review_resolve(uuid, boolean, text)', 'execute')
    and has_function_privilege('authenticated', 'public.payment_manual_quote(uuid, text, text)', 'execute') and not has_function_privilege('anon', 'public.payment_manual_quote(uuid, text, text)', 'execute')
  -- 1.18.0 scheduled publishing
  union all
  select 'schedule', 'stories have a publish time that visitors cannot read', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stories' and column_name = 'publish_at') and not has_column_privilege('anon', 'public.stories', 'publish_at', 'select')
  union all
  select 'schedule', 'the schedule guard trigger exists', exists (select 1 from pg_trigger where tgname = 'stories_schedule' and not tgisinternal)
  union all
  select 'schedule', 'anyone may ask for due stories to be published, but the guard function is private', has_function_privilege('anon', 'public.publish_due_stories()', 'execute') and not has_function_privilege('authenticated', 'public.trg_story_schedule()', 'execute')
  -- 1.19.0 paging
  union all
  select 'paging', 'console page functions exist and only signed-in people may run them', (select count(*) from unnest(array['platform_outlet_one(uuid)','platform_outlets_page(text,text,text,integer,integer)','platform_users_page(text,text,integer,integer)','platform_accounts_page(text,integer,integer)','platform_payments_page(text,text,integer,integer)','platform_audit_page(text,integer,integer)','platform_overview_lists()']) f where has_function_privilege('authenticated', 'public.' || f, 'execute') and not has_function_privilege('anon', 'public.' || f, 'execute')) = 7
  union all
  select 'paging', 'the internal outlet helper is private', to_regprocedure('public.platform_outlet_row(uuid)') is not null and not has_function_privilege('authenticated', 'public.platform_outlet_row(uuid)', 'execute') and not has_function_privilege('anon', 'public.platform_outlet_row(uuid)', 'execute')
  -- 1.21.0 support and visit counts
  union all
  select 'support', 'support tables are private (no direct access for visitors or signed-in users)', not has_table_privilege('anon', 'public.support_tickets', 'select') and not has_table_privilege('authenticated', 'public.support_tickets', 'select') and not has_table_privilege('anon', 'public.site_stats', 'select') and not has_table_privilege('authenticated', 'public.site_stats', 'select') and (select relrowsecurity from pg_class where oid = 'public.support_tickets'::regclass) and (select relrowsecurity from pg_class where oid = 'public.site_stats'::regclass)
  union all
  select 'support', 'support functions: signed-in only; counters and contact details open to visitors', has_function_privilege('authenticated', 'public.support_submit(text,text,text,uuid)', 'execute') and not has_function_privilege('anon', 'public.support_submit(text,text,text,uuid)', 'execute') and not has_function_privilege('anon', 'public.platform_support_page(text,text,integer,integer)', 'execute') and not has_function_privilege('anon', 'public.platform_funnel(integer)', 'execute') and has_function_privilege('anon', 'public.track(text)', 'execute') and has_function_privilege('anon', 'public.support_public()', 'execute')
  -- 1.22.0 hardening
  union all
  select 'hardening', 'the request-limit table is private', not has_table_privilege('anon', 'public.rate_hits', 'select') and not has_table_privilege('authenticated', 'public.rate_hits', 'select') and not has_table_privilege('authenticated', 'public.rate_hits', 'insert')
  union all
  select 'hardening', 'limit and export functions: signed-in only; the daily health summary needs the shared secret', has_function_privilege('authenticated', 'public.rate_limit_me(text,int,int)', 'execute') and not has_function_privilege('anon', 'public.rate_limit_me(text,int,int)', 'execute')
    and has_function_privilege('authenticated', 'public.outlet_export(uuid)', 'execute') and not has_function_privilege('anon', 'public.outlet_export(uuid)', 'execute')
    and to_regprocedure('public.ops_digest(text)') is not null
  -- 1.22.1 rights an auto-granting project must not keep
  union all
  select 'hardening', 'people cannot write the audit log or run internal helpers', not has_function_privilege('authenticated', 'public.platform_log(text,text,text,text,jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.assert_platform_admin()', 'execute')
  union all
  select 'hardening', 'people cannot write team, plan or subscription tables directly', not has_table_privilege('authenticated', 'public.memberships', 'insert') and not has_table_privilege('authenticated', 'public.memberships', 'update') and not has_table_privilege('authenticated', 'public.subscriptions', 'update') and not has_table_privilege('authenticated', 'public.plans', 'update')
  -- 1.25.0 drafts and templates
  union all
  select '1.25.0', 'drafts and templates table with row security', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.creative_items')), false)
  union all
  select '1.25.0', 'drafts and templates rules', (select count(*) from pg_policies where schemaname = 'public' and tablename = 'creative_items') = 4
  union all
  select '1.25.0', 'signed-out visitors cannot touch drafts and templates', not has_table_privilege('anon', 'public.creative_items', 'select') and not has_table_privilege('anon', 'public.creative_items', 'insert')
  union all
  select '1.25.0', 'template files are protected from clean-up and exported', pg_get_functiondef('public.platform_media_orphans()'::regprocedure) like '%creative_items%' and pg_get_functiondef('public.outlet_export(uuid)'::regprocedure) like '%creative_items%'
  -- 1.26.0 meme library
  union all
  select '1.26.0', 'meme library tables are closed to direct access', coalesce((select bool_and(c.relrowsecurity) and count(*) = 2 from pg_class c where c.oid in (to_regclass('public.meme_categories'), to_regclass('public.library_templates'))), false)
    and not has_table_privilege('authenticated', 'public.library_templates', 'select') and not has_table_privilege('anon', 'public.library_templates', 'select')
  union all
  select '1.26.0', 'meme library functions, none open to signed-out visitors', (select count(*) = 8 and not bool_or(has_function_privilege('anon', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('meme_library','meme_template_use','platform_library','platform_library_get','platform_library_save','platform_library_set','platform_library_delete','platform_meme_category'))
  -- 1.28.0 feature switches
  union all
  select '1.28.0', 'owner functions for switches and video length, none open to signed-out visitors', (select count(*) = 3 and not bool_or(has_function_privilege('anon', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('platform_features','platform_set_feature','platform_set_video_limit'))
  union all
  select '1.28.0', 'exports respect switched-off features', (select prosrc like '%features_off%' from pg_proc where oid = to_regprocedure('public.record_export(uuid,text,text,integer)'))
  -- 1.30.0 private video and the render queue
  union all
  select '1.30.0', 'video tables are locked', (select count(*) = 2 and bool_and(c.relrowsecurity) and not bool_or(has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select')) from pg_class c where c.oid in (to_regclass('public.video_files'), to_regclass('public.render_jobs')))
  union all
  select '1.30.0', 'only the database owner can set the render secret', not has_function_privilege('authenticated', 'public.set_render_secret(text)', 'execute') and not has_function_privilege('anon', 'public.set_render_secret(text)', 'execute')
  union all
  select '1.30.0', 'render worker functions check the secret', (select count(*) = 7 and bool_and(prosrc like '%render_auth%') from pg_proc where pronamespace = 'public'::regnamespace and proname in ('render_claim','render_progress','render_output','render_finish','render_fail','video_purge_list','video_purged'))
  -- 1.31.0 Video Studio
  union all
  select '1.31.0', 'Video Studio can be switched off', 'video' = any (public.feature_keys()) and (select prosrc like '%features_off%' from pg_proc where oid = to_regprocedure('public.video_upload_request(uuid,text,text,bigint)'))
  union all
  select '1.31.0', 'removing videos is for signed-in members; graphics are tidied up', not has_function_privilege('anon', 'public.render_remove(uuid)', 'execute') and exists (select 1 from pg_trigger where tgname = 'render_tidy')
  -- 1.32.0 video memes
  union all
  select '1.32.0', 'video memes follow the Meme Studio switch', exists (select 1 from pg_trigger where tgname = 'render_meme_allowed')
  -- 1.37.0 Report this story
  union all
  select '1.37.0', 'story reports are locked and reached only by functions', (select relrowsecurity from pg_class where oid = to_regclass('public.story_reports')) and not has_table_privilege('anon', 'public.story_reports', 'select') and not has_table_privilege('authenticated', 'public.story_reports', 'select')
  union all
  select '1.37.0', 'readers can report, only signed-in people can read reports', has_function_privilege('anon', 'public.report_story(text,text,text,text,text)', 'execute') and not has_function_privilege('anon', 'public.story_reports_list(uuid)', 'execute')
  -- 1.38.0 occasions and birthdays
  union all
  select '1.38.0', 'occasion and birthday tables are locked', (select count(*) = 3 and bool_and(c.relrowsecurity) and not bool_or(has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select')) from pg_class c where c.oid in (to_regclass('public.platform_occasions'), to_regclass('public.birthdays'), to_regclass('public.birthday_wishes')))
  union all
  select '1.38.0', 'only the server and the app can send greetings', not has_function_privilege('authenticated', 'public.announce(uuid,text,text,text,text,boolean)', 'execute') and not has_function_privilege('authenticated', 'public.birthday_give(uuid,text,text,boolean)', 'execute') and not has_function_privilege('anon', 'public.platform_occasion_save(jsonb)', 'execute') and (select prosrc like '%assert_platform_admin%' from pg_proc where oid = to_regprocedure('public.platform_occasion_save(jsonb)'))
  -- indexes and photo storage
  union all
  select 'indexes', 'index ' || i, to_regclass('public.' || i) is not null from unnest(array['stories_org_status_date','stories_public_category','stories_public_slug']) i
  union all
  select 'storage', 'photo bucket exists and is public', coalesce((select public from storage.buckets where id = 'photos'), false)
)
select area, what, ok from checks order by ok, area, what;
