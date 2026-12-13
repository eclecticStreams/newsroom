-- Mediary v1.4 -> v1.5 (Graphic Studio). Additive and safe to re-run; no data is changed or dropped.
-- Run ONCE in the Supabase SQL Editor, then run verify-database.sql (every row should be true).

-- Saved Graphic Studio designs are stored in the same table as other graphics, with kind 'studio'.
alter table public.graphics drop constraint if exists graphics_kind_check;
alter table public.graphics add constraint graphics_kind_check check (kind in ('individual','pulse','studio'));
