-- Без вход (само с публичния ключ, който се вижда в браузъра) досега можеше да се чете част от ЕИС:
-- списъкът на служителите с имейли и телефони, паралелки, класни, часовете от ИУП отчетите и др.
-- Правилата им бяха „за всички“ (без TO authenticated).
--
-- Сайтът csop-varna.bg ползва публичния ключ САМО за site_* таблиците, изгледа public_team и
-- имената на авторите на новини (staff_profiles: first_name, last_name) — те остават достъпни.

-- 1) Вътрешните таблици — само за влезли
do $$
declare r record;
begin
  for r in select * from (values
    ('absence_entries', 'absence_entries_read'),
    ('academic_years', 'academic_years_read'),
    ('student_class_moves', 'class_moves_read'),
    ('classes', 'classes_read'),
    ('classes', 'classes_read_all'),
    ('committee_members', 'committee_members_read'),
    ('committee_sessions', 'committee_sessions_read'),
    ('committees', 'committees_read'),
    ('council_acks', 'council_acks_read'),
    ('class_teacher_assignments', 'cta_read'),
    ('calendar_deadlines', 'deadlines_read'),
    ('educator_slots', 'educator_slots_read'),
    ('substitution_no_cover', 'no_cover_read'),
    ('recurring_tasks', 'rt_read'),
    ('recurring_task_completions', 'rtc_read'),
    ('therapist_changes', 'therapist_changes_read')
  ) as t(tbl, pol)
  loop
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = r.tbl and policyname = r.pol) then
      execute format('alter policy %I on public.%I to authenticated', r.pol, r.tbl);
    end if;
  end loop;
end $$;

-- 2) Служители: без вход — само имената (за автора на новина в сайта); имейл, телефон, роля и т.н. — не.
--    (Изгледът public_team за страницата „Екип“ не зависи от това.)
revoke select on public.staff_profiles from anon;
grant select (id, first_name, last_name) on public.staff_profiles to anon;
