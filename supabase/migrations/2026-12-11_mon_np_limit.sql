-- НП „Без свободен час“ — лимит и кои записи вече са подадени в МОН.
-- Всички лекторски се изплащат както досега; в МОН се подава само част от НП записите (до лимита на програмата,
-- 0,2% от бюджета за заплати и осигуровки). ЕИС помни подадените ДНИ, за да не се подават два пъти,
-- и брои използваното от лимита за периода на подаване (напр. 01.10.2026 – 20.06.2027).

-- настройка: лимит в евро (с осигуровките) и период на подаване — един ред
create table if not exists public.mon_np_settings (
  id smallint primary key default 1 check (id = 1),
  limit_eur numeric(12,2),
  period_from date,
  period_to date,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff_profiles(id) on delete set null
);

-- подадените в МОН дни: заместване × заместник × ден (часове, сума, осигуровки — както във файла)
create table if not exists public.mon_np_submitted (
  id uuid primary key default gen_random_uuid(),
  substitution_id uuid not null,            -- без FK: историята остава и ако заместването се изтрие
  staff_id uuid not null,
  day date not null,
  hours numeric(6,2) not null default 0,
  amount numeric(10,2) not null default 0,
  insurance numeric(10,2) not null default 0,
  batch_at timestamptz not null default now(),
  batch_by uuid references public.staff_profiles(id) on delete set null,
  unique (substitution_id, staff_id, day)
);
create index if not exists idx_mon_np_submitted_day on public.mon_np_submitted (day);
create index if not exists idx_mon_np_submitted_batch on public.mon_np_submitted (batch_at);

alter table public.mon_np_settings enable row level security;
alter table public.mon_np_submitted enable row level security;

-- само управата (както страницата „Отчет НП (МОН)“)
drop policy if exists mon_np_settings_all on public.mon_np_settings;
create policy mon_np_settings_all on public.mon_np_settings for all to authenticated
  using (exists (select 1 from public.staff_profiles where user_id = auth.uid() and role = any (array['admin','zdud','director']::public.user_role[])))
  with check (exists (select 1 from public.staff_profiles where user_id = auth.uid() and role = any (array['admin','zdud','director']::public.user_role[])));

drop policy if exists mon_np_submitted_all on public.mon_np_submitted;
create policy mon_np_submitted_all on public.mon_np_submitted for all to authenticated
  using (exists (select 1 from public.staff_profiles where user_id = auth.uid() and role = any (array['admin','zdud','director']::public.user_role[])))
  with check (exists (select 1 from public.staff_profiles where user_id = auth.uid() and role = any (array['admin','zdud','director']::public.user_role[])));
