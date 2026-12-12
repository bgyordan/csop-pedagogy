-- „По образец“ — довършване (12.12.2026). Безопасно за повторно пускане.

-- 1) Документите в Drive през ЕИС: назначеният на мястото на член от екипа има неговите права
create or replace function public.student_drive_can_edit(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select
    get_my_role()::text in ('admin', 'zdud', 'director', 'secretary', 'psychologist', 'speech_therapist')
    or exists (select 1 from staff_profiles s where s.id = get_my_staff_id() and s.therapy_role in ('psychologist', 'speech_therapist'))
    or exists (select 1 from students st where st.id = p_student and exists (
               select 1 from unnest(my_staff_ids()) m(id)
               where m.id in (st.therapist_psychologist_id, st.therapist_speech_id, st.therapist_rehab_id, st.therapist_rehab2_id)))
    or exists (select 1 from eplr_teams t join academic_years y on y.id = t.academic_year_id and y.is_current
               where t.student_id = p_student and exists (
               select 1 from unnest(my_staff_ids()) m(id)
               where m.id in (t.psychologist_id, t.speech_therapist_id, t.rehabilitator_id, t.class_teacher_id)))
$$;

-- 2) Запис „по образец“ — проверки в базата:
--    · назначеният е на същата длъжност (или има същата терапевтична роля) — не помощник на мястото на психолог;
--    · назначеният не е вече „по образец“ на друго място в застъпващ се период.
create or replace function public.substitutions_obrazec_check() returns trigger
  language plpgsql security definer set search_path to 'public' as $$
declare
  a record; s record;
  teach text[] := array['class_teacher', 'teacher'];
begin
  if new.cover_type is distinct from 'contract' or new.substitute_staff_id is null then return new; end if;
  if new.date_to < new.date_from then
    raise exception '„До“ е преди „от“' using errcode = '23514';
  end if;
  select role::text r, therapy_role::text tr, first_name || ' ' || last_name n into a from staff_profiles where id = new.absent_staff_id;
  select role::text r, therapy_role::text tr, first_name || ' ' || last_name n into s from staff_profiles where id = new.substitute_staff_id;
  if not (a.r = s.r or coalesce(s.tr = a.r, false) or coalesce(a.tr = s.r, false) or (a.r = any(teach) and s.r = any(teach))) then
    raise exception 'По образец може да бъде колега на същата длъжност — % не може да е на мястото на %', s.n, a.n using errcode = '23514';
  end if;
  if exists (select 1 from substitutions x where x.id <> new.id and x.cover_type = 'contract'
             and x.substitute_staff_id = new.substitute_staff_id
             and x.date_from <= new.date_to and x.date_to >= new.date_from) then
    raise exception '% вече е „по образец“ на друго място в този период', s.n using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists substitutions_obrazec_check on public.substitutions;
create trigger substitutions_obrazec_check before insert or update on public.substitutions
  for each row execute function public.substitutions_obrazec_check();

-- 3) Седмичното разписание на титуляря: назначеният „по образец“ го подрежда за периода
drop policy if exists slots_write_obrazec on public.schedule_slots;
create policy slots_write_obrazec on public.schedule_slots to authenticated
  using (staff_id = any(public.my_staff_ids())) with check (staff_id = any(public.my_staff_ids()));
drop policy if exists ifo_write_obrazec on public.teacher_ifo_slots;
create policy ifo_write_obrazec on public.teacher_ifo_slots to authenticated
  using (teacher_id = any(public.my_staff_ids())) with check (teacher_id = any(public.my_staff_ids()));
