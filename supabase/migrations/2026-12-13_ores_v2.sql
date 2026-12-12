-- ОРЕС v2: един линк за родителя на дете, часове по разписанието, часове на живо, „Направихме го“.
-- Безопасно за повторно пускане. Нищо от досегашните стаи не се трие — старите линкове продължават да работят.

-- 1. ЕДИН ЛИНК НА ДЕТЕ — постоянен. Каквото и да се отвори за детето (лична ОРЕС стая, стая на паралелката),
--    родителят влиза все с този линк. „Спри“ = revoked_at; „Нов линк“ = нов token (старият спира).
--    legacy_off = старите линкове от стаите (class_room_members.token / student_ores.room_token) вече не важат.
create table if not exists public.student_links (
  student_id uuid primary key references public.students(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  revoked_at timestamptz,
  legacy_off boolean not null default false,
  created_at timestamptz not null default now(),
  renewed_at timestamptz
);
alter table public.student_links enable row level security;
drop policy if exists "student_links_read" on public.student_links;
create policy "student_links_read" on public.student_links for select to authenticated
  using (get_my_role()::text not in ('secretary', 'support'));
-- писане само през функциите по-долу (проверяват правата)

-- Досегашните линкове стават постоянни: всяко дете с отворена стая запазва линка, който родителят вече има
-- (най-новият неспрян линк от стая на паралелката, иначе от личната ОРЕС стая).
insert into public.student_links (student_id, token)
select distinct on (x.student_id) x.student_id, x.token
from (
  select m.student_id, m.token, m.created_at from public.class_room_members m where m.revoked_at is null
  union all
  select o.student_id, o.room_token, o.created_at from public.student_ores o where o.room_closed_at is null
) x
order by x.student_id, x.created_at desc
on conflict do nothing;

-- Линковете на децата (създава липсващите) — за всеки педагогически специалист, без деловодство и помощници
create or replace function public.ensure_student_links(p_students uuid[])
returns table (student_id uuid, token uuid, revoked_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if get_my_role()::text in ('secretary', 'support') or get_my_staff_id() is null then
    raise exception 'Нямате права';
  end if;
  insert into student_links (student_id)
  select s from unnest(p_students) s where exists (select 1 from students where id = s)
  on conflict do nothing;
  return query select l.student_id, l.token, l.revoked_at from student_links l where l.student_id = any(p_students);
end $$;

-- Може ли да управлява линка на детето: ръководството или класният на паралелката му (за текущата година)
create or replace function public.student_link_can_manage(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (
      select 1 from student_enrollments e
      join class_teacher_assignments a on a.class_id = e.class_id and a.academic_year_id = e.academic_year_id
      join academic_years y on y.id = e.academic_year_id and y.is_current
      where e.student_id = p_student and a.staff_id = get_my_staff_id()
    )
$$;

-- „Спри линка“ / „Пусни отново“ / „Нов линк“
create or replace function public.student_link_set(p_student uuid, p_action text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if not student_link_can_manage(p_student) then raise exception 'Само класният ръководител или ръководството'; end if;
  insert into student_links (student_id) values (p_student) on conflict do nothing;
  if p_action = 'stop' then
    update student_links set revoked_at = now() where student_id = p_student;
  elsif p_action = 'resume' then
    update student_links set revoked_at = null where student_id = p_student;
  elsif p_action = 'renew' then
    update student_links set token = gen_random_uuid(), revoked_at = null, legacy_off = true, renewed_at = now() where student_id = p_student;
  else
    raise exception 'Невалидно действие';
  end if;
  select token into t from student_links where student_id = p_student;
  return t;
end $$;

grant execute on function public.ensure_student_links(uuid[]) to authenticated;
grant execute on function public.student_link_set(uuid, text) to authenticated;
grant execute on function public.student_link_can_manage(uuid) to authenticated;

-- 2. ЧАСОВЕТЕ: публикацията се закача за час от разписанието (дата + номер на час) и може да е „на живо“
--    (линк за среща — Meet и др.). Без час = общ материал.
alter table public.class_room_posts add column if not exists lesson_date date;
alter table public.class_room_posts add column if not exists period smallint;
alter table public.class_room_posts add column if not exists live_url text;
create index if not exists class_room_posts_lesson_idx on public.class_room_posts (room_id, lesson_date, period);

alter table public.online_room_posts add column if not exists subject text;
alter table public.online_room_posts add column if not exists lesson_date date;
alter table public.online_room_posts add column if not exists period smallint;
alter table public.online_room_posts add column if not exists live_url text;
create index if not exists online_room_posts_lesson_idx on public.online_room_posts (ores_id, lesson_date, period);

-- 3. РОДИТЕЛЯТ: „Направихме го“ (done) и „Влязохме в часа на живо“ (joined — записва се при „Влез в часа“)
alter table public.class_room_messages drop constraint if exists class_room_messages_kind_check;
alter table public.class_room_messages add constraint class_room_messages_kind_check
  check (kind in ('ok', 'unclear', 'resend', 'text', 'done', 'joined'));
alter table public.online_room_messages drop constraint if exists online_room_messages_kind_check;
alter table public.online_room_messages add constraint online_room_messages_kind_check
  check (kind in ('ok', 'unclear', 'resend', 'text', 'done', 'joined'));
