-- Mediary 1.31.0 -> 1.32.0 : video memes (run once in the Supabase SQL editor; safe to run again). Run 1.30-to-1.31 first.

create or replace function public.render_list(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.is_member(org), false) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object('id', j.id, 'name', left(j.spec->>'name', 80), 'meme', coalesce(j.spec->>'meme', '') = 'true', 'status', j.status, 'progress', j.progress, 'error', j.error, 'created_at', j.created_at, 'input_id', j.input_id,
      'output_id', case when v.status = 'ready' and v.expires_at > now() then v.id end, 'expires_at', v.expires_at, 'size', v.size) as x
    from public.render_jobs j left join public.video_files v on v.id = j.output_id where j.org_id = render_list.org and j.status <> 'removed' order by j.created_at desc limit 50) q), '[]'::jsonb);
end $$;

-- a video made in Meme Studio also follows Meme Studio's switch and the plan
create or replace function public.render_meme_allowed() returns trigger
language plpgsql security definer set search_path = public as $$
declare e jsonb;
begin
  if coalesce(new.spec->>'meme', '') <> 'true' then return new; end if;
  if 'meme' = any (public.features_off()) then raise exception 'Meme Studio is switched off at the moment.'; end if;
  if not public.org_feature_on(new.org_id, 'meme') then
    e := public.org_effective(new.org_id);
    perform public.plan_raise(e->>'plan_id', format('That is not included in your %s plan.', e->>'plan_name'));
  end if;
  return new;
end $$;
drop trigger if exists render_meme_allowed on public.render_jobs;
create trigger render_meme_allowed before insert on public.render_jobs for each row execute function public.render_meme_allowed();
revoke all on function public.render_meme_allowed() from public, anon, authenticated;
