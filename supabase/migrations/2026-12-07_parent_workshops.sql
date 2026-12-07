-- „Работилници за родители“ — групова работа с родителите, плащана на астрономически час (отделно от лекторските).
--  • parent_workshop_setup   — за учебната година: заповедта от регистъра и ставката (€ / астр. час);
--  • parent_workshop_leaders — водещите по заповедта (само те виждат „Работилници за родители“);
--  • parent_workshops        — проведените работилници, които водещият записва сам (дата, от–до, тема, родители).
-- Отметките на деловодството („Отчитане лекторски“ → таб „Работилници“) са в lecturer_checks с вид 'workshop'.
-- Безопасно за повторно пускане.

create table if not exists public.parent_workshop_setup (
  academic_year_id uuid primary key references public.academic_years(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  rate numeric(6,2) not null default 8.18,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff_profiles(id) on delete set null
);

create table if not exists public.parent_workshop_leaders (
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (academic_year_id, staff_id)
);

create table if not exists public.parent_workshops (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid references public.academic_years(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(id) on delete cascade,
  date date not null,
  time_from text not null,          -- „10:30“
  time_to text not null,            -- „12:30“
  topic text not null,
  parents int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists parent_workshops_staff_date_idx on public.parent_workshops (staff_id, date);

alter table public.parent_workshop_setup enable row level security;
alter table public.parent_workshop_leaders enable row level security;
alter table public.parent_workshops enable row level security;

-- настройките и водещите: четат всички; пишат управата и деловодството
drop policy if exists "pw_setup_read" on public.parent_workshop_setup;
create policy "pw_setup_read" on public.parent_workshop_setup for select to authenticated using (true);
drop policy if exists "pw_setup_write" on public.parent_workshop_setup;
create policy "pw_setup_write" on public.parent_workshop_setup for all to authenticated
  using (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'))
  with check (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));

drop policy if exists "pw_leaders_read" on public.parent_workshop_leaders;
create policy "pw_leaders_read" on public.parent_workshop_leaders for select to authenticated using (true);
drop policy if exists "pw_leaders_write" on public.parent_workshop_leaders;
create policy "pw_leaders_write" on public.parent_workshop_leaders for all to authenticated
  using (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'))
  with check (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));

-- работилниците: водещият — своите; управата и деловодството — всички
drop policy if exists "pw_read" on public.parent_workshops;
create policy "pw_read" on public.parent_workshops for select to authenticated using (
  staff_id in (select id from public.staff_profiles where user_id = auth.uid())
  or get_my_role()::text in ('admin', 'zdud', 'director', 'secretary')
);
drop policy if exists "pw_write" on public.parent_workshops;
create policy "pw_write" on public.parent_workshops for all to authenticated
  using (
    staff_id in (select id from public.staff_profiles where user_id = auth.uid())
    or get_my_role()::text in ('admin', 'zdud', 'director', 'secretary')
  )
  with check (
    staff_id in (select id from public.staff_profiles where user_id = auth.uid())
    or get_my_role()::text in ('admin', 'zdud', 'director', 'secretary')
  );

-- отметките по хартиената декларация — нов вид 'workshop'
alter table public.lecturer_checks drop constraint if exists lecturer_checks_kind_check;
alter table public.lecturer_checks add constraint lecturer_checks_kind_check
  check (kind in ('over', 'sub_budget', 'sub_np', 'workshop'));

notify pgrst, 'reload schema';
