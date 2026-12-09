-- Правилата в базата — същите като в екраните (никой не губи достъп до своите деца):
--
-- 1) Линковете към документите в Drive (student_drive_files): добавят/махат ги само тези, които
--    го могат и в досието — ръководство и деловодство, ЕПЛР екипът на детето (текущата година),
--    терапевтите по картон, психолозите и логопедите (те работят с всички деца). Четенето — както досега.
-- 2) Седмичните разписания (class_schedules): създаване и обновяване — както досега (учителите си
--    подреждат часовете); ИЗТРИВАНЕ на разписание на паралелка (трие и всичките му часове) — само
--    ръководството. В приложението никъде не се трие — правилото пази от изтриване „на ръка“.
-- 3) ЕГН на децата: изнася се в отделна таблица (student_private), която виждат само ръководството
--    и деловодството. ЕИС не показва ЕГН никъде, затова нищо в екраните не се променя.
--    Колоната students.egn се изпразва (копието е в student_private — нищо не се губи).

-- ── 1) Drive линкове ──
create or replace function public.student_drive_can_edit(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select
    get_my_role()::text in ('admin', 'zdud', 'director', 'secretary', 'psychologist', 'speech_therapist')
    or exists (select 1 from staff_profiles s where s.id = get_my_staff_id() and s.therapy_role in ('psychologist', 'speech_therapist'))
    or exists (select 1 from students st where st.id = p_student and get_my_staff_id() in
               (st.therapist_psychologist_id, st.therapist_speech_id, st.therapist_rehab_id, st.therapist_rehab2_id))
    or exists (select 1 from eplr_teams t join academic_years y on y.id = t.academic_year_id and y.is_current
               where t.student_id = p_student and get_my_staff_id() in
               (t.psychologist_id, t.speech_therapist_id, t.rehabilitator_id, t.class_teacher_id))
$$;

drop policy if exists drive_files_write on public.student_drive_files;
drop policy if exists drive_files_insert on public.student_drive_files;
drop policy if exists drive_files_change on public.student_drive_files;
drop policy if exists drive_files_delete on public.student_drive_files;
create policy drive_files_insert on public.student_drive_files for insert to authenticated
  with check (student_drive_can_edit(student_id));
create policy drive_files_change on public.student_drive_files for update to authenticated
  using (student_drive_can_edit(student_id)) with check (student_drive_can_edit(student_id));
create policy drive_files_delete on public.student_drive_files for delete to authenticated
  using (student_drive_can_edit(student_id));

-- ── 2) Разписания на паралелките ──
drop policy if exists sched_write on public.class_schedules;
drop policy if exists sched_insert on public.class_schedules;
drop policy if exists sched_update on public.class_schedules;
drop policy if exists sched_delete on public.class_schedules;
create policy sched_insert on public.class_schedules for insert to authenticated with check (true);
create policy sched_update on public.class_schedules for update to authenticated using (true) with check (true);
create policy sched_delete on public.class_schedules for delete to authenticated
  using (get_my_role()::text in ('admin', 'zdud', 'director'));

-- ── 3) ЕГН ──
create table if not exists public.student_private (
  student_id uuid primary key references public.students(id) on delete cascade,
  egn text,
  updated_at timestamptz not null default now()
);
alter table public.student_private enable row level security;
drop policy if exists student_private_mgmt on public.student_private;
create policy student_private_mgmt on public.student_private for all to authenticated
  using (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'))
  with check (get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));

insert into public.student_private (student_id, egn)
select id, egn from public.students where coalesce(trim(egn), '') <> ''
on conflict (student_id) do update set egn = excluded.egn, updated_at = now();

update public.students set egn = null where egn is not null;
