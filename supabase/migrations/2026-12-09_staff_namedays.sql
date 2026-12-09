-- Имени дни на колегите. Датата идва сама от календара в EIS (src/lib/namedays.ts) по малкото име.
-- Тук се пази само ръчната поправка за колега:
--   feast = избран друг празник (ключ от календара, напр. '10-19' или 'easter-7')
--   day/month = своя дата, когато празникът не е в календара
--   off = не празнува (не излиза на таблото)
-- Няма ред → автоматично по календара.
-- Вижда и пише САМО ръководството и деловодството — както рождените дни.
-- Безопасно за повторно пускане.
create table if not exists public.staff_namedays (
  staff_id uuid primary key references public.staff_profiles(id) on delete cascade,
  feast text,
  day smallint check (day between 1 and 31),
  month smallint check (month between 1 and 12),
  off boolean not null default false,
  updated_at timestamptz not null default now(),
  check ((day is null) = (month is null))
);
alter table public.staff_namedays enable row level security;
drop policy if exists "staff_namedays_mgmt" on public.staff_namedays;
create policy "staff_namedays_mgmt" on public.staff_namedays for all to authenticated
  using (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'))
  with check (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));
notify pgrst, 'reload schema';
