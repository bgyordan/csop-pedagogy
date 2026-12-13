-- Поправки при проверката на декларациите („Отчитане лекторски“): деловодството маха часове,
-- които по хартията / личния състав / дневника не се плащат. Колегата ги вижда, но не може да ги върне.
-- kind = 'sub' (заместване): key = „subId|дд.мм.гггг|паралелка“, hours = колко остават (0 = махнат)
-- kind = 'over' (над норматив / ИФО): key = „slotId|гггг-мм-дд“, hours = 0
-- Безопасно за повторно пускане.
create table if not exists public.lecturer_check_cuts (
  staff_id   uuid not null references public.staff_profiles(id) on delete cascade,
  kind       text not null check (kind in ('sub', 'over')),
  key        text not null,
  day        date not null,
  hours      smallint not null default 0,
  created_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (staff_id, kind, key)
);
create index if not exists lecturer_check_cuts_day_idx on public.lecturer_check_cuts (day);
alter table public.lecturer_check_cuts enable row level security;

drop policy if exists lecturer_check_cuts_read on public.lecturer_check_cuts;
create policy lecturer_check_cuts_read on public.lecturer_check_cuts for select to authenticated using (
  staff_id in (select id from public.staff_profiles where user_id = auth.uid())
  or exists (select 1 from public.staff_profiles where user_id = auth.uid() and role in ('admin', 'zdud', 'director', 'secretary'))
);
drop policy if exists lecturer_check_cuts_write on public.lecturer_check_cuts;
create policy lecturer_check_cuts_write on public.lecturer_check_cuts for all to authenticated
  using (exists (select 1 from public.staff_profiles where user_id = auth.uid() and role in ('admin', 'zdud', 'director', 'secretary')))
  with check (exists (select 1 from public.staff_profiles where user_id = auth.uid() and role in ('admin', 'zdud', 'director', 'secretary')));

grant select, insert, update, delete on public.lecturer_check_cuts to authenticated;
notify pgrst, 'reload schema';
