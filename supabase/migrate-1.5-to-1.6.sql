-- Mediary 1.6.0 — The Frontpage. Safe to run more than once; nothing is dropped except the old check constraint, which is re-created at once.
-- Lets the graphics table keep saved Frontpages (kind 'frontpage'). Saved Morning Pulse graphics stay as they are.
alter table public.graphics drop constraint if exists graphics_kind_check;
alter table public.graphics add constraint graphics_kind_check check (kind in ('individual','pulse','studio','frontpage'));
