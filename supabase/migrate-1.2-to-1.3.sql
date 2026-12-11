-- Mediary v1.2 -> v1.3: outlet roles become owner / editor / contributor. Run ONCE, then run schema.sql.
-- Former outlet admins become owners; editors stay editors.
do $$
begin
  alter table public.memberships drop constraint if exists memberships_role_check;
  update public.memberships set role = 'owner' where role = 'admin';
  alter table public.memberships add constraint memberships_role_check check (role in ('owner','editor','contributor'));
  if to_regclass('public.invites') is not null then
    alter table public.invites drop constraint if exists invites_role_check;
    update public.invites set role = 'owner' where role = 'admin';
    alter table public.invites add constraint invites_role_check check (role in ('owner','editor','contributor'));
  end if;
end $$;
