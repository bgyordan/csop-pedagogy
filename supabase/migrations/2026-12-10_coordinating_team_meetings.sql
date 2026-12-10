-- Координиращ екип (КЕ): заседанията минават през модула „Заседания“ (като ПС и ОС) —
-- дневен ред, присъствие, решения с отговорник/срок/отчет, протокол в Word, книга с номерация.
-- Управляват ги ръководството И членовете на КЕ (координаторите); старите записи остават.

alter table public.mtg_meetings drop constraint if exists mtg_meetings_body_check;
alter table public.mtg_meetings add constraint mtg_meetings_body_check check (body = any (array['ps', 'os', 'ke']));

-- член на КЕ: отбелязан като координатор или в състава на екипа за текущата година
create or replace function public.mtg_is_coordinator() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff_profiles s where s.id = get_my_staff_id() and s.is_coordinator)
      or exists (select 1 from coordinating_team t join academic_years y on y.id = t.academic_year_id and y.is_current
                 where t.staff_id = get_my_staff_id())
$$;

-- може ли да води (създава/редактира) заседание от този вид
create or replace function public.mtg_can_lead_body(p_body text) returns boolean
language sql stable security definer set search_path = public as $$
  select mtg_is_manager() or (p_body = 'ke' and mtg_is_coordinator())
$$;

create or replace function public.mtg_can_read(p_meeting uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from mtg_meetings m where m.id = p_meeting and (
    m.status = 'final' or mtg_can_lead_body(m.body) or m.chair_id = get_my_staff_id()
    or m.secretary_id = get_my_staff_id() or m.created_by = get_my_staff_id()))
$$;

create or replace function public.mtg_can_edit(p_meeting uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from mtg_meetings m where m.id = p_meeting and m.status <> 'final'
    and (mtg_can_lead_body(m.body) or m.chair_id = get_my_staff_id() or m.secretary_id = get_my_staff_id()))
$$;

drop policy if exists mtg_meetings_insert on public.mtg_meetings;
create policy mtg_meetings_insert on public.mtg_meetings for insert to authenticated
  with check (mtg_can_lead_body(body));
drop policy if exists mtg_meetings_update on public.mtg_meetings;
create policy mtg_meetings_update on public.mtg_meetings for update to authenticated
  using (mtg_can_lead_body(body) or chair_id = get_my_staff_id() or secretary_id = get_my_staff_id())
  with check (mtg_can_lead_body(body) or chair_id = get_my_staff_id() or secretary_id = get_my_staff_id());
drop policy if exists mtg_meetings_delete on public.mtg_meetings;
create policy mtg_meetings_delete on public.mtg_meetings for delete to authenticated
  using (mtg_can_lead_body(body) and status <> 'final');
drop policy if exists mtg_meetings_read on public.mtg_meetings;
create policy mtg_meetings_read on public.mtg_meetings for select to authenticated
  using (status <> 'held' or mtg_can_lead_body(body) or created_by = get_my_staff_id()
         or chair_id = get_my_staff_id() or secretary_id = get_my_staff_id());

-- вписване в Книгата — и от координатор за КЕ
create or replace function public.mtg_finalize(p_meeting uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare m record; n int;
begin
  select * into m from mtg_meetings where id = p_meeting for update;
  if m is null then raise exception 'Няма такова заседание'; end if;
  if m.status = 'final' then raise exception 'Протоколът вече е вписан в Книгата'; end if;
  if not (mtg_can_lead_body(m.body) or m.chair_id = get_my_staff_id() or m.secretary_id = get_my_staff_id()) then
    raise exception 'Нямате права';
  end if;
  if not exists (select 1 from mtg_items where meeting_id = p_meeting and trim(title) <> '') then
    raise exception 'Добавете дневен ред';
  end if;
  if not exists (select 1 from mtg_attendance where meeting_id = p_meeting and role = 'member') then
    raise exception 'Попълнете присъствието';
  end if;
  if m.meeting_date > (now() at time zone 'Europe/Sofia')::date then
    raise exception 'Заседанието още не е проведено';
  end if;
  n := m.meeting_no;
  if n is null then
    perform pg_advisory_xact_lock(hashtext('mtg_book_' || m.body || '_' || coalesce(m.academic_year_id::text, '')));
    select coalesce(max(meeting_no), 0) + 1 into n from mtg_meetings
      where body = m.body and academic_year_id is not distinct from m.academic_year_id and meeting_no is not null;
  end if;
  perform set_config('mtg.system', '1', true);
  update mtg_meetings set status = 'final', meeting_no = n, finalized_at = now(), finalized_by = get_my_staff_id()
    where id = p_meeting;
  perform set_config('mtg.system', '0', true);
  return n;
end $$;

-- отчитане/приемане на решенията на КЕ — и от координатор
create or replace function public.mtg_dec_review(p_dec uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b text;
begin
  select m.body into b from mtg_decisions d join mtg_meetings m on m.id = d.meeting_id where d.id = p_dec;
  if b is null then raise exception 'Няма такова решение'; end if;
  if not mtg_can_lead_body(b) then raise exception 'Нямате права'; end if;
  if p_status not in ('open', 'done', 'not_done') then raise exception 'Невалиден статус'; end if;
  update mtg_decisions set task_status = p_status, review_note = nullif(trim(coalesce(p_note, '')), ''),
    reviewed_at = case when p_status = 'open' then null else now() end where id = p_dec;
end $$;
