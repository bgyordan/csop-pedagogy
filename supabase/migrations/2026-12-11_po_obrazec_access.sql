-- „По образец“ — етап 2: назначеният на мястото на титуляр (запис в „Отсъствия и замествания“
-- с cover_type = 'contract') за периода има достъпа на титуляря: децата му, досиетата, ЕПЛР документите,
-- отсъствията на паралелката, дневника на случаите, ИУП отчета, седмичния (терапевтичен) график.
-- Верига: ако титулярят сам е на чуждо място по образец — и до неговия титуляр (до 5 нива).
-- Извън периода всичко се връща само — нищо не се копира и не се трие.
-- Личните неща (автор на запис, лекторски, атестация, портфолио) остават лични — тях не ги пипаме.

-- 1) аз + титулярите, на чието място съм днес
create or replace function public.my_staff_ids() returns uuid[]
  language sql stable security definer
  set search_path to 'public'
  as $$
  with recursive chain(id, depth) as (
    select get_my_staff_id(), 0
    union
    select s.absent_staff_id, c.depth + 1
    from chain c
    join substitutions s on s.substitute_staff_id = c.id
    where s.cover_type = 'contract'
      and (now() at time zone 'Europe/Sofia')::date between s.date_from and s.date_to
      and c.depth < 5
  )
  select coalesce(array_agg(distinct id) filter (where id is not null), '{}'::uuid[]) from chain
$$;
grant execute on function public.my_staff_ids() to authenticated;

-- 2) кой работи с детето (≈60 правила за досието, АБА, РЕМЕЛКА, PECS, паспорт и т.н.)
create or replace function public.works_with_student(p_student uuid) returns boolean
  language sql stable
  as $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from staff_profiles where id = get_my_staff_id() and is_coordinator)
    or exists (select 1 from students s where s.id = p_student and exists (
         select 1 from unnest(my_staff_ids()) m(id)
         where m.id in (s.therapist_psychologist_id, s.therapist_speech_id, s.therapist_rehab_id, s.therapist_rehab2_id)))
    or exists (select 1 from eplr_teams t join academic_years y on y.id = t.academic_year_id and y.is_current
               where t.student_id = p_student and exists (
                 select 1 from unnest(my_staff_ids()) m(id)
                 where m.id in (t.psychologist_id, t.speech_therapist_id, t.rehabilitator_id, t.class_teacher_id)))
    -- класен на паралелката
    or exists (select 1 from student_enrollments e
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_teacher_assignments c on c.class_id = e.class_id and c.academic_year_id = e.academic_year_id
               where e.student_id = p_student and c.staff_id = any(my_staff_ids()))
    -- има часове в паралелката
    or exists (select 1 from student_enrollments e
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_schedules cs on cs.class_id = e.class_id and cs.academic_year_id = e.academic_year_id
               join schedule_slots sl on sl.schedule_id = cs.id
               where e.student_id = p_student and sl.staff_id = any(my_staff_ids()))
    -- ИФО часове с детето
    or exists (select 1 from teacher_ifo_slots f join academic_years y on y.id = f.academic_year_id and y.is_current
               where f.student_id = p_student and f.teacher_id = any(my_staff_ids()))
    -- възпитател на ЦОУД групата му
    or exists (select 1 from coud_enrollments ce
               join coud_groups g on g.id = ce.coud_group_id
               join academic_years y on y.id = ce.academic_year_id and y.is_current
               where ce.student_id = p_student and g.teacher_id = any(my_staff_ids()))
$$;

-- 3) паспорт на детето
create or replace function public.passport_can_edit(p_student uuid) returns boolean
  language sql stable
  as $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from staff_profiles where id = get_my_staff_id() and is_coordinator)
    or exists (select 1 from students s where s.id = p_student and exists (
         select 1 from unnest(my_staff_ids()) m(id)
         where m.id in (s.therapist_psychologist_id, s.therapist_speech_id, s.therapist_rehab_id, s.therapist_rehab2_id)))
    or exists (select 1 from eplr_teams t join academic_years y on y.id = t.academic_year_id and y.is_current
               where t.student_id = p_student and exists (
                 select 1 from unnest(my_staff_ids()) m(id)
                 where m.id in (t.psychologist_id, t.speech_therapist_id, t.rehabilitator_id, t.class_teacher_id)))
    or exists (select 1 from student_enrollments e
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_teacher_assignments c on c.class_id = e.class_id and c.academic_year_id = e.academic_year_id
               where e.student_id = p_student and c.staff_id = any(my_staff_ids()))
$$;

-- 4) класният: родители, отсъствия на децата, дневник на случаите, визуален график, стаята на паралелката
create or replace function public.can_edit_student_guardians(sid uuid) returns boolean
  language sql stable security definer
  set search_path to 'public'
  as $$
  select coalesce(get_my_role()::text in ('admin', 'zdud', 'secretary'), false)
  or exists (
    select 1
    from student_enrollments e
    join academic_years y on y.id = e.academic_year_id and y.is_current
    join class_teacher_assignments c
      on c.class_id = e.class_id and c.academic_year_id = e.academic_year_id
    where e.student_id = sid
      and c.staff_id = any(my_staff_ids())
  )
$$;

create or replace function public.can_mark_student_absence(p_student uuid) returns boolean
  language sql stable security definer
  set search_path to 'public'
  as $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from staff_profiles where id = get_my_staff_id() and is_coordinator)
    or exists (select 1 from student_enrollments e
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_teacher_assignments c on c.class_id = e.class_id and c.academic_year_id = e.academic_year_id
               where e.student_id = p_student and c.staff_id = any(my_staff_ids()))
$$;

create or replace function public.incident_can_see(p_case uuid) returns boolean
  language sql stable security definer
  set search_path to 'public'
  as $$
  select incident_is_council()
    or exists (select 1 from incident_cases c where c.id = p_case and c.reported_by = get_my_staff_id())
    or exists (select 1 from incident_participants p
               join student_enrollments e on e.student_id = p.student_id
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_teacher_assignments t on t.class_id = e.class_id and t.academic_year_id = e.academic_year_id
               where p.case_id = p_case and t.staff_id = any(my_staff_ids()))
$$;

create or replace function public.incident_is_class_teacher() returns boolean
  language sql stable security definer
  set search_path to 'public'
  as $$
  select exists (select 1 from class_teacher_assignments t join academic_years y on y.id = t.academic_year_id and y.is_current
                 where t.staff_id = any(my_staff_ids()))
$$;

create or replace function public.visual_schedule_can_edit(p_class uuid) returns boolean
  language sql stable security definer
  set search_path to 'public'
  as $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from class_teacher_assignments a
               where a.class_id = p_class and a.staff_id = any(my_staff_ids()))
    or exists (select 1 from schedule_slots s join class_schedules cs on cs.id = s.schedule_id
               where cs.class_id = p_class and s.staff_id = any(my_staff_ids()))
$$;

create or replace function public.class_room_can_manage(p_room uuid) returns boolean
  language sql stable security definer
  set search_path to 'public'
  as $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (
      select 1 from class_rooms r
      join class_teacher_assignments a on a.class_id = r.class_id
      where r.id = p_room and a.staff_id = any(my_staff_ids())
        and (r.academic_year_id is null or a.academic_year_id = r.academic_year_id)
    )
$$;

-- 5) ЕПЛР екипът (четене) и ЕПЛР документите
drop policy if exists eplr_read_own on public.eplr_teams;
create policy eplr_read_own on public.eplr_teams for select using (
  exists (select 1 from unnest(public.my_staff_ids()) m(id)
          where m.id in (psychologist_id, speech_therapist_id, rehabilitator_id, class_teacher_id)));

drop policy if exists documents_specialist_read on public.documents;
create policy documents_specialist_read on public.documents for select using (
  exists (select 1 from public.eplr_teams et, unnest(public.my_staff_ids()) m(id)
          where et.student_id = documents.student_id
            and m.id in (et.psychologist_id, et.speech_therapist_id, et.rehabilitator_id, et.class_teacher_id)));

drop policy if exists documents_specialist_insert on public.documents;
create policy documents_specialist_insert on public.documents for insert to authenticated with check (
  exists (select 1 from public.eplr_teams et, unnest(public.my_staff_ids()) m(id)
          where et.student_id = documents.student_id
            and m.id in (et.psychologist_id, et.speech_therapist_id, et.rehabilitator_id, et.class_teacher_id)));

drop policy if exists documents_specialist_update on public.documents;
create policy documents_specialist_update on public.documents for update using (
  exists (select 1 from public.eplr_teams et, unnest(public.my_staff_ids()) m(id)
          where et.student_id = documents.student_id
            and m.id in (et.psychologist_id, et.speech_therapist_id, et.rehabilitator_id, et.class_teacher_id)));

drop policy if exists documents_class_teacher_read on public.documents;
create policy documents_class_teacher_read on public.documents for select to authenticated using (
  public.get_my_role() = 'class_teacher'::public.user_role and exists (
    select 1 from public.student_enrollments se
    join public.class_teacher_assignments cta on cta.class_id = se.class_id
    where se.student_id = documents.student_id and cta.staff_id = any(public.my_staff_ids())
      and se.academic_year_id = documents.academic_year_id));

drop policy if exists documents_class_teacher_write on public.documents;
create policy documents_class_teacher_write on public.documents to authenticated using (
  public.get_my_role() = 'class_teacher'::public.user_role and exists (
    select 1 from public.student_enrollments se
    join public.class_teacher_assignments cta on cta.class_id = se.class_id
    where se.student_id = documents.student_id and cta.staff_id = any(public.my_staff_ids())
      and se.academic_year_id = documents.academic_year_id))
with check (
  public.get_my_role() = 'class_teacher'::public.user_role and exists (
    select 1 from public.student_enrollments se
    join public.class_teacher_assignments cta on cta.class_id = se.class_id
    where se.student_id = documents.student_id and cta.staff_id = any(public.my_staff_ids())
      and se.academic_year_id = documents.academic_year_id));

-- 6) ИУП отчетът на паралелката (monthly_absences)
drop policy if exists absences_class_teacher_select on public.monthly_absences;
create policy absences_class_teacher_select on public.monthly_absences for select to authenticated using (
  public.get_my_role() = 'class_teacher'::public.user_role and exists (
    select 1 from public.class_teacher_assignments cta
    where cta.class_id = monthly_absences.class_id and cta.staff_id = any(public.my_staff_ids())));

drop policy if exists absences_class_teacher_insert on public.monthly_absences;
create policy absences_class_teacher_insert on public.monthly_absences for insert to authenticated with check (
  public.get_my_role() = 'class_teacher'::public.user_role and exists (
    select 1 from public.class_teacher_assignments cta
    where cta.class_id = monthly_absences.class_id and cta.staff_id = any(public.my_staff_ids())));

drop policy if exists absences_class_teacher_update on public.monthly_absences;
create policy absences_class_teacher_update on public.monthly_absences for update to authenticated using (
  public.get_my_role() = 'class_teacher'::public.user_role and submitted_by = any(public.my_staff_ids()));

-- 7) терапевтичният седмичен график на титуляря — назначеният го води и редактира за периода
drop policy if exists ther_sched_write on public.therapist_schedules;
create policy ther_sched_write on public.therapist_schedules to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud') or staff_id = any(public.my_staff_ids()))
  with check (public.get_my_role()::text in ('admin', 'zdud') or staff_id = any(public.my_staff_ids()));

drop policy if exists ther_slots_write on public.therapist_slots;
create policy ther_slots_write on public.therapist_slots to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud') or exists (
    select 1 from public.therapist_schedules ts where ts.id = therapist_slots.schedule_id and ts.staff_id = any(public.my_staff_ids())))
  with check (public.get_my_role()::text in ('admin', 'zdud') or exists (
    select 1 from public.therapist_schedules ts where ts.id = therapist_slots.schedule_id and ts.staff_id = any(public.my_staff_ids())));
