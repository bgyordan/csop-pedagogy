-- Лекторски: дневник на генерираните декларации — кой, кога, за кой период и с колко часа по вид.
-- Досега се записваше само над норматив (lecturer_declarations); който има само замествания или работилници,
-- не оставяше следа и в „Отчитане лекторски“ не се виждаше кой е генерирал.
-- hours: {"np": 9, "budget": 20, "over": 3, "ifo": 4, "workshop": 2.5} — само видовете с часове.
-- generated_by: кой е натиснал бутона (колегата сам или деловодството/управата „за печат вместо колегата“).
create table if not exists public.lecturer_decl_log (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_profiles(id) on delete cascade,
  period_from date not null,
  period_to date not null,
  hours jsonb not null default '{}'::jsonb,
  total_hours numeric not null default 0,
  generated_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_lecdecl_log_period on public.lecturer_decl_log (period_from, period_to);
create index if not exists idx_lecdecl_log_staff on public.lecturer_decl_log (staff_id);

alter table public.lecturer_decl_log enable row level security;

drop policy if exists lecdecl_log_read on public.lecturer_decl_log;
create policy lecdecl_log_read on public.lecturer_decl_log for select to authenticated using (
  staff_id in (select id from public.staff_profiles where user_id = auth.uid())
  or exists (select 1 from public.staff_profiles where user_id = auth.uid()
             and role = any (array['admin','zdud','director','secretary']::public.user_role[]))
);

-- запис: само от свое име (generated_by = аз); за чужда декларация — само управата и деловодството
drop policy if exists lecdecl_log_insert on public.lecturer_decl_log;
create policy lecdecl_log_insert on public.lecturer_decl_log for insert to authenticated with check (
  generated_by in (select id from public.staff_profiles where user_id = auth.uid())
  and (
    staff_id in (select id from public.staff_profiles where user_id = auth.uid())
    or exists (select 1 from public.staff_profiles where user_id = auth.uid()
               and role = any (array['admin','zdud','director','secretary']::public.user_role[]))
  )
);
