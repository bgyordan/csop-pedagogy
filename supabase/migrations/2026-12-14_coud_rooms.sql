-- ОНЛАЙН СТАЯ НА ЦОУД ГРУПАТА — като стаята на паралелката, но за ЦОУД група (следобед).
-- Стаята е ИЛИ на паралелка (class_id), ИЛИ на ЦОУД група (coud_group_id). Децата влизат с ЕДИНСТВЕНИЯ си линк —
-- родителят не получава нов: на същата страница вижда и материалите от ЦОУД.
--  • Учителят ЦОУД на групата управлява стаята си като класен (добавя нови деца, отговаря).
--  • Учителят ЦОУД може да отмята „Изпратен“ за децата от групата си; „Нов линк“ и „Спри“ — само класният и ръководството.
-- Безопасно за повторно пускане. Нищо не се трие.

alter table public.class_rooms alter column class_id drop not null;
alter table public.class_rooms add column if not exists coud_group_id uuid references public.coud_groups(id) on delete cascade;
alter table public.class_rooms drop constraint if exists class_rooms_one_target;
alter table public.class_rooms add constraint class_rooms_one_target check ((class_id is null) <> (coud_group_id is null));
create index if not exists class_rooms_coud_idx on public.class_rooms (coud_group_id, from_date desc);

-- Кой управлява стаята: ръководството, класният на паралелката или учителят ЦОУД на групата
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
    or exists (
      select 1 from class_rooms r
      join coud_groups g on g.id = r.coud_group_id
      where r.id = p_room and g.teacher_id = any(my_staff_ids())
    )
$$;

-- Може ли да отмята „Изпратен“: който управлява линка (класният, ръководството) или учителят ЦОУД на детето
create or replace function public.student_link_can_mark(p_student uuid) returns boolean
  language sql stable security definer
  set search_path to 'public'
  as $$
  select student_link_can_manage(p_student)
    or exists (
      select 1 from coud_enrollments e
      join coud_groups g on g.id = e.coud_group_id
      join academic_years y on y.id = e.academic_year_id and y.is_current
      where e.student_id = p_student and g.teacher_id = any(my_staff_ids())
    )
$$;
grant execute on function public.student_link_can_mark(uuid) to authenticated;

create or replace function public.student_link_mark_sent(p_student uuid, p_sent boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not student_link_can_mark(p_student) then raise exception 'Само класният ръководител, учителят ЦОУД или ръководството'; end if;
  insert into student_links (student_id) values (p_student) on conflict do nothing;
  update student_links
    set sent_at = case when p_sent then now() else null end,
        sent_by = case when p_sent then get_my_staff_id() else null end
  where student_id = p_student;
end $$;
grant execute on function public.student_link_mark_sent(uuid, boolean) to authenticated;
