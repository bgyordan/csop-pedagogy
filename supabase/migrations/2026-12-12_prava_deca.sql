-- Права в базата — поправки след тестовете с ботове (12.12.2026).
-- Принцип: всеки вижда и променя това, което му трябва за неговите деца; никой не губи достъп до своите.
-- Безопасно за повторно пускане.

-- 1) Терапевтите и децата: досега психолог/логопед/рехабилитатор можеше да промени ВСЯКО поле на ВСЯКО дете
--    (име, статус — включително архивиране). Сега: могат само да се зачисляват/отписват при себе си
--    (полетата therapist_*) и да отбелязват интензитет / „вече не е ново“ на децата, с които работят.
create or replace function public.students_guard_update() returns trigger
  language plpgsql security definer set search_path to 'public' as $$
declare
  r text := get_my_role()::text;
  ther text[] := array['therapist_psychologist_id', 'therapist_speech_id', 'therapist_rehab_id', 'therapist_rehab2_id'];
  light text[] := array['intensity', 'is_new', 'updated_at'];
  c text;
  mine uuid[] := my_staff_ids();
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
begin
  -- сървърът (service role), ръководството и деловодството — без ограничение (както досега)
  if auth.uid() is null or r in ('admin', 'zdud', 'director', 'secretary') then return new; end if;
  -- други полета освен терапевтите и „леките“ — не
  if (o - ther - light) is distinct from (n - ther - light) then
    raise exception 'Нямате право да променяте тези данни на детето' using errcode = '42501';
  end if;
  -- интензитет / „вече не е ново“ — само за дете, с което работиш
  if ((o -> 'intensity') is distinct from (n -> 'intensity') or (o -> 'is_new') is distinct from (n -> 'is_new'))
     and not works_with_student(new.id) then
    raise exception 'Нямате право да променяте данните на това дете' using errcode = '42501';
  end if;
  -- терапевт: само себе си (или титуляря, на чието място си по образец) — слага или маха
  foreach c in array ther loop
    if (o ->> c) is distinct from (n ->> c) then
      if (n ->> c) is not null and not ((n ->> c)::uuid = any(mine)) then
        raise exception 'Можете да зачислите детето само при себе си' using errcode = '42501';
      end if;
      if (o ->> c) is not null and not ((o ->> c)::uuid = any(mine)) then
        raise exception 'Детето е зачислено при колега — не може да се смени оттук' using errcode = '42501';
      end if;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists students_guard_update on public.students;
create trigger students_guard_update before update on public.students
  for each row execute function public.students_guard_update();

-- 2) Здравни данни (ТЕЛК, алергии, анкети с лекарства): помощният персонал не ги чете
drop policy if exists student_documents_read on public.student_documents;
create policy student_documents_read on public.student_documents for select to authenticated
  using (public.get_my_role()::text <> 'support');
drop policy if exists survey_read on public.student_surveys;
create policy survey_read on public.student_surveys for select to authenticated
  using (public.get_my_role()::text <> 'support');

-- 3) Родителите: класният редактира само родителите на децата от своята паралелка
--    (правилото guardians_edit_dossier → can_edit_student_guardians остава); общото „всеки класен“ отпада
drop policy if exists guardians_write on public.student_guardians;
create policy guardians_write on public.student_guardians to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director'))
  with check (public.get_my_role()::text in ('admin', 'zdud', 'director'));

-- 4) ИУП отчетът: класният пише само в отчетите на своята паралелка
drop policy if exists absence_entries_write on public.absence_entries;
create policy absence_entries_write on public.absence_entries to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud') or exists (
    select 1 from public.monthly_absences m join public.class_teacher_assignments c on c.class_id = m.class_id
    where m.id = absence_entries.monthly_absence_id and c.staff_id = any(public.my_staff_ids())))
  with check (public.get_my_role()::text in ('admin', 'zdud') or exists (
    select 1 from public.monthly_absences m join public.class_teacher_assignments c on c.class_id = m.class_id
    where m.id = absence_entries.monthly_absence_id and c.staff_id = any(public.my_staff_ids())));

-- 5) ЕПЛР екипът се вижда от всеки, който работи с детето (учител с часове, възпитател, ИФО) —
--    досега те виждаха „Няма ЕПЛР екип“, макар екипът да има
--    works_with_student чете eplr_teams — затова тя върви „от името на базата“ (security definer),
--    иначе правилото на eplr_teams би извиквало само себе си
alter function public.works_with_student(uuid) security definer set search_path = public;
drop policy if exists eplr_read_works_with on public.eplr_teams;
create policy eplr_read_works_with on public.eplr_teams for select to authenticated
  using (public.works_with_student(student_id));

-- 6) Деловодният регистър (вкл. молбите за отпуск) и договорите — само ръководство, деловодство и координатори
--    (досега всеки влязъл можеше да ги прочете през API-то; екраните така или иначе не ги показват на другите)
drop policy if exists correspondence_read on public.correspondence;
create policy correspondence_read on public.correspondence for select to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary') or public.is_coordinator());
drop policy if exists contracts_read on public.contracts;
create policy contracts_read on public.contracts for select to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));

-- 7) Лекторски декларации: учителят подава и редактира своята, но не може сам да я направи „проверена“/„изплатена“
drop policy if exists lecdecl_write on public.lecturer_declarations;
drop policy if exists lecdecl_mgmt on public.lecturer_declarations;
drop policy if exists lecdecl_own on public.lecturer_declarations;
create policy lecdecl_mgmt on public.lecturer_declarations to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'))
  with check (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));
create policy lecdecl_own on public.lecturer_declarations to authenticated
  using (staff_id = public.get_my_staff_id() and coalesce(status, 'submitted') not in ('verified', 'paid'))
  with check (staff_id = public.get_my_staff_id() and coalesce(status, 'submitted') not in ('verified', 'paid'));

-- 8) Работилници с родители: пише само определен водещ (или ръководството/деловодството)
drop policy if exists pw_write on public.parent_workshops;
create policy pw_write on public.parent_workshops to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary')
    or (staff_id = public.get_my_staff_id() and exists (select 1 from public.parent_workshop_leaders l where l.staff_id = parent_workshops.staff_id)))
  with check (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary')
    or (staff_id = public.get_my_staff_id() and exists (select 1 from public.parent_workshop_leaders l where l.staff_id = parent_workshops.staff_id)));

-- 9) Директорът: екраните му позволяват терапевтичен график, дежурства и ЦОУД групи, а базата отказваше
drop policy if exists ther_sched_write on public.therapist_schedules;
create policy ther_sched_write on public.therapist_schedules to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director') or staff_id = any(public.my_staff_ids()))
  with check (public.get_my_role()::text in ('admin', 'zdud', 'director') or staff_id = any(public.my_staff_ids()));
drop policy if exists ther_slots_write on public.therapist_slots;
create policy ther_slots_write on public.therapist_slots to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director') or exists (
    select 1 from public.therapist_schedules ts where ts.id = therapist_slots.schedule_id and ts.staff_id = any(public.my_staff_ids())))
  with check (public.get_my_role()::text in ('admin', 'zdud', 'director') or exists (
    select 1 from public.therapist_schedules ts where ts.id = therapist_slots.schedule_id and ts.staff_id = any(public.my_staff_ids())));
drop policy if exists duty_write on public.duty_slots;
create policy duty_write on public.duty_slots to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'))
  with check (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));
drop policy if exists coud_groups_write_director on public.coud_groups;
create policy coud_groups_write_director on public.coud_groups to authenticated
  using (public.get_my_role()::text = 'director') with check (public.get_my_role()::text = 'director');
drop policy if exists coud_enrollments_write_director on public.coud_enrollments;
create policy coud_enrollments_write_director on public.coud_enrollments to authenticated
  using (public.get_my_role()::text = 'director') with check (public.get_my_role()::text = 'director');

-- 10) Архивиране: записването за годината се маха (досега базата тихо отказваше и детето оставаше записано)
drop policy if exists enrollments_delete on public.student_enrollments;
create policy enrollments_delete on public.student_enrollments for delete to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud'));

-- 11) Обяви за работа в сайта: деловодството вижда раздела — вече може и да записва
drop policy if exists site_jobs_write on public.site_jobs;
create policy site_jobs_write on public.site_jobs to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'))
  with check (public.get_my_role()::text in ('admin', 'zdud', 'director', 'secretary'));
