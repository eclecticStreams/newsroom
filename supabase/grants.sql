-- Mediary v1.4.0: table privileges only (also the last section of schema.sql). Safe to re-run.
-- ---------- table privileges (needed on projects that do not auto-grant new tables to the API roles) ----------
-- Row-level security still decides WHICH rows each person can touch; these grants only let the roles reach the tables at all.
grant usage on schema public to anon, authenticated;

-- v1.4: the anonymous role (public website visitors) gets column-level access only. Row-level security still limits it to
-- published stories and the brand setting; these grants additionally hide account ids and internal fields.
-- Start from nothing for visitors (some projects hand every new table to anon automatically), then grant back only what the public site reads.
revoke all on all tables in schema public from anon;
grant select on public.organizations to authenticated;
grant select (id, name, slug, created_at) on public.organizations to anon;
grant update (name) on public.organizations to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select on public.memberships to authenticated;
grant select, insert, delete on public.invites to authenticated;

grant select on public.stories to authenticated;
grant select (org_id, id, headline, category, summary, body, photo_url, pub_date, source, url, byline, author_name, tags, seo_title, seo_description,
              frontpage_eligible, published_ms, status, link_mode, slug, created_ms, updated_ms) on public.stories to anon;
grant insert, update, delete on public.stories to authenticated;
grant select, insert, update, delete on public.story_private to authenticated;
grant select, insert, update, delete on public.graphics to authenticated;
grant select on public.settings to authenticated;
grant select (org_id, key, value, updated_ms) on public.settings to anon;
grant insert, update, delete on public.settings to authenticated;
grant select, insert, update, delete on public.saved_articles to authenticated;

grant execute on function public.is_member(uuid), public.is_org_owner(uuid), public.can_edit(uuid), public.member_role(uuid),
  public.story_author(uuid, text), public.is_platform_admin(), public.shares_org(uuid), public.is_member_text(text) to anon, authenticated;
grant execute on function public.org_active(uuid), public.user_ok() to anon, authenticated;
grant select (status) on public.organizations to anon;

-- v1.9.0
revoke update on public.profiles from authenticated;
grant update (display_name, bio, beat, default_byline) on public.profiles to authenticated;
revoke all on public.assignments from anon;
grant select, insert, update, delete on public.assignments to authenticated;
grant execute on function public.respond_assignment(uuid, text, text, text, text) to authenticated;

-- v1.10.0
revoke all on public.plans, public.subscriptions, public.account_overrides, public.export_log, public.platform_config from anon;
revoke all on public.account_overrides, public.export_log, public.platform_config from authenticated;
grant select on public.plans, public.subscriptions to authenticated;
revoke all on sequence public.export_log_id_seq from anon, authenticated;
revoke all on function public.obj(jsonb), public.norm_limits(jsonb), public.month_start(), public.account_plan_id(uuid), public.account_effective(uuid), public.org_effective(uuid),
  public.org_limit(uuid, text), public.org_feature_on(uuid, text), public.org_feature_text(uuid, text), public.org_storage_bytes(uuid), public.org_usage(uuid),
  public.plan_raise(text, text), public.template_allowed(uuid, text, text), public.brand_norm(jsonb, jsonb),
  public.enforce_contributor_limit(), public.enforce_collaboration(), public.enforce_story_quota(), public.enforce_graphic_rules(), public.enforce_assignments_feature(), public.enforce_brand_kit() from public, anon, authenticated;
revoke all on function public.storage_ok(text), public.record_export(uuid, text, text, int), public.org_entitlements(uuid), public.my_entitlements(), public.create_organization(text, text),
  public.platform_plans(), public.platform_save_plan(jsonb, text), public.platform_accounts(), public.platform_set_account(uuid, text, text, text, timestamptz, int, jsonb, jsonb, text),
  public.platform_usage(), public.platform_storage(), public.platform_set_config(text, jsonb, text), public.platform_outlets() from public, anon;
grant execute on function public.storage_ok(text), public.record_export(uuid, text, text, int), public.org_entitlements(uuid), public.my_entitlements(), public.create_organization(text, text),
  public.platform_plans(), public.platform_save_plan(jsonb, text), public.platform_accounts(), public.platform_set_account(uuid, text, text, text, timestamptz, int, jsonb, jsonb, text),
  public.platform_usage(), public.platform_storage(), public.platform_set_config(text, jsonb, text), public.platform_outlets() to authenticated;


-- v1.11.0
revoke all on public.media_files, public.media_errors from anon, authenticated;
revoke all on sequence public.media_errors_id_seq from anon, authenticated;
revoke all on function public.media_cfg(text), public.media_base(text), public.org_storage_bytes(uuid), public.enforce_brand_kit() from public, anon, authenticated;
revoke all on function public.media_registered(text), public.request_upload(uuid, text, text, text, bigint, text), public.confirm_upload(uuid), public.log_media_error(uuid, text, text),
  public.platform_set_config(text, jsonb, text), public.platform_media_to_move(int), public.platform_media_mark_moved(uuid[]), public.platform_media_rewrite_urls(text, text),
  public.platform_media_legacy(int), public.platform_media_legacy_done(uuid[]), public.platform_media_orphans(), public.platform_media_delete(uuid[], text), public.platform_storage() from public, anon;
grant execute on function public.media_registered(text), public.request_upload(uuid, text, text, text, bigint, text), public.confirm_upload(uuid), public.log_media_error(uuid, text, text),
  public.platform_set_config(text, jsonb, text), public.platform_media_to_move(int), public.platform_media_mark_moved(uuid[]), public.platform_media_rewrite_urls(text, text),
  public.platform_media_legacy(int), public.platform_media_legacy_done(uuid[]), public.platform_media_orphans(), public.platform_media_delete(uuid[], text), public.platform_storage() to authenticated;
insert into public.platform_config (key, value) values ('media_provider', '"supabase"') on conflict (key) do nothing;
insert into public.platform_config (key, value) values ('media_public_base', '""') on conflict (key) do nothing;

-- v1.11.0 (upload service)
revoke all on function public.media_for_signing(uuid) from public, anon;
grant execute on function public.media_for_signing(uuid) to authenticated;

-- v1.12.0
revoke all on public.payments, public.billing_events, public.billing_secrets from anon;
revoke all on public.billing_events, public.billing_secrets from authenticated;
revoke insert, update, delete on public.payments from authenticated;
grant select on public.payments to authenticated;
revoke all on sequence public.receipt_seq from anon, authenticated;
revoke all on sequence public.billing_events_id_seq from anon, authenticated;
revoke all on function public.billing_price(public.plans, text), public.billing_sub_status(public.subscriptions), public.billing_secret_ok(text), public.account_plan_id(uuid) from public, anon, authenticated;
revoke all on function public.my_billing(), public.billing_start_checkout(text, text, boolean, text), public.billing_cancel(), public.billing_resume(), public.platform_payments(int) from public, anon;
grant execute on function public.my_billing(), public.billing_start_checkout(text, text, boolean, text), public.billing_cancel(), public.billing_resume(), public.platform_payments(int) to authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) to anon, authenticated;   -- guarded by the shared secret

-- v1.13.0
revoke all on public.notifications, public.notification_prefs from anon, authenticated;
revoke all on function public.notify(uuid, text, text, text, text, text, text), public.notify_admins(text, text, text, text, text), public.trg_assignment_notify(), public.trg_profile_welcome() from public, anon, authenticated;
revoke all on function public.my_notifications(int), public.mark_notifications_read(uuid[]), public.set_notification_prefs(boolean, boolean), public.export_my_data(), public.delete_my_account(), public.platform_email_status() from public, anon;
grant execute on function public.my_notifications(int), public.mark_notifications_read(uuid[]), public.set_notification_prefs(boolean, boolean), public.export_my_data(), public.delete_my_account(), public.platform_email_status() to authenticated;
revoke all on function public.notifications_sweep(text), public.notifications_claim_email(text, int, int), public.notifications_email_result(text, uuid, boolean, text) from public;
grant execute on function public.notifications_sweep(text), public.notifications_claim_email(text, int, int), public.notifications_email_result(text, uuid, boolean, text) to anon, authenticated;   -- guarded by the shared secret
revoke all on function public.public_plans() from public;
grant execute on function public.public_plans() to anon, authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) to anon, authenticated;


-- 1.14.0


-- ---------- 7. privileges ----------
revoke all on function public.billing_min_charge(), public.billing_credit(uuid), public.billing_quote_calc(uuid, text, text, text), public.trg_method_retire() from public, anon, authenticated;
revoke all on function public.billing_quote(text, text, text), public.billing_start_checkout(text, text, boolean, text), public.my_billing(), public.billing_set_auto_renew(boolean), public.billing_remove_method() from public, anon;
grant execute on function public.billing_quote(text, text, text), public.billing_start_checkout(text, text, boolean, text), public.my_billing(), public.billing_set_auto_renew(boolean), public.billing_remove_method() to authenticated;
revoke all on function public.billing_save_method(text, text, text, text, boolean, text, text, text, text, text), public.billing_due_charges(text, int), public.billing_charge_failed(text, text, text), public.billing_retired_methods(text), public.billing_retired_done(text, uuid), public.billing_pending_auto(text) from public;
grant execute on function public.billing_save_method(text, text, text, text, boolean, text, text, text, text, text), public.billing_due_charges(text, int), public.billing_charge_failed(text, text, text), public.billing_retired_methods(text), public.billing_retired_done(text, uuid), public.billing_pending_auto(text) to anon, authenticated;   -- guarded by the shared secret
revoke all on public.payment_methods, public.payment_methods_retired from anon, authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz), public.notifications_sweep(text) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz), public.notifications_sweep(text) to anon, authenticated;

-- ---------- 11. privileges ----------
revoke all on function public.founding_slots_used(), public.mask_email(text), public.founding_eligible(uuid), public.founding_price_calc(uuid, public.plans, text, bigint, timestamptz),
  public.trg_payment_founding(), public.founding_enrol_internal(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.billing_quote_calc(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.billing_start_checkout(text, text, boolean, text), public.my_billing() from public, anon;
grant execute on function public.billing_start_checkout(text, text, boolean, text), public.my_billing() to authenticated;
revoke all on function public.billing_due_charges(text, int) from public;
grant execute on function public.billing_due_charges(text, int) to anon, authenticated;     -- guarded by the shared secret
revoke all on function public.founding_public(), public.app_attribution() from public;
grant execute on function public.founding_public(), public.app_attribution() to anon, authenticated;
revoke all on function public.founding_my(), public.founding_apply(uuid, text, text, text, boolean), public.founding_feedback_submit(text, text, text), public.founding_my_feedback(), public.referral_attach(text) from public, anon;
grant execute on function public.founding_my(), public.founding_apply(uuid, text, text, text, boolean), public.founding_feedback_submit(text, text, text), public.founding_my_feedback(), public.referral_attach(text) to authenticated;
revoke all on function public.founding_admin_overview(), public.founding_admin_save(jsonb), public.founding_admin_partners(), public.founding_admin_candidates(), public.founding_admin_decide(uuid, boolean, text),
  public.founding_admin_enrol(uuid, uuid, text), public.founding_admin_set_status(uuid, text, text), public.founding_admin_set_dates(uuid, timestamptz, timestamptz, text), public.founding_admin_add_note(uuid, text),
  public.founding_admin_partner(uuid), public.founding_admin_feedback(), public.founding_admin_feedback_update(uuid, text, text, text), public.attribution_save(boolean, text, text) from public, anon;
grant execute on function public.founding_admin_overview(), public.founding_admin_save(jsonb), public.founding_admin_partners(), public.founding_admin_candidates(), public.founding_admin_decide(uuid, boolean, text),
  public.founding_admin_enrol(uuid, uuid, text), public.founding_admin_set_status(uuid, text, text), public.founding_admin_set_dates(uuid, timestamptz, timestamptz, text), public.founding_admin_add_note(uuid, text),
  public.founding_admin_partner(uuid), public.founding_admin_feedback(), public.founding_admin_feedback_update(uuid, text, text, text), public.attribution_save(boolean, text, text) to authenticated;   -- each one checks for a platform owner itself
revoke all on function public.founding_sweep(text) from public;
grant execute on function public.founding_sweep(text) to anon, authenticated;     -- guarded by the shared secret

-- ======== 1.16.0 ========
-- trials and promo codes
revoke all on function public.trial_config(), public.trial_eligible(uuid), public.promo_check(uuid, text, public.plans, text, bigint), public.trg_payment_offers(), public.billing_quote_calc(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.trial_start(), public.billing_quote(text, text, text), public.billing_start_checkout(text, text, boolean, text), public.my_billing() from public, anon;
grant execute on function public.trial_start(), public.billing_quote(text, text, text), public.billing_start_checkout(text, text, boolean, text), public.my_billing() to authenticated;
revoke all on function public.trial_public() from public;
grant execute on function public.trial_public() to anon, authenticated;
revoke all on function public.trial_admin_get(), public.trial_admin_save(boolean, int, text), public.promo_admin_list(), public.promo_admin_save(jsonb), public.promo_admin_set_active(uuid, boolean), public.promo_admin_delete(uuid) from public, anon;
grant execute on function public.trial_admin_get(), public.trial_admin_save(boolean, int, text), public.promo_admin_list(), public.promo_admin_save(jsonb), public.promo_admin_set_active(uuid, boolean), public.promo_admin_delete(uuid) to authenticated;   -- each checks for a platform owner itself
revoke all on function public.trial_sweep(text), public.notifications_sweep(text) from public;
grant execute on function public.trial_sweep(text), public.notifications_sweep(text) to anon, authenticated;     -- guarded by the shared secret



-- ======== 1.17.0 ========
-- manual bank transfers and review settlement
revoke all on function public.payment_manual_quote(uuid, text, text), public.payment_manual_record(uuid, text, text, bigint, text, timestamptz, text, text), public.payment_review_resolve(uuid, boolean, text) from public, anon;
grant execute on function public.payment_manual_quote(uuid, text, text), public.payment_manual_record(uuid, text, text, bigint, text, timestamptz, text, text), public.payment_review_resolve(uuid, boolean, text) to authenticated;   -- each checks for a platform owner itself



-- ======== 1.18.0 ========
-- scheduled publishing
revoke all on function public.trg_story_schedule() from public, anon, authenticated;
revoke all on function public.publish_due_stories() from public;
grant execute on function public.publish_due_stories() to anon, authenticated;



-- ======== 1.19.0 ========
-- server-side paging for the Owner Console
revoke all on function public.platform_outlet_row(uuid) from public, anon, authenticated;   -- internal helper: only the functions below use it
revoke all on function public.platform_outlet_one(uuid), public.platform_outlets_page(text, text, text, int, int), public.platform_users_page(text, text, int, int), public.platform_accounts_page(text, int, int),
  public.platform_payments_page(text, text, int, int), public.platform_audit_page(text, int, int), public.platform_overview_lists() from public, anon;
grant execute on function public.platform_outlet_one(uuid), public.platform_outlets_page(text, text, text, int, int), public.platform_users_page(text, text, int, int), public.platform_accounts_page(text, int, int),
  public.platform_payments_page(text, text, int, int), public.platform_audit_page(text, int, int), public.platform_overview_lists() to authenticated;   -- each one checks for a platform owner itself


-- ======== 1.21.0 ========
-- support messages and visit counts
revoke all on public.support_tickets, public.site_stats from anon, authenticated;
revoke all on function public.support_submit(text, text, text, uuid), public.support_mine(), public.platform_support_page(text, text, int, int), public.platform_support_reply(uuid, text, boolean),
  public.platform_support_status(uuid, text), public.platform_support_config_save(text, text, text), public.platform_funnel(int) from public, anon;
grant execute on function public.support_submit(text, text, text, uuid), public.support_mine(), public.platform_support_page(text, text, int, int), public.platform_support_reply(uuid, text, boolean),
  public.platform_support_status(uuid, text), public.platform_support_config_save(text, text, text), public.platform_funnel(int) to authenticated;   -- the platform_* ones check for a platform owner themselves
revoke all on function public.support_public(), public.track(text) from public;
grant execute on function public.support_public(), public.track(text) to anon, authenticated;     -- read-only contact details, and a counter that accepts only four known names


-- ======== 1.22.0 ========
-- ---------- 4. privileges ----------
revoke all on table public.rate_hits from public, anon, authenticated;
revoke all on function public.rate_limit_me(text, int, int), public.outlet_export(uuid) from public, anon;
grant execute on function public.rate_limit_me(text, int, int), public.outlet_export(uuid) to authenticated;   -- export checks for the outlet owner itself
revoke all on function public.ops_digest(text) from public;
grant execute on function public.ops_digest(text) to anon, authenticated;   -- guarded by the shared secret, like the other daily-job functions

-- 1.22.1: projects that auto-grant new objects to API roles kept rights the app never uses (safe to run again)
revoke all on public.account_overrides, public.export_log, public.platform_config from authenticated;
revoke insert, update, delete on public.plans, public.subscriptions from authenticated;
revoke update on public.invites from authenticated;
revoke insert, update, delete on public.memberships from authenticated;
revoke insert, delete on public.organizations, public.profiles from authenticated;
revoke execute on function public.platform_log(text, text, text, text, jsonb), public.assert_platform_admin(), public.assignment_check() from public, anon, authenticated;

-- ======== 1.25.0 ========
revoke all on public.creative_items from anon, authenticated;
grant select, insert, update, delete on public.creative_items to authenticated;
revoke all on function public.creative_keep_creator() from public, anon, authenticated;

-- ======== 1.26.0 ========
revoke all on public.meme_categories, public.library_templates from public, anon, authenticated;
revoke all on function public.meme_library(uuid), public.meme_template_use(uuid,uuid), public.platform_library(), public.platform_library_get(uuid),
  public.platform_library_save(uuid,text,text,jsonb,text,text), public.platform_library_set(uuid,text,boolean,text[],text,text),
  public.platform_library_delete(uuid), public.platform_meme_category(text,text,int,boolean) from public, anon;
grant execute on function public.meme_library(uuid), public.meme_template_use(uuid,uuid), public.platform_library(), public.platform_library_get(uuid),
  public.platform_library_save(uuid,text,text,jsonb,text,text), public.platform_library_set(uuid,text,boolean,text[],text,text),
  public.platform_library_delete(uuid), public.platform_meme_category(text,text,int,boolean) to authenticated;

-- ======== 1.28.0 ========
revoke all on function public.features_off(), public.features_off_map(), public.platform_features(), public.platform_set_feature(text,boolean), public.platform_set_video_limit(text,int) from public, anon;
grant execute on function public.features_off(), public.features_off_map(), public.platform_features(), public.platform_set_feature(text,boolean), public.platform_set_video_limit(text,int) to authenticated;

-- ======== 1.30.0 ========
revoke all on public.video_files, public.render_jobs from public, anon, authenticated;
revoke all on function public.org_storage_bytes(uuid), public.video_seconds(uuid), public.render_refund(uuid), public.set_render_secret(text), public.render_auth(text),
  public.video_upload_request(uuid,text,text,bigint), public.video_for_signing(uuid), public.video_confirm(uuid,bigint), public.video_delete(uuid),
  public.render_create(uuid,uuid,jsonb), public.render_cancel(uuid), public.render_list(uuid), public.platform_video_status(),
  public.render_claim(text), public.render_progress(text,uuid,uuid,int), public.render_output(text,uuid,uuid), public.render_finish(text,uuid,uuid,bigint),
  public.render_fail(text,uuid,uuid,text), public.video_purge_list(text), public.video_purged(text,uuid[]) from public, anon, authenticated;
grant execute on function public.video_upload_request(uuid,text,text,bigint), public.video_for_signing(uuid), public.video_confirm(uuid,bigint), public.video_delete(uuid),
  public.render_create(uuid,uuid,jsonb), public.render_cancel(uuid), public.render_list(uuid), public.platform_video_status() to authenticated;
-- these check the render secret themselves
grant execute on function public.render_claim(text), public.render_progress(text,uuid,uuid,int), public.render_output(text,uuid,uuid), public.render_finish(text,uuid,uuid,bigint),
  public.render_fail(text,uuid,uuid,text), public.video_purge_list(text), public.video_purged(text,uuid[]) to anon;

-- ======== 1.31.0 ========
revoke all on function public.render_remove(uuid), public.render_tidy() from public, anon, authenticated;
grant execute on function public.render_remove(uuid) to authenticated;

-- ======== 1.32.0 ========
revoke all on function public.render_meme_allowed() from public, anon, authenticated;
