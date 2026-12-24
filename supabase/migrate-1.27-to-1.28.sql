-- Mediary 1.27.0 -> 1.28.0 : feature switches and video length per plan (run once in the Supabase SQL editor; safe to run again).
create or replace function public.feature_keys() returns text[] language sql immutable as $$
  select array['studio','frontpage','meme','social','news_graphics','assignments','schedule']
$$;
create or replace function public.features_off() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select array(select jsonb_array_elements_text(value)) from public.platform_config where key = 'features_off'), '{}'::text[])
$$;
create or replace function public.features_off_map() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_object_agg(k, false) from unnest(public.features_off()) k), '{}'::jsonb)
$$;
create or replace function public.feature_of_export(kind text) returns text language sql immutable as $$
  select case kind when 'individual' then 'news_graphics' else kind end
$$;

create or replace function public.org_effective(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.organizations; a jsonb; p public.plans; ao public.account_overrides;
begin
  select * into o from public.organizations where id = org;
  if not found then return null; end if;
  a := public.account_effective(o.owner_id);
  select * into p from public.plans where id = a->>'plan_id';
  select * into ao from public.account_overrides where account_id = o.owner_id;
  return jsonb_build_object('org', org, 'owner_id', o.owner_id, 'plan_id', a->>'plan_id', 'plan_name', a->>'plan_name', 'status', a->>'status', 'period_end', a->'period_end',
    'limits', public.norm_limits(public.obj(p.limits) || public.obj(ao.limits) || public.obj(o.limits)),
    'features', public.obj(a->'features') || public.features_off_map(), 'switched_off', to_jsonb(public.features_off()), 'templates', public.obj(p.templates), 'org_features', public.obj(o.features));
end $$;

create or replace function public.record_export(org uuid, export_kind text, ref text default null, n int default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; used bigint;
begin
  if auth.uid() is null or not public.is_member(org) then raise exception 'Not allowed'; end if;
  n := greatest(1, least(coalesce(n, 1), 20));
  e := public.org_effective(org);
  if public.feature_of_export(export_kind) = any (public.features_off()) then raise exception 'This feature is switched off at the moment.'; end if;
  if export_kind in ('meme','social') and not public.org_feature_on(org, export_kind) then
    perform public.plan_raise(e->>'plan_id', format('That is not included in your %s plan.', e->>'plan_name'));
  end if;
  if export_kind in ('studio','frontpage','individual') and not public.template_allowed(org, export_kind, ref) then
    perform public.plan_raise(e->>'plan_id', format('That template is not included in your %s plan, so it cannot be exported.', e->>'plan_name'));
  end if;
  lim := (e->'limits'->>'max_exports_month')::bigint;
  select count(*) into used from public.export_log where org_id = org and created_at >= public.month_start();
  if lim is not null and used + n > lim then
    perform public.plan_raise(e->>'plan_id', format('Your %s plan allows %s graphic exports a month for this outlet and %s have been used.', e->>'plan_name', lim, used));
  end if;
  insert into public.export_log (org_id, user_id, kind, ref) select org, auth.uid(), export_kind, ref from generate_series(1, n);
  return jsonb_build_object('used', used + n, 'limit', lim);
end $$;

create or replace function public.meme_template_use(org uuid, tid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t library_templates; eff jsonb;
begin
  if not coalesce(public.can_edit(org), false) then raise exception 'Only owners and editors can use library templates'; end if;
  select l.* into t from library_templates l join meme_categories c on c.id = l.category where l.id = tid and l.status = 'published' and c.active;
  if not found then raise exception 'That template is no longer in the library'; end if;
  eff := public.org_effective(org);
  if not public.org_feature_on(org, 'meme') then
    if 'meme' = any (public.features_off()) then raise exception 'Meme Studio is switched off at the moment.'; end if;
    perform public.plan_raise(eff->>'plan_id', 'Meme Studio is not included in your plan.');
  end if;
  if cardinality(t.plans) > 0 and not coalesce((eff->>'plan_id') = any(t.plans), false) then
    perform public.plan_raise(eff->>'plan_id', 'That library template is not included in your ' || coalesce(eff->>'plan_name', 'current') || ' plan.');
  end if;
  update library_templates set use_count = use_count + 1 where id = tid;
  return jsonb_build_object('id', t.id, 'title', t.title, 'version', t.version, 'scene', t.scene);
end $$;

create or replace function public.public_plans() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'tagline', tagline, 'description', description, 'currency', currency, 'price_monthly_kobo', price_monthly_kobo, 'price_annual_kobo', price_annual_kobo,
    'promo_monthly_kobo', promo_monthly_kobo, 'promo_annual_kobo', promo_annual_kobo, 'promo_label', promo_label, 'limits', limits, 'features', features || public.features_off_map(), 'templates', templates) order by sort), '[]'::jsonb)
  from public.plans where active and listed
$$;

create or replace function public.platform_features() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('off', to_jsonb(public.features_off()),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'max_video_seconds', p.limits->'max_video_seconds') order by p.sort, p.id) from public.plans p), '[]'::jsonb));
end $$;

create or replace function public.platform_set_feature(feature text, is_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare off text[];
begin
  perform public.assert_platform_admin();
  if feature is null or not feature = any (public.feature_keys()) or is_on is null then raise exception 'Unknown feature'; end if;
  off := array_remove(public.features_off(), feature);
  if not is_on then off := off || feature; end if;
  insert into public.platform_config (key, value, updated_at) values ('features_off', to_jsonb(off), now()) on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('feature.switch', 'config', feature, feature, jsonb_build_object('summary', feature || case when is_on then ' switched on' else ' switched off' end));
end $$;

-- seconds: 0 = no video on this plan, null = no limit. The Video Studio (a later release) reads this.
create or replace function public.platform_set_video_limit(plan text, seconds int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  if seconds is not null and seconds not between 0 and 3600 then raise exception 'Video length must be between 0 and 3600 seconds'; end if;
  update public.plans p set limits = case when seconds is null then p.limits - 'max_video_seconds' else p.limits || jsonb_build_object('max_video_seconds', seconds) end, updated_at = now() where p.id = plan;
  if not found then raise exception 'Unknown plan'; end if;
  perform public.platform_log('plan.video', 'plan', plan, plan, jsonb_build_object('summary', 'video length: ' || coalesce(seconds::text || ' seconds', 'no limit')));
end $$;

-- starting values, only for plans that have none yet; change them in Owner Console -> Features
update public.plans set limits = limits || '{"max_video_seconds":0}'::jsonb where id = 'free' and limits->'max_video_seconds' is null and not exists (select 1 from public.platform_config where key = 'video_seeded');
update public.plans set limits = limits || '{"max_video_seconds":60}'::jsonb where id = 'starter' and limits->'max_video_seconds' is null and not exists (select 1 from public.platform_config where key = 'video_seeded');
update public.plans set limits = limits || '{"max_video_seconds":180}'::jsonb where id = 'pro' and limits->'max_video_seconds' is null and not exists (select 1 from public.platform_config where key = 'video_seeded');
insert into public.platform_config (key, value) values ('video_seeded', 'true'::jsonb) on conflict (key) do nothing;

revoke all on function public.features_off(), public.features_off_map(), public.platform_features(), public.platform_set_feature(text,boolean), public.platform_set_video_limit(text,int) from public, anon;
grant execute on function public.features_off(), public.features_off_map(), public.platform_features(), public.platform_set_feature(text,boolean), public.platform_set_video_limit(text,int) to authenticated;
