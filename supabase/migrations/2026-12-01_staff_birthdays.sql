-- Рождени дни на колегите: само ден и месец (без година).
-- Вижда и пише САМО ръководството и деловодството — колегите не виждат кой кога е роден.
-- hidden = колегата не иска да се отбелязва (не излиза на таблото).
-- Безопасно за повторно пускане.
create table if not exists public.staff_birthdays (
  staff_id uuid primary key references public.staff_profiles(id) on delete cascade,
  day smallint not null check (day between 1 and 31),
  month smallint not null check (month between 1 and 12),
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.staff_birthdays enable row level security;
drop policy if exists "staff_birthdays_mgmt" on public.staff_birthdays;
create policy "staff_birthdays_mgmt" on public.staff_birthdays for all to authenticated
  using (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'))
  with check (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));
notify pgrst, 'reload schema';
