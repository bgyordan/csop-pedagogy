--
-- PostgreSQL database dump
--

\restrict wpk2u27M20zqDYMI5HwNY6YhTCxNxFhYrzHP0K7SIkBAWH0hi5aaEkcfcvBq10J

-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: document_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.document_status AS ENUM (
    'empty',
    'in_progress',
    'completed'
);


--
-- Name: document_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.document_type AS ENUM (
    'protocol_1',
    'protocol_2',
    'protocol_3',
    'iup',
    'iu_program',
    'support_plan',
    'parent_program'
);


--
-- Name: student_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.student_status AS ENUM (
    'active',
    'archived'
);


--
-- Name: user_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.user_role AS ENUM (
    'admin',
    'director',
    'zdud',
    'psychologist',
    'speech_therapist',
    'rehabilitator',
    'class_teacher',
    'coordinator',
    'secretary',
    'educator',
    'teacher',
    'support'
);


--
-- Name: cal_can_see(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cal_can_see(p_event uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from cal_events e where e.id = p_event and (
      e.owner_id = get_my_staff_id()
      or e.visibility = 'staff'
      or (e.visibility = 'managers' and cal_is_manager())
      or (e.visibility = 'roles' and get_my_role()::text = any (e.roles))
      or exists (select 1 from cal_event_attendees a where a.event_id = e.id and a.staff_id = get_my_staff_id())
    ))
$$;


--
-- Name: cal_event_owner(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cal_event_owner(p_event uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select owner_id from cal_events where id = p_event
$$;


--
-- Name: cal_is_attendee(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cal_is_attendee(p_event uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from cal_event_attendees where event_id = p_event and staff_id = get_my_staff_id())
$$;


--
-- Name: cal_is_manager(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cal_is_manager() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('director', 'zdud', 'admin')
$$;


--
-- Name: cal_is_publisher(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cal_is_publisher() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('director', 'zdud', 'admin', 'secretary')
$$;


--
-- Name: can_edit_student_guardians(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_edit_student_guardians(sid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce(get_my_role()::text in ('admin', 'zdud', 'secretary'), false)
  or exists (
    select 1
    from student_enrollments e
    join academic_years y on y.id = e.academic_year_id and y.is_current
    join class_teacher_assignments c
      on c.class_id = e.class_id and c.academic_year_id = e.academic_year_id
    where e.student_id = sid
      and c.staff_id = get_my_staff_id()
  )
$$;


--
-- Name: can_mark_student_absence(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_mark_student_absence(p_student uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from staff_profiles where id = get_my_staff_id() and is_coordinator)
    or exists (select 1 from student_enrollments e
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_teacher_assignments c on c.class_id = e.class_id and c.academic_year_id = e.academic_year_id
               where e.student_id = p_student and c.staff_id = get_my_staff_id())
$$;


--
-- Name: class_room_can_manage(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.class_room_can_manage(p_room uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (
      select 1 from class_rooms r
      join class_teacher_assignments a on a.class_id = r.class_id
      where r.id = p_room and a.staff_id = get_my_staff_id()
        and (r.academic_year_id is null or a.academic_year_id = r.academic_year_id)
    )
$$;


--
-- Name: control_ack(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_ack(p_check uuid, p_objection text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare c record; s record;
begin
  select * into c from control_checks where id = p_check;
  if c is null or c.status <> 'signed' then raise exception 'Протоколът не е подписан'; end if;
  select * into s from control_check_staff where check_id = p_check and staff_id = get_my_staff_id();
  if s is null then raise exception 'Протоколът не е за вас'; end if;
  if coalesce(trim(p_objection), '') <> '' then
    if s.objection is not null then raise exception 'Възражението вече е подадено'; end if;
    if now() > c.signed_at + interval '7 days' then raise exception 'Срокът за възражение (7 дни) е изтекъл'; end if;
    update control_check_staff set objection = trim(p_objection), objection_at = now(), acked_at = coalesce(acked_at, now())
      where check_id = p_check and staff_id = s.staff_id;
  else
    update control_check_staff set acked_at = coalesce(acked_at, now()) where check_id = p_check and staff_id = s.staff_id;
  end if;
end $$;


--
-- Name: control_book_open_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_book_open_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.book_no is not null and old.book_no is null
     and exists (select 1 from control_book_closures b where b.academic_year_id = new.academic_year_id) then
    raise exception 'Книгата за тази учебна година е приключена';
  end if;
  return new;
end $$;


--
-- Name: control_can_edit(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_can_edit(p_check uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from control_checks c where c.id = p_check and c.status = 'draft'
                 and (c.inspector_id = get_my_staff_id() or control_is_director()))
$$;


--
-- Name: control_can_see(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_can_see(p_check uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select control_is_director()
    or exists (select 1 from control_checks c where c.id = p_check and c.inspector_id = get_my_staff_id())
    or exists (select 1 from control_checks c join control_check_staff s on s.check_id = c.id
               where c.id = p_check and c.status <> 'draft' and s.staff_id = get_my_staff_id())
    or exists (select 1 from control_checks c join control_recommendations r on r.check_id = c.id
               where c.id = p_check and c.status <> 'draft' and r.responsible_id = get_my_staff_id())
$$;


--
-- Name: control_checks_lock(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_checks_lock() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare keep text[] := array['scan_path', 'status', 'voided_reason', 'voided_at', 'updated_at'];
        n jsonb; o jsonb; k text;
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and old.status <> 'draft' then
    n := to_jsonb(new); o := to_jsonb(old);
    foreach k in array array['template_id', 'visit_booking_id', 'follow_up_of', 'plan_item_id'] loop
      if n ->> k is null then n := n - k; o := o - k; end if;
    end loop;
    if (n - keep) <> (o - keep) then
      raise exception 'Подписаният протокол не се редактира — анулирайте го и съставете нов';
    end if;
    if new.status = 'draft' or (old.status = 'voided' and new.status <> 'voided') then
      raise exception 'Протоколът не може да се върне в чернова';
    end if;
    if new.status = 'voided' and coalesce(trim(new.voided_reason), '') = '' then
      raise exception 'Посочете мотив за анулирането';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status = 'draft' and new.status <> 'draft' and current_setting('control.signing', true) is distinct from '1' then
    raise exception 'Подписването става само с бутона „Подпиши и впиши в Книгата“';
  end if;
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'Новият протокол е чернова';
  end if;
  return new;
end $$;


--
-- Name: control_close_book(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_close_book(p_year uuid, p_on boolean DEFAULT true) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not control_is_director() then raise exception 'Книгата се приключва от директора'; end if;
  if p_on then
    if exists (select 1 from control_checks where academic_year_id = p_year and status = 'draft') then
      raise exception 'Има неподписани чернови за годината — подпишете или изтрийте ги';
    end if;
    insert into control_book_closures (academic_year_id, closed_by, records)
      values (p_year, get_my_staff_id(), (select count(*) from control_checks where academic_year_id = p_year and book_no is not null))
      on conflict (academic_year_id) do update set closed_at = now(), closed_by = excluded.closed_by, records = excluded.records;
  else
    delete from control_book_closures where academic_year_id = p_year;
  end if;
end $$;


--
-- Name: control_is_director(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_is_director() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text = 'director'
$$;


--
-- Name: control_is_inspector(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_is_inspector() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('director', 'zdud')
    or exists (select 1 from control_inspectors i where i.staff_id = get_my_staff_id())
$$;


--
-- Name: control_plan_approve(uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_plan_approve(p_plan uuid, p_order text, p_on boolean DEFAULT true) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not control_is_director() then raise exception 'Планът се утвърждава от директора'; end if;
  if p_on then
    update control_plans set status = 'approved', order_ref = nullif(trim(coalesce(p_order, '')), ''), approved_at = now(), updated_at = now() where id = p_plan;
  else
    update control_plans set status = 'draft', approved_at = null, updated_at = now() where id = p_plan;
  end if;
end $$;


--
-- Name: control_plan_can_edit(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_plan_can_edit(p_plan uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select control_is_director()
    or exists (select 1 from control_plans p where p.id = p_plan and p.owner_id = get_my_staff_id() and p.status = 'draft')
$$;


--
-- Name: control_plan_can_see(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_plan_can_see(p_plan uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select control_is_director() or exists (select 1 from control_plans p where p.id = p_plan and p.owner_id = get_my_staff_id())
$$;


--
-- Name: control_plans_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_plans_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  new.updated_at := now();
  if old.status = 'approved' and not control_is_director() then
    raise exception 'Планът е утвърден — промени прави директорът';
  end if;
  if new.status is distinct from old.status and not control_is_director() then
    raise exception 'Планът се утвърждава от директора';
  end if;
  return new;
end $$;


--
-- Name: control_purge_year(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_purge_year(p_year uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare y text; ends date; n int;
begin
  if not control_is_director() then raise exception 'Само директорът'; end if;
  select name into y from academic_years where id = p_year;
  if y is null then raise exception 'Няма такава година'; end if;
  ends := make_date((split_part(y, '-', 1))::int + 1, 9, 14);
  if ends + interval '5 years' > current_date then raise exception 'Срокът за съхранение (5 години) още не е изтекъл'; end if;
  delete from control_checks where academic_year_id = p_year;
  get diagnostics n = row_count;
  return n;
end $$;


--
-- Name: control_rec_report(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_rec_report(p_rec uuid, p_report text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare x record;
begin
  select r.*, c.status as check_status into x
    from control_recommendations r join control_checks c on c.id = r.check_id where r.id = p_rec for update of r;
  if not found then raise exception 'Няма такава препоръка'; end if;
  if x.check_status <> 'signed' then raise exception 'Протоколът не е подписан'; end if;
  if x.responsible_id is distinct from get_my_staff_id() then raise exception 'Отчита само отговорникът по препоръката'; end if;
  if x.status = 'done' then raise exception 'Препоръката вече е приета за изпълнена'; end if;
  if coalesce(trim(p_report), '') = '' then raise exception 'Опишете какво е направено'; end if;
  update control_recommendations set status = 'reported', report = trim(p_report), reported_at = now() where id = p_rec;
end $$;


--
-- Name: control_rec_review(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_rec_review(p_rec uuid, p_status text, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare x record;
begin
  if p_status not in ('open', 'done', 'not_done') then raise exception 'Невалиден статус'; end if;
  select r.*, c.status as check_status, c.inspector_id into x
    from control_recommendations r join control_checks c on c.id = r.check_id where r.id = p_rec for update of r;
  if not found then raise exception 'Няма такава препоръка'; end if;
  if x.check_status <> 'signed' then raise exception 'Протоколът не е подписан'; end if;
  if not (x.inspector_id = get_my_staff_id() or control_is_director()) then raise exception 'Нямате права'; end if;
  update control_recommendations set status = p_status, review_note = nullif(trim(coalesce(p_note, '')), ''),
    reviewed_at = case when p_status = 'open' then null else now() end where id = p_rec;
end $$;


--
-- Name: control_self_assess(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_self_assess(p_check uuid, p_data jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare c record;
begin
  select * into c from control_checks where id = p_check;
  if not found then raise exception 'Няма такава проверка'; end if;
  if c.status <> 'draft' then raise exception 'Протоколът вече е подписан — самооценката е затворена'; end if;
  update control_check_staff set self_assessment = p_data, self_assessed_at = now()
    where check_id = p_check and staff_id = get_my_staff_id() and self_requested_at is not null;
  if not found then raise exception 'Не е поискана самооценка от вас'; end if;
end $$;


--
-- Name: control_self_requests(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_self_requests() RETURNS TABLE(check_id uuid, subject text, check_date date, inspector text, criteria jsonb, self_assessment jsonb, self_assessed_at timestamp with time zone, scale integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select c.id, c.subject, c.check_date, coalesce(p.first_name || ' ' || p.last_name, ''), c.criteria, s.self_assessment, s.self_assessed_at, c.scale
  from control_check_staff s
  join control_checks c on c.id = s.check_id
  left join staff_profiles p on p.id = c.inspector_id
  where s.staff_id = get_my_staff_id() and s.self_requested_at is not null and c.status = 'draft'
  order by c.check_date
$$;


--
-- Name: control_set_inspector(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_set_inspector(p_staff uuid, p_on boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not control_is_director() then raise exception 'Само директорът определя проверяващите'; end if;
  if p_on then
    insert into control_inspectors (staff_id, added_by) values (p_staff, get_my_staff_id()) on conflict do nothing;
  else
    delete from control_inspectors where staff_id = p_staff;
  end if;
end $$;


--
-- Name: control_sign(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_sign(p_check uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare c record; n int;
begin
  select * into c from control_checks where id = p_check for update;
  if c is null then raise exception 'Няма такъв протокол'; end if;
  if c.status <> 'draft' then raise exception 'Протоколът вече е подписан'; end if;
  if c.inspector_id <> get_my_staff_id() then raise exception 'Подписва само проверяващият'; end if;
  if coalesce(trim(c.subject), '') = '' then raise exception 'Попълнете какво е проверено'; end if;
  if not exists (select 1 from control_check_staff s where s.check_id = p_check) then
    raise exception 'Посочете проверения служител';
  end if;
  perform pg_advisory_xact_lock(hashtext('control_book_' || coalesce(c.academic_year_id::text, '')));
  select coalesce(max(book_no), 0) + 1 into n from control_checks
    where academic_year_id is not distinct from c.academic_year_id and book_no is not null;
  perform set_config('control.signing', '1', true);
  update control_checks set status = 'signed', book_no = n, signed_at = now() where id = p_check;
  perform set_config('control.signing', '0', true);

  if c.follow_up_of is not null then
    update control_recommendations r set
      status = case (c.findings -> ('r_' || r.id::text) ->> 's') when '3' then 'done' when '1' then 'not_done' else 'open' end,
      review_note = coalesce(nullif(c.findings -> ('r_' || r.id::text) ->> 'n', ''), r.review_note),
      reviewed_at = now(), verified_in = p_check
    where r.check_id = c.follow_up_of and r.status <> 'done'
      and (c.findings -> ('r_' || r.id::text) ->> 's') in ('1', '2', '3');
  end if;
  return n;
end $$;


--
-- Name: control_void(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.control_void(p_check uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare c record;
begin
  select * into c from control_checks where id = p_check for update;
  if c is null then raise exception 'Няма такъв протокол'; end if;
  if c.status <> 'signed' then raise exception 'Анулира се само подписан протокол'; end if;
  if not (c.inspector_id = get_my_staff_id() or control_is_director()) then raise exception 'Нямате права'; end if;
  update control_checks set status = 'voided', voided_reason = p_reason, voided_at = now() where id = p_check;
end $$;


--
-- Name: dev_can_assess(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.dev_can_assess() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select get_my_role()::text in ('psychologist', 'speech_therapist', 'admin', 'zdud', 'director')
      or exists (select 1 from staff_profiles where id = get_my_staff_id() and is_coordinator)
$$;


--
-- Name: dev_can_see_student(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.dev_can_see_student(p_student uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select get_my_role()::text not in ('secretary', 'support')
     and exists (select 1 from students s where s.id = p_student)
$$;


--
-- Name: eval_ack(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_ack(p_participant uuid, p_objection text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p record; c record; ack timestamptz;
begin
  select * into p from eval_participants where id = p_participant for update;
  if p is null or p.staff_id <> get_my_staff_id() then raise exception 'Картата не е ваша'; end if;
  if p.status not in ('sent', 'acked') then raise exception 'Картата не е за запознаване'; end if;
  select * into c from eval_campaigns where id = p.campaign_id;
  ack := coalesce(p.acked_at, now());
  if coalesce(trim(p_objection), '') <> '' then
    if (now() at time zone 'Europe/Sofia')::date > eval_add_workdays((ack at time zone 'Europe/Sofia')::date, c.objection_days) then
      raise exception 'Срокът за възражение (% работни дни от запознаването) е изтекъл', c.objection_days;
    end if;
    update eval_participants set acked_at = ack, objection = trim(p_objection), objection_at = now(), status = 'objected' where id = p_participant;
  else
    update eval_participants set acked_at = ack, status = 'acked' where id = p_participant;
  end if;
end $$;


--
-- Name: eval_add_workdays(date, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_add_workdays(p_from date, p_n integer) RETURNS date
    LANGUAGE plpgsql IMMUTABLE
    AS $$
declare d date := p_from; k int := 0;
begin
  while k < p_n loop
    d := d + 1;
    if extract(isodow from d) < 6 then k := k + 1; end if;
  end loop;
  return d;
end $$;


--
-- Name: eval_campaign_of(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_campaign_of(p_participant uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select campaign_id from eval_participants where id = p_participant
$$;


--
-- Name: eval_can_enter_ext(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_can_enter_ext(p_participant uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from eval_participants p join eval_campaigns c on c.id = p.campaign_id
    where p.id = p_participant and c.status = 'scoring' and p.status = 'pending' and p.evaluator = 'commission'
      and (eval_can_lead(c.id) or eval_is_secretary(c.id)))
$$;


--
-- Name: eval_can_lead(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_can_lead(p_campaign uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select eval_is_manager() or eval_is_chair(p_campaign)
$$;


--
-- Name: eval_can_score(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_can_score(p_participant uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from eval_participants p join eval_campaigns c on c.id = p.campaign_id
    join eval_commission m on m.campaign_id = c.id and m.staff_id = get_my_staff_id()
    where p.id = p_participant and c.status = 'scoring' and p.status = 'pending'
      and p.evaluator = 'commission' and p.staff_id <> get_my_staff_id())
$$;


--
-- Name: eval_can_see_campaign(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_can_see_campaign(p_campaign uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select eval_is_manager() or eval_is_finance() or eval_on_commission(p_campaign) or eval_is_secretary(p_campaign)
$$;


--
-- Name: eval_can_upload(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_can_upload(p_participant uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from eval_participants p where p.id = p_participant and (
      eval_can_lead(p.campaign_id) or eval_is_secretary(p.campaign_id)
      or (p.staff_id = get_my_staff_id() and p.status = 'pending' and eval_self_stage(p.campaign_id))))
$$;


--
-- Name: eval_commission_sync(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_commission_sync() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if exists (select 1 from eval_campaigns k where k.id = new.campaign_id and k.kind = 'dtv') then
    update eval_participants set evaluator = 'director'
      where campaign_id = new.campaign_id and staff_id = new.staff_id and evaluator <> 'director' and status = 'pending';
  end if;
  return new;
end $$;


--
-- Name: eval_count(text, text, text, uuid, date, date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_count(p_table text, p_staff_col text, p_date_col text, p_staff uuid, p_from date, p_to date, p_extra text DEFAULT NULL::text) RETURNS integer
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare n int;
begin
  if to_regclass('public.' || p_table) is null then return null; end if;
  execute format('select count(*) from public.%I where %I = $1 and (%s)::date between $2 and $3%s',
                 p_table, p_staff_col, p_date_col, coalesce(' and ' || p_extra, ''))
    into n using p_staff, p_from, p_to;
  return n;
exception when others then
  return null;
end $_$;


--
-- Name: eval_decide(uuid, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_decide(p_participant uuid, p_decision text, p_scores jsonb DEFAULT NULL::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p record; tot numeric;
begin
  select * into p from eval_participants where id = p_participant for update;
  if p is null or p.status <> 'objected' then raise exception 'Няма възражение за решаване'; end if;
  if exists (select 1 from eval_campaigns c where c.id = p.campaign_id and c.kind = 'attest') then
    raise exception 'При атестирането по възражението решава работодателят';
  end if;
  if not (eval_can_lead(p.campaign_id) or (p.evaluator = 'director' and eval_is_director())) then raise exception 'Нямате права'; end if;
  if coalesce(trim(p_decision), '') = '' then raise exception 'Напишете решението'; end if;
  if p_scores is not null then
    tot := eval_total(p.criteria, p_scores);
    update eval_participants set final_scores = p_scores, final_total = tot, decision_changed = true where id = p_participant;
  end if;
  update eval_participants set decision = trim(p_decision), decided_at = now(), status = 'resolved',
    decision_changed = coalesce(decision_changed, false) where id = p_participant;
end $$;


--
-- Name: eval_default_scale(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_default_scale() RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    AS $$
  select '[{"min": 45, "l": "Изключително изпълнение"},
           {"min": 40, "l": "Надвишава изискванията"},
           {"min": 35, "l": "Отговаря на изискванията"},
           {"min": 30, "l": "Отговаря частично на изискванията", "support": true},
           {"min": 25, "l": "Съответства в минимална степен на изискванията", "support": true, "reattest": true}]'::jsonb
$$;


--
-- Name: eval_employer(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_employer(p_participant uuid, p_grade text, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p record; c record; a int; b int;
begin
  if not eval_is_director() then raise exception 'Коментарът на работодателя се вписва от директора'; end if;
  select * into p from eval_participants where id = p_participant for update;
  if p is null then raise exception 'Няма такова лице'; end if;
  select * into c from eval_campaigns where id = p.campaign_id;
  if c.kind <> 'attest' then raise exception 'Само при атестиране'; end if;
  if p.status not in ('acked', 'objected') then raise exception 'Атестираният още не се е запознал с оценката на комисията'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Напишете мотивите'; end if;
  a := eval_grade_index(c.scale, p.grade);
  b := eval_grade_index(c.scale, p_grade);
  if b is null then raise exception 'Непозната степен: %', p_grade; end if;
  if p.status = 'acked' and a <> b then raise exception 'Без възражение работодателят потвърждава оценката на комисията'; end if;
  if abs(a - b) > 1 then raise exception 'Крайната оценка може да се промени само с една степен'; end if;
  update eval_participants set employer_grade = p_grade, employer_note = trim(p_note), employer_at = now(),
    decision = case when p.status = 'objected' then trim(p_note) else decision end,
    decided_at = case when p.status = 'objected' then now() else decided_at end,
    decision_changed = case when p.status = 'objected' then a <> b else decision_changed end,
    status = case when p.status = 'objected' then 'resolved' else status end
    where id = p_participant;
end $$;


--
-- Name: eval_evidence(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_evidence(p_participant uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p record; c record; y record; d1 date; d2 date; checks jsonb; recs jsonb; counts jsonb;
begin
  select * into p from eval_participants where id = p_participant;
  if p is null then raise exception 'Няма такова лице'; end if;
  if not (eval_can_see_campaign(p.campaign_id) or p.staff_id = get_my_staff_id()) then raise exception 'Нямате права'; end if;
  select * into c from eval_campaigns where id = p.campaign_id;
  select * into y from academic_years where id = c.academic_year_id;
  d1 := coalesce(c.period_from, y.start_date, (now() - interval '1 year')::date);
  d2 := coalesce(c.period_to, y.end_date, now()::date);

  checks := '[]';
  recs := '[]';
  if to_regclass('public.control_checks') is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', k.id, 'date', k.check_date, 'book_no', k.book_no, 'subject', k.subject, 'form', k.form, 'kind', k.kind,
        'inspector', (select s.first_name || ' ' || s.last_name from staff_profiles s where s.id = k.inspector_id),
        'strengths', k.strengths, 'conclusions', k.conclusions, 'objection', cs.objection) order by k.check_date), '[]')
      into checks
      from control_check_staff cs join control_checks k on k.id = cs.check_id
     where cs.staff_id = p.staff_id and k.status = 'signed' and k.check_date between d1 and d2;
    select coalesce(jsonb_agg(jsonb_build_object('text', r.text, 'due', r.due_date, 'status', r.status, 'report', r.report) order by r.due_date), '[]')
      into recs
      from control_recommendations r join control_checks k on k.id = r.check_id
     where r.responsible_id = p.staff_id and k.status = 'signed' and k.check_date between d1 and d2;
  end if;

  counts := jsonb_build_array(
    jsonb_build_object('k', 'portfolio', 'l', 'Публикации в „Портфолио“', 'n', eval_count('portfolio_posts', 'author_id', 'coalesce(event_date, created_at::date)', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'site', 'l', '…от тях публикувани на сайта', 'n', eval_count('portfolio_posts', 'author_id', 'coalesce(event_date, created_at::date)', p.staff_id, d1, d2, 'site_published_at is not null')),
    jsonb_build_object('k', 'materials', 'l', 'Споделени материали', 'n', eval_count('materials', 'uploaded_by', 'created_at', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'room', 'l', 'Публикации в класната стая', 'n', eval_count('class_room_posts', 'author_id', 'created_at', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'dtt', 'l', 'Сесии ABA (DTT)', 'n', eval_count('dtt_sessions', 'staff_id', 'held_on', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'pecs', 'l', 'Сесии PECS', 'n', eval_count('pecs_sessions', 'staff_id', 'held_on', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'remelka', 'l', 'Сесии „Ремелка“', 'n', eval_count('remelka_sessions', 'staff_id', 'held_on', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'abc', 'l', 'ABC записи за поведение', 'n', eval_count('abc_records', 'staff_id', 'occurred_on', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'dev', 'l', 'Оценки на развитието', 'n', eval_count('dev_assessments', 'assessor_id', 'assessed_on', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'motor', 'l', 'Двигателни оценки', 'n', eval_count('motor_sessions', 'assessor_id', 'assessed_on', p.staff_id, d1, d2)),
    jsonb_build_object('k', 'incidents', 'l', 'Подадени сигнали за инциденти', 'n', eval_count('incident_cases', 'reported_by', 'occurred_on', p.staff_id, d1, d2))
  );
  return jsonb_build_object('from', d1, 'to', d2, 'checks', checks, 'recs', recs, 'counts', counts);
end $$;


--
-- Name: eval_finalize(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_finalize(p_participant uuid, p_scores jsonb DEFAULT NULL::jsonb) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p record; c record; it record; avg_scores jsonb := '{}'; n int; tot numeric; res numeric;
begin
  select * into p from eval_participants where id = p_participant for update;
  if p is null then raise exception 'Няма такова лице'; end if;
  select * into c from eval_campaigns where id = p.campaign_id;
  if c.status <> 'scoring' then raise exception 'Оценяването не е започнало или е приключило'; end if;
  if p.status <> 'pending' then raise exception 'Оценката вече е утвърдена'; end if;
  if p.evaluator = 'director' then
    if not eval_is_director() then raise exception 'Това лице се оценява от директора'; end if;
    if p_scores is null then raise exception 'Въведете точките'; end if;
  else
    if not eval_can_lead(p.campaign_id) then raise exception 'Утвърждава председателят на комисията'; end if;
    if p.staff_id = get_my_staff_id() then raise exception 'Не можете да утвърдите собствената си оценка'; end if;
  end if;
  if c.kind = 'attest' and p.self_total is null then raise exception 'Няма подадена самооценка (СО) — тя влиза в окончателния резултат'; end if;
  if p_scores is null then
    select count(*) into n from eval_scores where participant_id = p_participant and submitted_at is not null;
    if n = 0 then raise exception 'Няма подадени оценки от членовете'; end if;
    for it in
      select k.key, round(avg((s.scores->>k.key)::numeric), 2) as v
      from eval_scores s, jsonb_object_keys(s.scores) k(key)
      where s.participant_id = p_participant and s.submitted_at is not null
      group by k.key
    loop
      avg_scores := avg_scores || jsonb_build_object(it.key, it.v);
    end loop;
    p_scores := avg_scores;
  end if;
  tot := eval_total(p.criteria, p_scores);
  if c.kind = 'attest' then
    res := round(0.25 * p.self_total + 0.75 * tot, 2);
  else
    res := null;
  end if;
  update eval_participants set final_scores = p_scores, final_total = tot, status = 'scored', finalized_at = now(),
    result = res, grade = case when c.kind = 'attest' then eval_grade(c.scale, res) else null end
    where id = p_participant;
  return tot;
end $$;


--
-- Name: eval_grade(jsonb, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_grade(p_scale jsonb, p_value numeric) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select coalesce(
    (select s->>'l' from jsonb_array_elements(coalesce(p_scale, eval_default_scale())) with ordinality as x(s, i)
      where p_value >= (s->>'min')::numeric order by i limit 1),
    (select s->>'l' from jsonb_array_elements(coalesce(p_scale, eval_default_scale())) with ordinality as x(s, i)
      order by i desc limit 1))
$$;


--
-- Name: eval_grade_index(jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_grade_index(p_scale jsonb, p_grade text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
  select (i - 1)::int from jsonb_array_elements(coalesce(p_scale, eval_default_scale())) with ordinality as x(s, i)
   where s->>'l' = p_grade limit 1
$$;


--
-- Name: eval_has_card(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_has_card(p_campaign uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from eval_participants p where p.campaign_id = p_campaign
                 and p.staff_id = get_my_staff_id() and (p.sent_at is not null or eval_self_stage(p_campaign)))
$$;


--
-- Name: eval_is_chair(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_is_chair(p_campaign uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from eval_commission c where c.campaign_id = p_campaign and c.staff_id = get_my_staff_id() and c.role = 'chair')
$$;


--
-- Name: eval_is_director(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_is_director() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text = 'director'
$$;


--
-- Name: eval_is_finance(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_is_finance() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text = 'director'
    or exists (select 1 from eval_access a where a.staff_id = get_my_staff_id() and a.kind = 'finance')
$$;


--
-- Name: eval_is_manager(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_is_manager() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('director', 'zdud', 'admin')
    or exists (select 1 from eval_access a where a.staff_id = get_my_staff_id() and a.kind = 'manager')
$$;


--
-- Name: eval_is_mine(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_is_mine(p_participant uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from eval_participants p where p.id = p_participant and p.staff_id = get_my_staff_id()
                 and (p.sent_at is not null or eval_self_stage(p.campaign_id)))
$$;


--
-- Name: eval_is_secretary(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_is_secretary(p_campaign uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from eval_campaigns c where c.id = p_campaign and c.secretary_id = get_my_staff_id())
$$;


--
-- Name: eval_on_commission(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_on_commission(p_campaign uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from eval_commission c where c.campaign_id = p_campaign and c.staff_id = get_my_staff_id())
$$;


--
-- Name: eval_participants_evaluator(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_participants_evaluator() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if exists (select 1 from eval_campaigns k where k.id = new.campaign_id and k.kind = 'dtv')
     and exists (select 1 from eval_commission c where c.campaign_id = new.campaign_id and c.staff_id = new.staff_id) then
    new.evaluator := 'director';
  end if;
  return new;
end $$;


--
-- Name: eval_reopen(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_reopen(p_participant uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p record;
begin
  select * into p from eval_participants where id = p_participant for update;
  if p is null or p.status <> 'scored' then raise exception 'Връща се само утвърдена, още неизпратена оценка'; end if;
  if not (eval_can_lead(p.campaign_id) or (p.evaluator = 'director' and eval_is_director())) then raise exception 'Нямате права'; end if;
  update eval_participants set status = 'pending', final_scores = null, final_total = null, finalized_at = null,
    result = null, grade = null where id = p_participant;
end $$;


--
-- Name: eval_self(uuid, jsonb, jsonb, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_self(p_participant uuid, p_scores jsonb, p_section_a jsonb, p_submit boolean DEFAULT false) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p record; c record; tot numeric; it record;
begin
  select * into p from eval_participants where id = p_participant for update;
  if p is null then raise exception 'Няма такова лице'; end if;
  select * into c from eval_campaigns where id = p.campaign_id;
  if not c.self_assess then raise exception 'В тази кампания няма самооценка'; end if;
  if c.status <> 'scoring' then raise exception 'Оценяването не е започнало или е приключило'; end if;
  if p.status <> 'pending' then raise exception 'Оценката вече е утвърдена — самооценката не може да се променя'; end if;
  if not (p.staff_id = get_my_staff_id() or eval_can_lead(c.id) or eval_is_secretary(c.id)) then raise exception 'Нямате права'; end if;
  if p_submit then
    tot := eval_total(p.criteria, coalesce(p_scores, '{}'));
  else
    tot := null;
  end if;
  update eval_participants set self_scores = coalesce(p_scores, self_scores), section_a = coalesce(p_section_a, section_a),
    self_total = case when p_submit then tot else self_total end,
    self_at = case when p_submit then now() else self_at end
    where id = p_participant;
  return tot;
end $$;


--
-- Name: eval_self_stage(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_self_stage(p_campaign uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from eval_campaigns c where c.id = p_campaign and c.self_assess and c.status <> 'setup')
$$;


--
-- Name: eval_send(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_send(p_campaign uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare n int;
begin
  if not eval_can_lead(p_campaign) then raise exception 'Нямате права'; end if;
  update eval_participants set status = 'sent', sent_at = now() where campaign_id = p_campaign and status = 'scored';
  get diagnostics n = row_count;
  return n;
end $$;


--
-- Name: eval_set_access(uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_set_access(p_staff uuid, p_kind text, p_on boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not eval_is_director() then raise exception 'Само директорът определя достъпа'; end if;
  if p_on then
    insert into eval_access (staff_id, kind, added_by) values (p_staff, p_kind, get_my_staff_id()) on conflict do nothing;
  else
    delete from eval_access where staff_id = p_staff and kind = p_kind;
  end if;
end $$;


--
-- Name: eval_staff_since(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_staff_since() RETURNS TABLE(staff_id uuid, since_year integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
  select p.staff_id, (p.neispuo->>'since_year')::int
  from pp_profile p
  where eval_is_manager() and (p.neispuo->>'since_year') ~ '^\d{4}$'
$_$;


--
-- Name: eval_start(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_start(p_campaign uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare c record;
begin
  select * into c from eval_campaigns where id = p_campaign for update;
  if c is null then raise exception 'Няма такава кампания'; end if;
  if not eval_can_lead(p_campaign) then raise exception 'Нямате права'; end if;
  if c.status <> 'setup' then raise exception 'Оценяването вече е започнало'; end if;
  if not exists (select 1 from eval_commission where campaign_id = p_campaign) then raise exception 'Посочете комисията'; end if;
  if not exists (select 1 from eval_commission where campaign_id = p_campaign and role = 'chair') then raise exception 'Посочете председател на комисията'; end if;
  if not exists (select 1 from eval_participants where campaign_id = p_campaign) then raise exception 'Добавете оценяваните'; end if;
  if exists (select 1 from eval_participants where campaign_id = p_campaign and template_id is null) then raise exception 'Има оценявани без избрана карта'; end if;
  update eval_participants p set criteria = t.criteria from eval_templates t where t.id = p.template_id and p.campaign_id = p_campaign;
  update eval_campaigns set status = 'scoring' where id = p_campaign;
end $$;


--
-- Name: eval_submitted_mine(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_submitted_mine(p_participant uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from eval_scores s where s.participant_id = p_participant
                 and s.member_id = get_my_staff_id() and s.submitted_at is not null)
$$;


--
-- Name: eval_total(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.eval_total(p_criteria jsonb, p_scores jsonb) RETURNS numeric
    LANGUAGE plpgsql IMMUTABLE
    AS $$
declare g jsonb; it jsonb; v numeric; s numeric := 0;
begin
  for g in select * from jsonb_array_elements(coalesce(p_criteria, '[]')) loop
    for it in select * from jsonb_array_elements(coalesce(g->'items', '[]')) loop
      v := nullif(p_scores->>(it->>'k'), '')::numeric;
      if v is null then raise exception 'Не е оценен критерий %', it->>'k'; end if;
      if v < 0 or v > (it->>'max')::numeric then raise exception 'Критерий %: точките са между 0 и %', it->>'k', it->>'max'; end if;
      s := s + v;
    end loop;
  end loop;
  return s;
end $$;


--
-- Name: facility_is_handler(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.facility_is_handler() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('admin', 'zdud', 'director', 'secretary')
$$;


--
-- Name: facility_mark_seen(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.facility_mark_seen() RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  update facility_issues set reporter_seen_at = now()
  where reporter_id = get_my_staff_id() and (reporter_seen_at is null or reporter_seen_at < updated_at)
$$;


--
-- Name: facility_reopen(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.facility_reopen(p_issue uuid, p_body text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not exists (select 1 from facility_issues where id = p_issue and (reporter_id = get_my_staff_id() or facility_is_handler())) then
    raise exception 'Нямате права';
  end if;
  update facility_issues set status = 'new', resolved_at = null, updated_at = now() where id = p_issue;
  insert into facility_issue_events (issue_id, author_id, kind, status, body)
  values (p_issue, get_my_staff_id(), 'reopen', 'new', nullif(trim(p_body), ''));
end $$;


--
-- Name: facility_set_status(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.facility_set_status(p_issue uuid, p_status text, p_reply text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not facility_is_handler() then raise exception 'Нямате права'; end if;
  if p_status not in ('new', 'accepted', 'done', 'cannot') then raise exception 'Невалиден статус'; end if;
  update facility_issues set
    status = p_status,
    reply = coalesce(nullif(trim(p_reply), ''), reply),
    handled_by = get_my_staff_id(),
    resolved_at = case when p_status in ('done', 'cannot') then now() else null end,
    updated_at = now()
  where id = p_issue;
  insert into facility_issue_events (issue_id, author_id, kind, status, body)
  values (p_issue, get_my_staff_id(), 'status', p_status, nullif(trim(p_reply), ''));
end $$;


--
-- Name: get_my_role(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_my_role() RETURNS public.user_role
    LANGUAGE sql SECURITY DEFINER
    AS $$
  SELECT role FROM staff_profiles WHERE user_id = auth.uid()
$$;


--
-- Name: get_my_staff_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_my_staff_id() RETURNS uuid
    LANGUAGE sql SECURITY DEFINER
    AS $$
  SELECT id FROM staff_profiles WHERE user_id = auth.uid()
$$;


--
-- Name: incident_can_see(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.incident_can_see(p_case uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select incident_is_council()
    or exists (select 1 from incident_cases c where c.id = p_case and c.reported_by = get_my_staff_id())
    or exists (select 1 from incident_participants p
               join student_enrollments e on e.student_id = p.student_id
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_teacher_assignments t on t.class_id = e.class_id and t.academic_year_id = e.academic_year_id
               where p.case_id = p_case and t.staff_id = get_my_staff_id())
$$;


--
-- Name: incident_event_after(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.incident_event_after() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.kind = 'parent' then
    update incident_cases set parents_notified = true where id = new.case_id and not parents_notified;
  end if;
  return new;
end $$;


--
-- Name: incident_is_class_teacher(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.incident_is_class_teacher() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from class_teacher_assignments t join academic_years y on y.id = t.academic_year_id and y.is_current
                 where t.staff_id = get_my_staff_id())
$$;


--
-- Name: incident_is_council(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.incident_is_council() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from staff_profiles s where s.id = get_my_staff_id() and s.is_coordinator)
    or exists (select 1 from bullying_council_members m join academic_years y on y.id = m.academic_year_id and y.is_current
               where m.staff_id = get_my_staff_id())
$$;


--
-- Name: incident_next_number(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.incident_next_number(p_year uuid) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce(max(number), 0) + 1 from incident_cases where academic_year_id is not distinct from p_year
$$;


--
-- Name: incident_set_number(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.incident_set_number() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform pg_advisory_xact_lock(hashtext('incident_cases_number'));
  select coalesce(max(number), 0) + 1 into new.number
    from incident_cases where academic_year_id is not distinct from new.academic_year_id;
  return new;
end $$;


--
-- Name: is_coordinator(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_coordinator() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  SELECT COALESCE(
    (SELECT is_coordinator FROM staff_profiles WHERE user_id = auth.uid()),
    false
  )
$$;


--
-- Name: is_site_editor(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_site_editor() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM staff_profiles
    WHERE user_id = auth.uid()
      AND role IN ('admin','director','zdud','secretary')
      AND is_active = true
  );
$$;


--
-- Name: lesson_bank_add(text, text, text, text[], text[], text[], boolean, text, text, text, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lesson_bank_add(p_title text, p_description text, p_kind text, p_subjects text[], p_levels text[], p_checks text[], p_show_name boolean, p_file_path text, p_file_name text, p_mime_type text, p_size bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_me uuid := get_my_staff_id(); v_id uuid; v_name text;
begin
  if v_me is null or not lesson_bank_can_use() then raise exception 'Нямате достъп до банката'; end if;
  if p_show_name then select first_name || ' ' || last_name into v_name from staff_profiles where id = v_me; end if;
  insert into lesson_bank_items (title, description, kind, subjects, levels, checks, author_label, file_path, file_name, mime_type, size)
  values (p_title, nullif(trim(coalesce(p_description, '')), ''), p_kind, coalesce(p_subjects, '{}'), coalesce(p_levels, '{}'),
          coalesce(p_checks, '{}'), v_name, p_file_path, p_file_name, p_mime_type, p_size)
  returning id into v_id;
  insert into lesson_bank_owners (item_id, staff_id) values (v_id, v_me);
  return v_id;
end $$;


--
-- Name: lesson_bank_can_use(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lesson_bank_can_use() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce(get_my_role()::text not in ('secretary', 'support'), false)
$$;


--
-- Name: lesson_bank_set_name(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lesson_bank_set_name(p_item uuid, p_show_name boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_me uuid := get_my_staff_id();
begin
  if not exists (select 1 from lesson_bank_owners where item_id = p_item and staff_id = v_me) then raise exception 'Не е ваш файл'; end if;
  update lesson_bank_items set author_label = case when p_show_name
    then (select first_name || ' ' || last_name from staff_profiles where id = v_me) else null end
  where id = p_item;
end $$;


--
-- Name: lesson_bank_toggle_use(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lesson_bank_toggle_use(p_item uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_me uuid := get_my_staff_id(); v_n int;
begin
  if v_me is null or not lesson_bank_can_use() then raise exception 'Нямате достъп до банката'; end if;
  if exists (select 1 from lesson_bank_uses where item_id = p_item and staff_id = v_me) then
    delete from lesson_bank_uses where item_id = p_item and staff_id = v_me;
  else
    insert into lesson_bank_uses (item_id, staff_id) values (p_item, v_me);
  end if;
  select count(*) into v_n from lesson_bank_uses where item_id = p_item;
  update lesson_bank_items set uses_count = v_n where id = p_item;
  return v_n;
end $$;


--
-- Name: log_therapist_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.log_therapist_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare me uuid := get_my_staff_id();
begin
  if new.therapist_psychologist_id is distinct from old.therapist_psychologist_id then
    insert into therapist_changes(student_id, role, old_staff_id, new_staff_id, changed_by)
    values (new.id, 'psychologist', old.therapist_psychologist_id, new.therapist_psychologist_id, me);
  end if;
  if new.therapist_speech_id is distinct from old.therapist_speech_id then
    insert into therapist_changes(student_id, role, old_staff_id, new_staff_id, changed_by)
    values (new.id, 'speech_therapist', old.therapist_speech_id, new.therapist_speech_id, me);
  end if;
  if new.therapist_rehab_id is distinct from old.therapist_rehab_id then
    insert into therapist_changes(student_id, role, old_staff_id, new_staff_id, changed_by)
    values (new.id, 'rehabilitator', old.therapist_rehab_id, new.therapist_rehab_id, me);
  end if;
  if new.therapist_rehab2_id is distinct from old.therapist_rehab2_id then
    insert into therapist_changes(student_id, role, old_staff_id, new_staff_id, changed_by)
    values (new.id, 'rehabilitator', old.therapist_rehab2_id, new.therapist_rehab2_id, me);
  end if;
  return new;
end $$;


--
-- Name: mtg_can_edit(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_can_edit(p_meeting uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from mtg_meetings m where m.id = p_meeting and m.status <> 'final'
    and (mtg_is_manager() or m.chair_id = get_my_staff_id() or m.secretary_id = get_my_staff_id()))
$$;


--
-- Name: mtg_can_read(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_can_read(p_meeting uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from mtg_meetings m where m.id = p_meeting and (
    m.status = 'final' or mtg_is_manager() or m.chair_id = get_my_staff_id()
    or m.secretary_id = get_my_staff_id() or m.created_by = get_my_staff_id()))
$$;


--
-- Name: mtg_can_read_agenda(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_can_read_agenda(p_meeting uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select mtg_can_read(p_meeting) or exists (select 1 from mtg_meetings m where m.id = p_meeting and m.status = 'planned')
$$;


--
-- Name: mtg_dec_report(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_dec_report(p_dec uuid, p_report text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare d record;
begin
  select x.*, m.status as mstatus into d from mtg_decisions x join mtg_meetings m on m.id = x.meeting_id where x.id = p_dec for update of x;
  if not found then raise exception 'Няма такова решение'; end if;
  if d.mstatus <> 'final' then raise exception 'Протоколът още не е окончателен'; end if;
  if d.responsible_id is distinct from get_my_staff_id() and not mtg_is_manager() then raise exception 'Отчита отговорникът'; end if;
  if coalesce(trim(p_report), '') = '' then raise exception 'Опишете какво е направено'; end if;
  update mtg_decisions set task_status = 'reported', report = trim(p_report), reported_at = now() where id = p_dec;
end $$;


--
-- Name: mtg_dec_review(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_dec_review(p_dec uuid, p_status text, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not mtg_is_manager() then raise exception 'Нямате права'; end if;
  if p_status not in ('open', 'done', 'not_done') then raise exception 'Невалиден статус'; end if;
  update mtg_decisions set task_status = p_status, review_note = nullif(trim(coalesce(p_note, '')), ''),
    reviewed_at = case when p_status = 'open' then null else now() end where id = p_dec;
  if not found then raise exception 'Няма такова решение'; end if;
end $$;


--
-- Name: mtg_finalize(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_finalize(p_meeting uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare m record; n int;
begin
  select * into m from mtg_meetings where id = p_meeting for update;
  if m is null then raise exception 'Няма такова заседание'; end if;
  if m.status = 'final' then raise exception 'Протоколът вече е вписан в Книгата'; end if;
  if not (mtg_is_manager() or m.chair_id = get_my_staff_id() or m.secretary_id = get_my_staff_id()) then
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


--
-- Name: mtg_is_manager(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_is_manager() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('director', 'zdud', 'admin')
$$;


--
-- Name: mtg_meetings_defaults(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_meetings_defaults() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.academic_year_id is null then
    select id into new.academic_year_id from academic_years
      where new.meeting_date between start_date and end_date order by start_date desc limit 1;
    if new.academic_year_id is null then
      select id into new.academic_year_id from academic_years where is_current limit 1;
    end if;
  end if;
  return new;
end $$;


--
-- Name: mtg_meetings_lock(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_meetings_lock() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare keep text[] := array['scan_path', 'updated_at'];
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if new.status = 'final' then raise exception 'Новото заседание не може да е с окончателен протокол'; end if;
    new.meeting_no := null;
    return new;
  end if;
  if current_setting('mtg.system', true) = '1' then return new; end if;
  if old.status = 'final' then
    if (to_jsonb(new) - keep) <> (to_jsonb(old) - keep) then
      raise exception 'Окончателният протокол не се редактира — използвайте „Поправка“';
    end if;
  elsif new.status = 'final' then
    raise exception 'Протоколът става окончателен само с бутона „Впиши в Книгата“';
  elsif new.meeting_no is distinct from old.meeting_no then
    raise exception 'Номерът се определя при вписването в Книгата';
  end if;
  return new;
end $$;


--
-- Name: mtg_reopen(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mtg_reopen(p_meeting uuid, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare m record;
begin
  if not mtg_is_manager() then raise exception 'Поправка прави само ръководството'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Посочете мотив за поправката'; end if;
  select * into m from mtg_meetings where id = p_meeting for update;
  if m is null or m.status <> 'final' then raise exception 'Протоколът не е окончателен'; end if;
  perform set_config('mtg.system', '1', true);
  update mtg_meetings set status = 'held', amended_at = now(),
    amend_note = trim(both E'\n' from coalesce(amend_note || E'\n', '') || to_char(now() at time zone 'Europe/Sofia', 'DD.MM.YYYY') || ': ' || trim(p_note))
    where id = p_meeting;
  perform set_config('mtg.system', '0', true);
end $$;


--
-- Name: neispuo_import_staff(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.neispuo_import_staff(p_rows jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  r jsonb; s jsonb; st jsonb; sid uuid; n int := 0;
begin
  if coalesce(get_my_role()::text, '') not in ('admin', 'director', 'zdud') then
    raise exception 'Нямате права за импорт на данни за персонала';
  end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    sid := (r->>'staff_id')::uuid;
    if sid is null or not exists (select 1 from staff_profiles where id = sid) then continue; end if;
    s := coalesce(r->'set', '{}'::jsonb);
    st := coalesce(r->'staff', '{}'::jsonb);

    if nullif(r->>'neispuo_id', '') is not null then
      update staff_profiles set neispuo_id = null where lower(neispuo_id) = lower(r->>'neispuo_id') and id <> sid;
      update staff_profiles set neispuo_id = r->>'neispuo_id' where id = sid;
    end if;
    if st ? 'position' then update staff_profiles set position = st->>'position' where id = sid; end if;
    if st ? 'phone' then update staff_profiles set phone = st->>'phone' where id = sid; end if;

    insert into pp_profile (staff_id) values (sid) on conflict (staff_id) do nothing;
    update pp_profile set
      education     = case when s ? 'education' then coalesce(s->'education', '[]'::jsonb) else education end,
      specialty     = case when s ? 'specialty' then s->>'specialty' else specialty end,
      teacher_q     = case when s ? 'teacher_q' then (s->>'teacher_q')::boolean else teacher_q end,
      other_q       = case when s ? 'other_q' then s->>'other_q' else other_q end,
      pks           = case when s ? 'pks' then s->>'pks' else pks end,
      work_since    = case when s ? 'work_since' then (s->>'work_since')::date else work_since end,
      teacher_since = case when s ? 'teacher_since' then (s->>'teacher_since')::date else teacher_since end,
      years_extra   = case when s ? 'years_extra' then nullif(s->'years_extra', 'null'::jsonb) else years_extra end,
      neispuo       = coalesce(r->'neispuo', neispuo),
      updated_at    = now()
    where staff_id = sid;
    n := n + 1;
  end loop;
  return n;
end $$;


--
-- Name: passport_can_edit(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.passport_can_edit(p_student uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from staff_profiles where id = get_my_staff_id() and is_coordinator)
    -- терапевтите, които работят с детето
    or exists (select 1 from students s where s.id = p_student and get_my_staff_id() in (
         s.therapist_psychologist_id, s.therapist_speech_id, s.therapist_rehab_id, s.therapist_rehab2_id))
    -- ЕПЛР екипът за текущата година
    or exists (select 1 from eplr_teams t join academic_years y on y.id = t.academic_year_id and y.is_current
               where t.student_id = p_student and get_my_staff_id() in (
                 t.psychologist_id, t.speech_therapist_id, t.rehabilitator_id, t.class_teacher_id))
    -- класният ръководител на паралелката на детето
    or exists (select 1 from student_enrollments e
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_teacher_assignments c on c.class_id = e.class_id and c.academic_year_id = e.academic_year_id
               where e.student_id = p_student and c.staff_id = get_my_staff_id())
$$;


--
-- Name: portfolio_can_edit(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.portfolio_can_edit(p_post uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from portfolio_posts p
    where p.id = p_post and (
      p.author_id = get_my_staff_id()
      or get_my_role() in ('admin', 'zdud', 'director')
      or (p.kind = 'project' and exists (
        select 1 from portfolio_post_classes pc
        join class_teacher_assignments cta on cta.class_id = pc.class_id
        where pc.post_id = p.id and cta.staff_id = get_my_staff_id()))
      or (p.kind = 'project' and exists (
        select 1 from portfolio_post_groups pg
        join coud_groups g on g.id = pg.group_id
        where pg.post_id = p.id and g.teacher_id = get_my_staff_id()))
      or (p.kind in ('project', 'event') and exists (
        select 1 from portfolio_post_staff ps
        where ps.post_id = p.id and ps.staff_id = get_my_staff_id()))
    ))
$$;


--
-- Name: portfolio_can_see(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.portfolio_can_see(p_post uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from portfolio_posts p
    where p.id = p_post and (
      p.is_shared
      or p.author_id = get_my_staff_id()
      or (p.kind = 'project' and exists (
        select 1 from portfolio_post_classes pc
        join class_teacher_assignments cta on cta.class_id = pc.class_id
        where pc.post_id = p.id and cta.staff_id = get_my_staff_id()))
    ))
$$;


--
-- Name: portfolio_set_site_status(uuid, text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.portfolio_set_site_status(p_post uuid, p_status text, p_news uuid DEFAULT NULL::uuid, p_reply text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if get_my_role() not in ('admin', 'zdud', 'director', 'secretary') then raise exception 'Нямате права'; end if;
  if p_status not in ('requested', 'published', 'declined') then raise exception 'Невалиден статус'; end if;
  update portfolio_posts set
    site_status = p_status,
    site_news_id = coalesce(p_news, site_news_id),
    site_reply = case when p_status = 'declined' then p_reply else site_reply end,
    site_published_at = case when p_status = 'published' then now() else site_published_at end
  where id = p_post;
end $$;


--
-- Name: pp_can_see_item(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pp_can_see_item(p_item uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from pp_items i where i.id = p_item and (
    i.staff_id = get_my_staff_id() or i.created_by = get_my_staff_id()
    or i.visibility = 'colleagues'
    or (i.visibility = 'managers' and (pp_is_manager() or pp_commission_sees(i.staff_id)))
    or pp_linked_visible(i.id)))
$$;


--
-- Name: pp_commission_sees(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pp_commission_sees(p_staff uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from eval_participants p join eval_campaigns c on c.id = p.campaign_id
                 where p.staff_id = p_staff and c.kind = 'attest' and c.status <> 'closed' and pp_eval_viewer(c.id))
$$;


--
-- Name: pp_eval_viewer(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pp_eval_viewer(p_campaign uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select eval_is_manager() or eval_on_commission(p_campaign) or eval_is_secretary(p_campaign)
$$;


--
-- Name: pp_evidence(uuid, date, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pp_evidence(p_staff uuid, p_from date, p_to date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare checks jsonb := '[]'; counts jsonb; evals jsonb := '[]';
begin
  if not (p_staff = get_my_staff_id() or pp_is_manager() or pp_commission_sees(p_staff)) then raise exception 'Нямате права'; end if;
  if to_regclass('public.control_checks') is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', k.id, 'date', k.check_date, 'book_no', k.book_no, 'subject', k.subject,
        'inspector', (select s.first_name || ' ' || s.last_name from staff_profiles s where s.id = k.inspector_id),
        'strengths', k.strengths, 'conclusions', k.conclusions) order by k.check_date desc), '[]')
      into checks
      from control_check_staff cs join control_checks k on k.id = cs.check_id
     where cs.staff_id = p_staff and k.status = 'signed' and k.check_date between p_from and p_to;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'kind', c.kind, 'total', p.final_total, 'result', p.result,
      'grade', coalesce(p.employer_grade, p.grade), 'at', coalesce(p.employer_at, p.acked_at, p.finalized_at)) order by c.created_at desc), '[]')
    into evals
    from eval_participants p join eval_campaigns c on c.id = p.campaign_id
   where p.staff_id = p_staff and p.final_total is not null and p.sent_at is not null
     and coalesce(p.finalized_at, p.created_at)::date between p_from and p_to + 365;
  counts := jsonb_build_array(
    jsonb_build_object('k', 'portfolio', 'l', 'Публикации в „Портфолио“', 'n', eval_count('portfolio_posts', 'author_id', 'coalesce(event_date, created_at::date)', p_staff, p_from, p_to)),
    jsonb_build_object('k', 'site', 'l', '…от тях на сайта', 'n', eval_count('portfolio_posts', 'author_id', 'coalesce(event_date, created_at::date)', p_staff, p_from, p_to, 'site_published_at is not null')),
    jsonb_build_object('k', 'materials', 'l', 'Споделени материали', 'n', eval_count('materials', 'uploaded_by', 'created_at', p_staff, p_from, p_to)),
    jsonb_build_object('k', 'room', 'l', 'Публикации в класната стая', 'n', eval_count('class_room_posts', 'author_id', 'created_at', p_staff, p_from, p_to)),
    jsonb_build_object('k', 'dtt', 'l', 'Сесии ABA (DTT)', 'n', eval_count('dtt_sessions', 'staff_id', 'held_on', p_staff, p_from, p_to)),
    jsonb_build_object('k', 'pecs', 'l', 'Сесии PECS', 'n', eval_count('pecs_sessions', 'staff_id', 'held_on', p_staff, p_from, p_to)),
    jsonb_build_object('k', 'remelka', 'l', 'Сесии „Ремелка“', 'n', eval_count('remelka_sessions', 'staff_id', 'held_on', p_staff, p_from, p_to)),
    jsonb_build_object('k', 'dev', 'l', 'Оценки на развитието', 'n', eval_count('dev_assessments', 'assessor_id', 'assessed_on', p_staff, p_from, p_to)),
    jsonb_build_object('k', 'motor', 'l', 'Двигателни оценки', 'n', eval_count('motor_sessions', 'assessor_id', 'assessed_on', p_staff, p_from, p_to))
  );
  return jsonb_build_object('from', p_from, 'to', p_to, 'checks', checks, 'counts', counts, 'evals', evals);
end $$;


--
-- Name: pp_is_manager(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pp_is_manager() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('director', 'zdud', 'admin')
$$;


--
-- Name: pp_linked_visible(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pp_linked_visible(p_item uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from pp_eval_links l where l.item_id = p_item and pp_eval_viewer(eval_campaign_of(l.participant_id)))
$$;


--
-- Name: pp_owns_item(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pp_owns_item(p_item uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from pp_items i where i.id = p_item and (i.staff_id = get_my_staff_id() or pp_is_manager()))
$$;


--
-- Name: set_class_eplr_teacher_only(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_class_eplr_teacher_only(p_class uuid, p_value boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not (
    get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from staff_profiles where id = get_my_staff_id() and is_coordinator)
  ) then
    raise exception 'Нямате право да променяте ЕПЛР режима на паралелката';
  end if;
  update public.classes set eplr_class_teacher_only = coalesce(p_value, false) where id = p_class;
end $$;


--
-- Name: site_audit_log(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.site_audit_log() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  r jsonb; o jsonb; who uuid; sid uuid; sname text; t text;
begin
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  -- само пренареждане (sort_order) или служебно поле не се записва
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    if (r - 'sort_order' - 'updated_at') = (o - 'sort_order' - 'updated_at') then return null; end if;
  end if;
  begin who := auth.uid(); exception when others then who := null; end;
  if who is not null then
    select id, first_name || ' ' || last_name into sid, sname from staff_profiles where user_id = who limit 1;
  end if;
  t := coalesce(r->>'title', r->>'name', r->>'key', r->>'caption', '');
  if tg_table_name = 'site_team' then
    select first_name || ' ' || last_name into t from staff_profiles where id = (r->>'staff_id')::uuid;
  end if;
  insert into site_audit (staff_id, staff_name, tbl, op, title, ref_id)
  values (sid, coalesce(sname, 'система'), tg_table_name, lower(tg_op), left(coalesce(t, ''), 200),
          coalesce(r->>'id', r->>'key', r->>'staff_id'));
  return null;
end $$;


--
-- Name: sync_therapist_to_eplr(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_therapist_to_eplr() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  current_year_id uuid;
BEGIN
  -- Текущата учебна година
  SELECT id INTO current_year_id FROM academic_years WHERE is_current = true LIMIT 1;
  IF current_year_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Гарантираме, че има ЕПЛР ред за детето (ако липсва — създаваме)
  INSERT INTO eplr_teams (student_id, academic_year_id)
  VALUES (NEW.id, current_year_id)
  ON CONFLICT (student_id, academic_year_id) DO NOTHING;

  -- Обновяваме терапевтите в ЕПЛР от полетата на ученика
  UPDATE eplr_teams
  SET
    psychologist_id    = NEW.therapist_psychologist_id,
    speech_therapist_id = NEW.therapist_speech_id,
    rehabilitator_id   = NEW.therapist_rehab_id
  WHERE student_id = NEW.id
    AND academic_year_id = current_year_id;

  RETURN NEW;
END;
$$;


--
-- Name: template_downloaded(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.template_downloaded(p_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  update document_templates set download_count = download_count + 1 where id = p_id
$$;


--
-- Name: update_student_personal(uuid, text, text, text, date, uuid, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_student_personal(sid uuid, p_first_name text, p_middle_name text, p_last_name text, p_birth_date date, p_sending_school_id uuid, p_external_class text, p_external_class_letter text, p_is_traveling boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not public.can_edit_student_guardians(sid) then
    raise exception 'permission denied: нямате права да редактирате данните на това дете';
  end if;
  if coalesce(trim(p_first_name), '') = '' or coalesce(trim(p_last_name), '') = '' then
    raise exception 'Името и фамилията са задължителни';
  end if;
  update students set
    first_name = trim(p_first_name),
    middle_name = nullif(trim(coalesce(p_middle_name, '')), ''),
    last_name = trim(p_last_name),
    birth_date = p_birth_date,
    sending_school_id = p_sending_school_id,
    external_class = nullif(trim(coalesce(p_external_class, '')), ''),
    external_class_letter = nullif(lower(trim(coalesce(p_external_class_letter, ''))), ''),
    is_traveling = coalesce(p_is_traveling, false)
  where id = sid;
end;
$$;


--
-- Name: update_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;


--
-- Name: visit_booking_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.visit_booking_check() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare c record; n int; pm boolean;
begin
  select * into c from visit_campaigns where id = new.campaign_id;
  if c is null then raise exception 'Няма такава проверка'; end if;
  if new.date < c.date_from or new.date > c.date_to then raise exception 'Денят е извън периода'; end if;
  if new.date = any(c.excluded_dates) then raise exception 'В този ден няма посещения'; end if;
  if extract(isodow from new.date) > 5 then raise exception 'Денят не е работен'; end if;
  pm := new.period >= 21;   -- ЦОУД часовете (21–26) са следобедните
  if pm then
    if cardinality(c.slot_periods_pm) > 0 and not (new.period = any(c.slot_periods_pm)) then raise exception 'Този час не е за посещения'; end if;
    select count(*) into n from visit_bookings b where b.campaign_id = new.campaign_id and b.date = new.date and b.period >= 21 and b.id <> new.id;
    if n >= c.per_day_pm then raise exception 'Следобедният час в този ден вече е зает — изберете друг ден'; end if;
  else
    if cardinality(c.slot_periods) > 0 and not (new.period = any(c.slot_periods)) then raise exception 'Този час не е за посещения'; end if;
    select count(*) into n from visit_bookings b where b.campaign_id = new.campaign_id and b.date = new.date and b.period < 21 and b.id <> new.id;
    if n >= c.per_day then raise exception 'Денят вече е зает — изберете друг'; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;


--
-- Name: visit_is_mgmt(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.visit_is_mgmt() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
$$;


--
-- Name: visit_slots(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.visit_slots(p_campaign uuid) RETURNS TABLE(date date, period integer, mine boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select b.date, b.period, b.staff_id = get_my_staff_id() from visit_bookings b where b.campaign_id = p_campaign
$$;


--
-- Name: visual_schedule_can_edit(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.visual_schedule_can_edit(p_class uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from class_teacher_assignments a
               where a.class_id = p_class and a.staff_id = get_my_staff_id())
    or exists (select 1 from schedule_slots s join class_schedules cs on cs.id = s.schedule_id
               where cs.class_id = p_class and s.staff_id = get_my_staff_id())
$$;


--
-- Name: works_with_student(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.works_with_student(p_student uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select get_my_role()::text in ('admin', 'zdud', 'director')
    or exists (select 1 from staff_profiles where id = get_my_staff_id() and is_coordinator)
    or exists (select 1 from students s where s.id = p_student and get_my_staff_id() in (
         s.therapist_psychologist_id, s.therapist_speech_id, s.therapist_rehab_id, s.therapist_rehab2_id))
    or exists (select 1 from eplr_teams t join academic_years y on y.id = t.academic_year_id and y.is_current
               where t.student_id = p_student and get_my_staff_id() in (
                 t.psychologist_id, t.speech_therapist_id, t.rehabilitator_id, t.class_teacher_id))
    -- класен на паралелката
    or exists (select 1 from student_enrollments e
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_teacher_assignments c on c.class_id = e.class_id and c.academic_year_id = e.academic_year_id
               where e.student_id = p_student and c.staff_id = get_my_staff_id())
    -- има часове в паралелката
    or exists (select 1 from student_enrollments e
               join academic_years y on y.id = e.academic_year_id and y.is_current
               join class_schedules cs on cs.class_id = e.class_id and cs.academic_year_id = e.academic_year_id
               join schedule_slots sl on sl.schedule_id = cs.id
               where e.student_id = p_student and sl.staff_id = get_my_staff_id())
    -- ИФО часове с детето
    or exists (select 1 from teacher_ifo_slots f join academic_years y on y.id = f.academic_year_id and y.is_current
               where f.student_id = p_student and f.teacher_id = get_my_staff_id())
    -- възпитател на ЦОУД групата му
    or exists (select 1 from coud_enrollments ce
               join coud_groups g on g.id = ce.coud_group_id
               join academic_years y on y.id = ce.academic_year_id and y.is_current
               where ce.student_id = p_student and g.teacher_id = get_my_staff_id())
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: abc_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.abc_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    occurred_on date DEFAULT CURRENT_DATE NOT NULL,
    occurred_time time without time zone,
    place text,
    antecedent text NOT NULL,
    behavior text NOT NULL,
    consequence text NOT NULL,
    intensity smallint NOT NULL,
    note text,
    staff_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT abc_records_intensity_check CHECK (((intensity >= 1) AND (intensity <= 5)))
);


--
-- Name: absence_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.absence_entries (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    monthly_absence_id uuid,
    student_id uuid,
    subject text NOT NULL,
    planned_hours integer DEFAULT 0,
    realized_hours integer DEFAULT 0,
    reason text,
    compensation text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: academic_calendar_days; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_calendar_days (
    date date NOT NULL,
    academic_year_id uuid,
    term smallint,
    is_school_day boolean DEFAULT true NOT NULL,
    week_number smallint,
    day_of_week smallint,
    notes text,
    spontaneous boolean DEFAULT false NOT NULL,
    CONSTRAINT academic_calendar_days_term_check CHECK ((term = ANY (ARRAY[1, 2])))
);


--
-- Name: academic_years; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_years (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    name text NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    is_current boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: announcement_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.announcement_reads (
    announcement_id uuid NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    read_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: announcements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.announcements (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    created_by uuid,
    target_roles public.user_role[] DEFAULT '{}'::public.user_role[],
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    expires_at timestamp with time zone,
    show_popup boolean DEFAULT false NOT NULL
);


--
-- Name: bullying_council_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bullying_council_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid,
    staff_id uuid,
    name text NOT NULL,
    "position" text,
    is_chair boolean DEFAULT false NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: bullying_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bullying_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid,
    category text DEFAULT 'other'::text NOT NULL,
    name text NOT NULL,
    path text NOT NULL,
    size bigint,
    mime_type text,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    description text
);


--
-- Name: bullying_protocols; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bullying_protocols (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid,
    number integer NOT NULL,
    date date NOT NULL,
    kind text DEFAULT 'general'::text NOT NULL,
    agenda text,
    decisions text,
    student_name text,
    group_name text,
    level text,
    measures text,
    file_url text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: cal_event_attendees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cal_event_attendees (
    event_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    response text DEFAULT 'pending'::text NOT NULL,
    note text,
    responded_at timestamp with time zone,
    CONSTRAINT cal_event_attendees_response_check CHECK ((response = ANY (ARRAY['pending'::text, 'yes'::text, 'no'::text, 'maybe'::text])))
);


--
-- Name: cal_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cal_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid DEFAULT public.get_my_staff_id() NOT NULL,
    title text NOT NULL,
    description text,
    location text,
    online_url text,
    category text DEFAULT 'event'::text NOT NULL,
    color text,
    all_day boolean DEFAULT false NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    recur_freq text DEFAULT 'none'::text NOT NULL,
    recur_interval integer DEFAULT 1 NOT NULL,
    recur_weekdays integer[],
    recur_until date,
    exdates date[] DEFAULT '{}'::date[] NOT NULL,
    visibility text DEFAULT 'private'::text NOT NULL,
    roles text[] DEFAULT '{}'::text[] NOT NULL,
    remind_days integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cal_events_category_check CHECK ((category = ANY (ARRAY['meeting'::text, 'council'::text, 'deadline'::text, 'event'::text, 'training'::text, 'inspection'::text, 'parents'::text, 'holiday'::text, 'personal'::text, 'other'::text]))),
    CONSTRAINT cal_events_check CHECK ((ends_at >= starts_at)),
    CONSTRAINT cal_events_recur_freq_check CHECK ((recur_freq = ANY (ARRAY['none'::text, 'daily'::text, 'weekly'::text, 'monthly'::text, 'yearly'::text]))),
    CONSTRAINT cal_events_recur_interval_check CHECK (((recur_interval >= 1) AND (recur_interval <= 52))),
    CONSTRAINT cal_events_title_check CHECK ((length(TRIM(BOTH FROM title)) > 0)),
    CONSTRAINT cal_events_visibility_check CHECK ((visibility = ANY (ARRAY['private'::text, 'managers'::text, 'staff'::text, 'roles'::text])))
);


--
-- Name: calendar_deadlines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_deadlines (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    academic_year_id uuid,
    title text NOT NULL,
    deadline_date date NOT NULL,
    doc_type public.document_type,
    color text DEFAULT 'yellow'::text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: class_project_classes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_project_classes (
    project_id uuid NOT NULL,
    class_id uuid NOT NULL
);


--
-- Name: class_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid,
    title text NOT NULL,
    ideas text,
    activities text,
    goals text,
    period_from date,
    period_to date,
    status text DEFAULT 'idea'::text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: class_room_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_room_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    student_id uuid NOT NULL,
    token uuid DEFAULT gen_random_uuid() NOT NULL,
    revoked_at timestamp with time zone,
    first_visit_at timestamp with time zone,
    last_visit_at timestamp with time zone,
    visit_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: class_room_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_room_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    post_id uuid NOT NULL,
    room_id uuid NOT NULL,
    member_id uuid NOT NULL,
    from_parent boolean DEFAULT false NOT NULL,
    author_id uuid,
    kind text DEFAULT 'text'::text NOT NULL,
    body text,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT class_room_messages_body_check CHECK (((body IS NULL) OR (length(body) <= 500))),
    CONSTRAINT class_room_messages_kind_check CHECK ((kind = ANY (ARRAY['ok'::text, 'unclear'::text, 'resend'::text, 'text'::text])))
);


--
-- Name: class_room_posts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_room_posts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    student_id uuid,
    author_id uuid,
    subject text,
    body text,
    link_url text,
    file_path text,
    file_name text,
    material_id uuid,
    hidden_at timestamp with time zone,
    hidden_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: class_room_visits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_room_visits (
    id bigint NOT NULL,
    room_id uuid NOT NULL,
    member_id uuid NOT NULL,
    visited_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: class_room_visits_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.class_room_visits ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.class_room_visits_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: class_rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    class_id uuid NOT NULL,
    academic_year_id uuid,
    from_date date NOT NULL,
    to_date date NOT NULL,
    reason text,
    closed_at timestamp with time zone,
    closed_by uuid,
    to_date_before_close date,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT class_rooms_check CHECK ((to_date >= from_date))
);


--
-- Name: class_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid NOT NULL,
    term smallint DEFAULT 1 NOT NULL,
    class_id uuid,
    student_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT one_holder CHECK ((((class_id IS NOT NULL) AND (student_id IS NULL)) OR ((class_id IS NULL) AND (student_id IS NOT NULL))))
);


--
-- Name: class_teacher_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_teacher_assignments (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    staff_id uuid,
    class_id uuid,
    academic_year_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: classes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.classes (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    name text NOT NULL,
    academic_year_id uuid,
    created_at timestamp with time zone DEFAULT now(),
    outreach_location text,
    eplr_class_teacher_only boolean DEFAULT false NOT NULL
);


--
-- Name: committee_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.committee_members (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    committee_id uuid,
    staff_id uuid,
    role text
);


--
-- Name: committee_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.committee_sessions (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    committee_id uuid,
    session_date date NOT NULL,
    agenda text,
    protocol text,
    decisions text,
    deadline date,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: committees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.committees (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    name text NOT NULL,
    description text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: contracts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contracts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    number text NOT NULL,
    date date DEFAULT CURRENT_DATE NOT NULL,
    counterparty text NOT NULL,
    subject text NOT NULL,
    start_date date,
    end_date date,
    description text,
    file_url text,
    file_name text,
    student_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: control_book_closures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.control_book_closures (
    academic_year_id uuid NOT NULL,
    closed_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_by uuid,
    records integer DEFAULT 0 NOT NULL
);


--
-- Name: control_check_staff; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.control_check_staff (
    check_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    acked_at timestamp with time zone,
    objection text,
    objection_at timestamp with time zone,
    self_requested_at timestamp with time zone,
    self_assessment jsonb,
    self_assessed_at timestamp with time zone
);


--
-- Name: control_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.control_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid,
    inspector_id uuid NOT NULL,
    inspector_title text,
    template_id uuid,
    visit_booking_id uuid,
    kind text DEFAULT 'current'::text NOT NULL,
    focus text DEFAULT 'pedagogical'::text NOT NULL,
    form text DEFAULT 'observation'::text NOT NULL,
    planned boolean DEFAULT true NOT NULL,
    announced boolean DEFAULT true NOT NULL,
    check_date date DEFAULT CURRENT_DATE NOT NULL,
    subject text DEFAULT ''::text NOT NULL,
    purpose text,
    basis text,
    method text,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    criteria jsonb DEFAULT '[]'::jsonb NOT NULL,
    findings jsonb DEFAULT '{}'::jsonb NOT NULL,
    findings_text text,
    strengths text,
    conclusions text,
    status text DEFAULT 'draft'::text NOT NULL,
    book_no integer,
    signed_at timestamp with time zone,
    scan_path text,
    voided_reason text,
    voided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    follow_up_of uuid,
    evidence jsonb,
    plan_item_id uuid,
    scale integer DEFAULT 3 NOT NULL,
    CONSTRAINT control_checks_focus_check CHECK ((focus = ANY (ARRAY['pedagogical'::text, 'administrative'::text]))),
    CONSTRAINT control_checks_form_check CHECK ((form = ANY (ARRAY['thematic'::text, 'current'::text, 'observation'::text, 'study'::text]))),
    CONSTRAINT control_checks_kind_check CHECK ((kind = ANY (ARRAY['preliminary'::text, 'current'::text, 'follow_up'::text]))),
    CONSTRAINT control_checks_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'signed'::text, 'voided'::text])))
);


--
-- Name: control_inspectors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.control_inspectors (
    staff_id uuid NOT NULL,
    added_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: control_plan_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.control_plan_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    month integer NOT NULL,
    kind text DEFAULT 'current'::text NOT NULL,
    focus text DEFAULT 'pedagogical'::text NOT NULL,
    form text DEFAULT 'observation'::text NOT NULL,
    subject text NOT NULL,
    scope text,
    template_id uuid,
    target integer DEFAULT 1 NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT control_plan_items_focus_check CHECK ((focus = ANY (ARRAY['pedagogical'::text, 'administrative'::text]))),
    CONSTRAINT control_plan_items_form_check CHECK ((form = ANY (ARRAY['thematic'::text, 'current'::text, 'observation'::text, 'study'::text]))),
    CONSTRAINT control_plan_items_kind_check CHECK ((kind = ANY (ARRAY['preliminary'::text, 'current'::text, 'follow_up'::text]))),
    CONSTRAINT control_plan_items_month_check CHECK (((month >= 1) AND (month <= 12))),
    CONSTRAINT control_plan_items_target_check CHECK (((target >= 1) AND (target <= 200)))
);


--
-- Name: control_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.control_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    owner_title text,
    analysis text,
    goals text,
    objects text,
    methods text,
    reporting text,
    status text DEFAULT 'draft'::text NOT NULL,
    order_ref text,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT control_plans_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'approved'::text])))
);


--
-- Name: control_recommendations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.control_recommendations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    check_id uuid NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    text text NOT NULL,
    due_date date,
    responsible_id uuid,
    status text DEFAULT 'open'::text NOT NULL,
    report text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reported_at timestamp with time zone,
    review_note text,
    reviewed_at timestamp with time zone,
    verified_in uuid,
    CONSTRAINT control_recommendations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'reported'::text, 'done'::text, 'not_done'::text])))
);


--
-- Name: control_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.control_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text,
    name text NOT NULL,
    kind text DEFAULT 'current'::text NOT NULL,
    focus text DEFAULT 'pedagogical'::text NOT NULL,
    form text DEFAULT 'observation'::text NOT NULL,
    subject text,
    purpose text,
    method text,
    details text[] DEFAULT '{}'::text[] NOT NULL,
    criteria jsonb DEFAULT '[]'::jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    scale integer DEFAULT 3 NOT NULL,
    CONSTRAINT control_templates_focus_check CHECK ((focus = ANY (ARRAY['pedagogical'::text, 'administrative'::text]))),
    CONSTRAINT control_templates_form_check CHECK ((form = ANY (ARRAY['thematic'::text, 'current'::text, 'observation'::text, 'study'::text]))),
    CONSTRAINT control_templates_kind_check CHECK ((kind = ANY (ARRAY['preliminary'::text, 'current'::text, 'follow_up'::text])))
);


--
-- Name: coordinating_team; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coordinating_team (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    academic_year_id uuid NOT NULL,
    role_in_team text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: coordinating_team_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coordinating_team_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    doc_type text DEFAULT 'other'::text,
    file_url text NOT NULL,
    file_name text NOT NULL,
    file_size bigint,
    academic_year_id uuid,
    description text,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: coordinating_team_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coordinating_team_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid NOT NULL,
    session_date date NOT NULL,
    agenda text,
    protocol text,
    decisions text,
    deadline date,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: correspondence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.correspondence (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    number text NOT NULL,
    date date DEFAULT CURRENT_DATE NOT NULL,
    direction text NOT NULL,
    nomenclature_item text,
    from_whom text,
    to_whom text,
    subject text NOT NULL,
    doc_date date,
    deadline date,
    resolution text,
    receive_method text,
    send_method text,
    reply_to text,
    description text,
    file_url text,
    file_name text,
    status text DEFAULT 'active'::text,
    cancel_reason text,
    student_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    folder_index text,
    folder_number integer,
    request_type text,
    staff_id uuid,
    seq integer,
    is_reserved boolean DEFAULT false NOT NULL,
    CONSTRAINT correspondence_direction_check CHECK ((direction = ANY (ARRAY['incoming'::text, 'outgoing'::text, 'internal'::text]))),
    CONSTRAINT correspondence_status_check CHECK ((status = ANY (ARRAY['active'::text, 'cancelled'::text])))
);


--
-- Name: coud_enrollments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coud_enrollments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid,
    coud_group_id uuid,
    academic_year_id uuid,
    confirmed boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: coud_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coud_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    academic_year_id uuid,
    teacher_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: council_acks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.council_acks (
    set_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    acked_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: council_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.council_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    set_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    path text NOT NULL,
    size bigint,
    mime_type text,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: council_sets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.council_sets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    event_date date,
    is_archived boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    event_time time without time zone
);


--
-- Name: curriculum_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.curriculum_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid NOT NULL,
    holder_label text NOT NULL,
    class_id uuid,
    coud_group_id uuid,
    subject text NOT NULL,
    hours_t1 numeric(4,1) DEFAULT 0 NOT NULL,
    weeks_t1 smallint DEFAULT 0 NOT NULL,
    hours_t2 numeric(4,1) DEFAULT 0 NOT NULL,
    weeks_t2 smallint DEFAULT 0 NOT NULL,
    total_hours numeric(6,1) DEFAULT 0 NOT NULL,
    students smallint,
    teacher_name text,
    staff_id uuid,
    imported_at timestamp with time zone DEFAULT now() NOT NULL,
    imported_by uuid,
    individual boolean DEFAULT false NOT NULL,
    subject_norm smallint DEFAULT 21 NOT NULL,
    study_mode text
);


--
-- Name: curriculum_name_map; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.curriculum_name_map (
    kind text NOT NULL,
    source_name text NOT NULL,
    target_id uuid NOT NULL,
    CONSTRAINT curriculum_name_map_kind_check CHECK ((kind = ANY (ARRAY['staff'::text, 'class'::text, 'coud'::text, 'subject'::text])))
);


--
-- Name: declaration_edits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.declaration_edits (
    staff_id uuid NOT NULL,
    period_from date NOT NULL,
    period_to date NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dev_assessments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dev_assessments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    academic_year_id uuid,
    assessed_on date DEFAULT CURRENT_DATE NOT NULL,
    kind text DEFAULT 'current'::text NOT NULL,
    assessor_id uuid,
    notes jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dev_assessments_kind_check CHECK ((kind = ANY (ARRAY['entry'::text, 'mid'::text, 'exit'::text, 'current'::text])))
);


--
-- Name: dev_gas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dev_gas (
    target_id uuid NOT NULL,
    assessment_id uuid NOT NULL,
    gas smallint NOT NULL,
    rated_by uuid,
    CONSTRAINT dev_gas_gas_check CHECK (((gas >= '-2'::integer) AND (gas <= 2)))
);


--
-- Name: dev_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dev_profiles (
    student_id uuid NOT NULL,
    groups text[] DEFAULT '{}'::text[] NOT NULL,
    gmfcs smallint,
    macs smallint,
    cfcs smallint,
    asd_level smallint,
    icf smallint,
    note text,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dev_profiles_asd_level_check CHECK (((asd_level >= 1) AND (asd_level <= 3))),
    CONSTRAINT dev_profiles_cfcs_check CHECK (((cfcs >= 1) AND (cfcs <= 5))),
    CONSTRAINT dev_profiles_gmfcs_check CHECK (((gmfcs >= 1) AND (gmfcs <= 5))),
    CONSTRAINT dev_profiles_icf_check CHECK (((icf >= 0) AND (icf <= 4))),
    CONSTRAINT dev_profiles_macs_check CHECK (((macs >= 1) AND (macs <= 5)))
);


--
-- Name: dev_scores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dev_scores (
    assessment_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    score smallint NOT NULL,
    note text,
    CONSTRAINT dev_scores_score_check CHECK (((score >= '-1'::integer) AND (score <= 4)))
);


--
-- Name: dev_skills; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dev_skills (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    area text NOT NULL,
    label text NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    level smallint DEFAULT 2 NOT NULL,
    CONSTRAINT dev_skills_area_check CHECK ((area = ANY (ARRAY['gross_motor'::text, 'fine_motor'::text, 'receptive'::text, 'expressive'::text, 'cognitive'::text, 'social'::text, 'self_care'::text, 'academic'::text, 'sensory'::text]))),
    CONSTRAINT dev_skills_level_check CHECK (((level >= 1) AND (level <= 3)))
);


--
-- Name: dev_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dev_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    set_by uuid,
    set_at timestamp with time zone DEFAULT now() NOT NULL,
    achieved_at timestamp with time zone,
    expected text
);


--
-- Name: document_edits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_edits (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    document_id uuid,
    editor_id uuid,
    field_key text NOT NULL,
    old_value text,
    new_value text,
    edited_at timestamp with time zone DEFAULT now()
);


--
-- Name: document_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    category text NOT NULL,
    file_name text NOT NULL,
    file_path text NOT NULL,
    file_size bigint,
    description text,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    for_class_teacher boolean DEFAULT false,
    for_specialist boolean DEFAULT false,
    is_pg boolean DEFAULT false,
    is_administrative boolean DEFAULT false NOT NULL,
    collection_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    download_count integer DEFAULT 0 NOT NULL
);


--
-- Name: documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.documents (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    student_id uuid,
    academic_year_id uuid,
    doc_type public.document_type NOT NULL,
    status public.document_status DEFAULT 'empty'::public.document_status,
    data jsonb DEFAULT '{}'::jsonb,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: dtt_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dtt_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_id uuid NOT NULL,
    student_id uuid NOT NULL,
    held_on date DEFAULT CURRENT_DATE NOT NULL,
    marks text NOT NULL,
    staff_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dtt_sessions_marks_check CHECK ((marks ~ '^[+P-]+$'::text))
);


--
-- Name: dtt_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dtt_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    title text NOT NULL,
    area text,
    criterion_pct smallint DEFAULT 80 NOT NULL,
    criterion_sessions smallint DEFAULT 3 NOT NULL,
    trials_per_session smallint DEFAULT 10 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    added_on date DEFAULT CURRENT_DATE NOT NULL,
    mastered_on date,
    added_by uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dtt_targets_criterion_pct_check CHECK (((criterion_pct >= 50) AND (criterion_pct <= 100))),
    CONSTRAINT dtt_targets_criterion_sessions_check CHECK (((criterion_sessions >= 1) AND (criterion_sessions <= 10))),
    CONSTRAINT dtt_targets_status_check CHECK ((status = ANY (ARRAY['active'::text, 'mastered'::text, 'paused'::text]))),
    CONSTRAINT dtt_targets_trials_per_session_check CHECK (((trials_per_session >= 1) AND (trials_per_session <= 30)))
);


--
-- Name: duty_pool; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.duty_pool (
    academic_year_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    included boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: duty_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.duty_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    academic_year_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: educator_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.educator_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    educator_id uuid NOT NULL,
    academic_year_id uuid NOT NULL,
    term integer DEFAULT 1 NOT NULL,
    day integer NOT NULL,
    period integer NOT NULL,
    activity text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid
);


--
-- Name: eplr_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eplr_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    academic_year_id uuid NOT NULL,
    doc_type text NOT NULL,
    file_name text NOT NULL,
    file_path text NOT NULL,
    file_size bigint,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: eplr_external_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eplr_external_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid,
    academic_year_id uuid,
    full_name text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: eplr_schedule_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eplr_schedule_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    schedule_id uuid,
    student_id uuid,
    class_id uuid,
    meeting_date date,
    meeting_time time without time zone,
    note text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: eplr_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eplr_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    academic_year_id uuid,
    is_active boolean DEFAULT true,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: eplr_teams; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eplr_teams (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    student_id uuid,
    academic_year_id uuid,
    psychologist_id uuid,
    speech_therapist_id uuid,
    rehabilitator_id uuid,
    class_teacher_id uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: eval_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_access (
    staff_id uuid NOT NULL,
    kind text NOT NULL,
    added_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT eval_access_kind_check CHECK ((kind = ANY (ARRAY['manager'::text, 'finance'::text])))
);


--
-- Name: eval_attest_defer; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_attest_defer (
    staff_id uuid NOT NULL,
    reason text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: eval_attest_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_attest_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    attested_on date NOT NULL,
    result numeric,
    grade text,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: eval_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text DEFAULT 'dtv'::text NOT NULL,
    name text NOT NULL,
    academic_year_id uuid,
    status text DEFAULT 'setup'::text NOT NULL,
    aggregate text DEFAULT 'avg'::text NOT NULL,
    card_days integer DEFAULT 3 NOT NULL,
    objection_days integer DEFAULT 3 NOT NULL,
    min_days_ped integer DEFAULT 124 NOT NULL,
    min_days_nonped integer DEFAULT 152 NOT NULL,
    sick_tolerance integer DEFAULT 5 NOT NULL,
    score_by date,
    order_by date,
    basis text,
    protocol_no text,
    protocol_date date,
    scan_path text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    period_from date,
    period_to date,
    self_assess boolean DEFAULT false NOT NULL,
    self_by date,
    decide_days integer DEFAULT 5 NOT NULL,
    secretary_id uuid,
    scale jsonb,
    note text,
    source_id uuid,
    CONSTRAINT eval_campaigns_aggregate_check CHECK ((aggregate = ANY (ARRAY['avg'::text, 'joint'::text]))),
    CONSTRAINT eval_campaigns_kind_check CHECK ((kind = ANY (ARRAY['dtv'::text, 'attest'::text, 'other'::text]))),
    CONSTRAINT eval_campaigns_status_check CHECK ((status = ANY (ARRAY['setup'::text, 'scoring'::text, 'closed'::text])))
);


--
-- Name: eval_commission; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_commission (
    campaign_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    role text DEFAULT 'member'::text NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    org text,
    CONSTRAINT eval_commission_role_check CHECK ((role = ANY (ARRAY['chair'::text, 'member'::text])))
);


--
-- Name: eval_external; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_external (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    campaign_id uuid NOT NULL,
    name text NOT NULL,
    org text,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: eval_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    participant_id uuid NOT NULL,
    name text NOT NULL,
    path text NOT NULL,
    note text,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: eval_funds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_funds (
    campaign_id uuid NOT NULL,
    grp text NOT NULL,
    amount numeric DEFAULT 0 NOT NULL,
    CONSTRAINT eval_funds_grp_check CHECK ((grp = ANY (ARRAY['ped'::text, 'nonped'::text])))
);


--
-- Name: eval_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_participants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    campaign_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    template_id uuid,
    grp text DEFAULT 'ped'::text NOT NULL,
    "position" text,
    evaluator text DEFAULT 'commission'::text NOT NULL,
    criteria jsonb,
    status text DEFAULT 'pending'::text NOT NULL,
    final_scores jsonb,
    final_total numeric,
    finalized_at timestamp with time zone,
    sent_at timestamp with time zone,
    acked_at timestamp with time zone,
    objection text,
    objection_at timestamp with time zone,
    decision text,
    decision_changed boolean,
    decided_at timestamp with time zone,
    scan_path text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    self_scores jsonb,
    self_total numeric,
    self_at timestamp with time zone,
    section_a jsonb,
    result numeric,
    grade text,
    commission_comment text,
    employer_grade text,
    employer_note text,
    employer_at timestamp with time zone,
    CONSTRAINT eval_participants_evaluator_check CHECK ((evaluator = ANY (ARRAY['commission'::text, 'director'::text]))),
    CONSTRAINT eval_participants_grp_check CHECK ((grp = ANY (ARRAY['ped'::text, 'nonped'::text]))),
    CONSTRAINT eval_participants_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'scored'::text, 'sent'::text, 'acked'::text, 'objected'::text, 'resolved'::text])))
);


--
-- Name: eval_pay; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_pay (
    participant_id uuid NOT NULL,
    worked_days integer,
    sick_days integer,
    override text,
    note text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT eval_pay_override_check CHECK ((override = ANY (ARRAY['yes'::text, 'no'::text])))
);


--
-- Name: eval_scores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_scores (
    participant_id uuid NOT NULL,
    member_id uuid,
    scores jsonb DEFAULT '{}'::jsonb NOT NULL,
    total numeric DEFAULT 0 NOT NULL,
    submitted_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ext_id uuid,
    CONSTRAINT eval_scores_who_chk CHECK ((num_nonnulls(member_id, ext_id) = 1))
);


--
-- Name: eval_support; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_support (
    participant_id uuid NOT NULL,
    mentor_id uuid,
    causes text,
    measures text,
    training text,
    start_date date,
    reattest_by date,
    status text DEFAULT 'open'::text NOT NULL,
    result text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT eval_support_status_check CHECK ((status = ANY (ARRAY['open'::text, 'done'::text])))
);


--
-- Name: eval_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eval_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text,
    kind text DEFAULT 'dtv'::text NOT NULL,
    grp text DEFAULT 'ped'::text NOT NULL,
    name text NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    adopted text,
    col_label text DEFAULT 'Показатели и критерии'::text NOT NULL,
    roles text[] DEFAULT '{}'::text[] NOT NULL,
    criteria jsonb DEFAULT '[]'::jsonb NOT NULL,
    base jsonb,
    total numeric DEFAULT 100 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    guide text,
    CONSTRAINT eval_templates_grp_check CHECK ((grp = ANY (ARRAY['ped'::text, 'nonped'::text]))),
    CONSTRAINT eval_templates_kind_check CHECK ((kind = ANY (ARRAY['dtv'::text, 'attest'::text, 'other'::text])))
);


--
-- Name: facility_issue_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.facility_issue_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    issue_id uuid NOT NULL,
    author_id uuid,
    kind text NOT NULL,
    status text,
    body text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT facility_issue_events_kind_check CHECK ((kind = ANY (ARRAY['status'::text, 'comment'::text, 'reopen'::text])))
);


--
-- Name: facility_issues; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.facility_issues (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    reporter_id uuid,
    room text NOT NULL,
    category text DEFAULT 'other'::text NOT NULL,
    description text NOT NULL,
    urgent boolean DEFAULT false NOT NULL,
    photo_path text,
    status text DEFAULT 'new'::text NOT NULL,
    reply text,
    handled_by uuid,
    resolved_at timestamp with time zone,
    reporter_seen_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT facility_issues_status_check CHECK ((status = ANY (ARRAY['new'::text, 'accepted'::text, 'done'::text, 'cannot'::text])))
);


--
-- Name: gallery_albums; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gallery_albums (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    cover_url text,
    event_date date,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: gallery_photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gallery_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    album_id uuid,
    photo_url text NOT NULL,
    caption text,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: impersonation_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.impersonation_log (
    id bigint NOT NULL,
    admin_staff_id uuid,
    target_staff_id uuid,
    started_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: impersonation_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.impersonation_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: impersonation_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.impersonation_log_id_seq OWNED BY public.impersonation_log.id;


--
-- Name: incident_cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.incident_cases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid,
    number integer NOT NULL,
    kind text NOT NULL,
    occurred_on date DEFAULT CURRENT_DATE NOT NULL,
    occurred_time time without time zone,
    place text,
    forms text[] DEFAULT '{}'::text[] NOT NULL,
    level smallint,
    description text NOT NULL,
    antecedents text[] DEFAULT '{}'::text[] NOT NULL,
    antecedent_note text,
    consequences text[] DEFAULT '{}'::text[] NOT NULL,
    consequence_note text,
    actions text[] DEFAULT '{}'::text[] NOT NULL,
    parents_notified boolean DEFAULT false NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    closed_on date,
    outcome text,
    protocol_id uuid,
    reported_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT incident_cases_kind_check CHECK ((kind = ANY (ARRAY['bullying'::text, 'behavior'::text]))),
    CONSTRAINT incident_cases_level_check CHECK (((level >= 1) AND (level <= 3))),
    CONSTRAINT incident_cases_status_check CHECK ((status = ANY (ARRAY['new'::text, 'review'::text, 'measures'::text, 'closed'::text])))
);


--
-- Name: incident_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.incident_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    case_id uuid NOT NULL,
    kind text NOT NULL,
    text text NOT NULL,
    staff_id uuid,
    at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT incident_events_kind_check CHECK ((kind = ANY (ARRAY['note'::text, 'status'::text, 'measure'::text, 'parent'::text, 'protocol'::text])))
);


--
-- Name: incident_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.incident_participants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    case_id uuid NOT NULL,
    student_id uuid,
    name text,
    role text NOT NULL,
    CONSTRAINT incident_participants_role_check CHECK ((role = ANY (ARRAY['victim'::text, 'perpetrator'::text, 'witness'::text, 'involved'::text, 'affected'::text])))
);


--
-- Name: job_subscribers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_subscribers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: lecturer_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lecturer_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    kind text NOT NULL,
    period_from date NOT NULL,
    period_to date NOT NULL,
    received_at timestamp with time zone,
    received_by uuid,
    status text,
    note text,
    hours_at_check numeric,
    checked_at timestamp with time zone,
    checked_by uuid,
    paid_at timestamp with time zone,
    paid_by uuid,
    CONSTRAINT lecturer_checks_kind_check CHECK ((kind = ANY (ARRAY['over'::text, 'sub_budget'::text, 'sub_np'::text, 'workshop'::text]))),
    CONSTRAINT lecturer_checks_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'issue'::text])))
);


--
-- Name: lecturer_declarations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lecturer_declarations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    period_from date NOT NULL,
    period_to date NOT NULL,
    entries jsonb DEFAULT '[]'::jsonb NOT NULL,
    total_hours integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'submitted'::text NOT NULL,
    verified_by uuid,
    verified_at timestamp with time zone,
    academic_year_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: lecturer_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lecturer_orders (
    academic_year_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    kind text NOT NULL,
    order_id uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lecturer_orders_kind_check CHECK ((kind = ANY (ARRAY['over'::text, 'ifo'::text])))
);


--
-- Name: lecturer_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lecturer_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    academic_year_id uuid NOT NULL,
    total_hours integer DEFAULT 0 NOT NULL,
    term2_weeks smallint DEFAULT 18 NOT NULL,
    distributed_at timestamp with time zone,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    per_week numeric(4,2),
    per_week_t2 numeric(4,2),
    ich_lecturer numeric(4,1),
    CONSTRAINT lecturer_plans_per_week_check CHECK (((per_week IS NULL) OR ((per_week >= (0)::numeric) AND (per_week <= (30)::numeric)))),
    CONSTRAINT lecturer_plans_term2_weeks_check CHECK (((term2_weeks >= 1) AND (term2_weeks <= 26))),
    CONSTRAINT lecturer_plans_total_hours_check CHECK ((total_hours >= 0))
);


--
-- Name: lecturer_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lecturer_rates (
    id smallint DEFAULT 1 NOT NULL,
    unified boolean DEFAULT true NOT NULL,
    rate_over numeric(6,2) DEFAULT 6.29 NOT NULL,
    rate_sub numeric(6,2) DEFAULT 6.29 NOT NULL,
    np_same boolean DEFAULT false NOT NULL,
    rate_np numeric(6,2) DEFAULT 7.38 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    employer_pct numeric(5,2) DEFAULT 23.32 NOT NULL,
    CONSTRAINT lecturer_rates_id_check CHECK ((id = 1))
);


--
-- Name: lecturer_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lecturer_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    day smallint NOT NULL,
    period smallint NOT NULL,
    subject_id uuid,
    holder_type text DEFAULT 'class'::text NOT NULL,
    holder_id uuid,
    holder_label text,
    date_from date NOT NULL,
    date_to date NOT NULL,
    order_number text,
    order_date date,
    academic_year_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    term smallint DEFAULT 1 NOT NULL,
    is_manual boolean DEFAULT false NOT NULL
);


--
-- Name: lesson_bank_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lesson_bank_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    description text,
    kind text DEFAULT 'lesson'::text NOT NULL,
    subjects text[] DEFAULT '{}'::text[] NOT NULL,
    levels text[] DEFAULT '{}'::text[] NOT NULL,
    checks text[] DEFAULT '{}'::text[] NOT NULL,
    author_label text,
    file_path text NOT NULL,
    file_name text NOT NULL,
    mime_type text,
    size bigint,
    uses_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lesson_bank_items_kind_check CHECK ((kind = ANY (ARRAY['lesson'::text, 'presentation'::text, 'worksheet'::text, 'game'::text, 'test'::text, 'other'::text])))
);


--
-- Name: lesson_bank_owners; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lesson_bank_owners (
    item_id uuid NOT NULL,
    staff_id uuid NOT NULL
);


--
-- Name: lesson_bank_uses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lesson_bank_uses (
    item_id uuid NOT NULL,
    staff_id uuid NOT NULL
);


--
-- Name: login_email_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.login_email_log (
    id bigint NOT NULL,
    staff_id uuid,
    old_email text,
    new_email text NOT NULL,
    auth_changed boolean DEFAULT false NOT NULL,
    changed_by uuid,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: login_email_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.login_email_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: login_email_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.login_email_log_id_seq OWNED BY public.login_email_log.id;


--
-- Name: material_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.material_sources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    allow_parents boolean DEFAULT false NOT NULL,
    valid_until date,
    note text,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: materials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.materials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    description text,
    kind text DEFAULT 'worksheet'::text NOT NULL,
    areas text[] DEFAULT '{}'::text[] NOT NULL,
    source_id uuid,
    file_path text NOT NULL,
    file_name text NOT NULL,
    mime_type text,
    size bigint,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    preview_path text,
    pages integer,
    seed_key text,
    CONSTRAINT materials_kind_check CHECK ((kind = ANY (ARRAY['worksheet'::text, 'board'::text, 'game'::text, 'cards'::text, 'story'::text, 'other'::text])))
);


--
-- Name: monthly_absences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.monthly_absences (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    class_id uuid,
    academic_year_id uuid,
    month integer NOT NULL,
    year integer NOT NULL,
    submitted_by uuid,
    submitted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT monthly_absences_month_check CHECK (((month >= 1) AND (month <= 12)))
);


--
-- Name: motor_goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.motor_goals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    item smallint,
    domain text,
    goal text NOT NULL,
    due date,
    gas smallint,
    set_by uuid,
    set_at timestamp with time zone DEFAULT now() NOT NULL,
    achieved_at timestamp with time zone,
    CONSTRAINT motor_goals_gas_check CHECK (((gas >= '-2'::integer) AND (gas <= 2)))
);


--
-- Name: motor_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.motor_results (
    session_id uuid NOT NULL,
    item smallint NOT NULL,
    score smallint,
    code text,
    t1 numeric,
    t2 numeric,
    l numeric,
    r numeric,
    pref text,
    support text[] DEFAULT '{}'::text[] NOT NULL,
    quality smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    note text,
    CONSTRAINT motor_results_check CHECK (((score IS NULL) OR (code IS NULL))),
    CONSTRAINT motor_results_code_check CHECK ((code = ANY (ARRAY['НП'::text, 'НО'::text, 'НР'::text, 'ОТ'::text]))),
    CONSTRAINT motor_results_item_check CHECK (((item >= 1) AND (item <= 200))),
    CONSTRAINT motor_results_score_check CHECK (((score >= 0) AND (score <= 4)))
);


--
-- Name: motor_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.motor_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    academic_year_id uuid,
    assessed_on date DEFAULT CURRENT_DATE NOT NULL,
    stage text DEFAULT 'entry'::text NOT NULL,
    detail text DEFAULT 'basic'::text NOT NULL,
    assessor_id uuid,
    conditions jsonb DEFAULT '{}'::jsonb NOT NULL,
    profile jsonb DEFAULT '{}'::jsonb NOT NULL,
    observations text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT motor_sessions_detail_check CHECK ((detail = ANY (ARRAY['basic'::text, 'advanced'::text]))),
    CONSTRAINT motor_sessions_stage_check CHECK ((stage = ANY (ARRAY['entry'::text, 'mid'::text, 'exit'::text, 'current'::text])))
);


--
-- Name: mtg_attendance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mtg_attendance (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    meeting_id uuid NOT NULL,
    staff_id uuid,
    guest_name text,
    guest_role text,
    role text DEFAULT 'member'::text NOT NULL,
    status text DEFAULT 'present'::text NOT NULL,
    reason text,
    sort integer DEFAULT 0 NOT NULL,
    CONSTRAINT mtg_attendance_check CHECK (((staff_id IS NOT NULL) OR (COALESCE(TRIM(BOTH FROM guest_name), ''::text) <> ''::text))),
    CONSTRAINT mtg_attendance_role_check CHECK ((role = ANY (ARRAY['member'::text, 'advisory'::text, 'guest'::text]))),
    CONSTRAINT mtg_attendance_status_check CHECK ((status = ANY (ARRAY['present'::text, 'absent'::text, 'late'::text, 'left'::text])))
);


--
-- Name: mtg_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mtg_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    meeting_id uuid NOT NULL,
    item_id uuid,
    sort integer DEFAULT 0 NOT NULL,
    text text DEFAULT ''::text NOT NULL,
    kind text DEFAULT 'vote'::text NOT NULL,
    majority text DEFAULT 'simple'::text NOT NULL,
    votes_for integer,
    votes_against integer,
    votes_abstain integer,
    outcome text DEFAULT 'adopted'::text NOT NULL,
    responsible_id uuid,
    due_date date,
    task_status text DEFAULT 'open'::text NOT NULL,
    report text,
    reported_at timestamp with time zone,
    review_note text,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mtg_decisions_kind_check CHECK ((kind = ANY (ARRAY['vote'::text, 'noted'::text]))),
    CONSTRAINT mtg_decisions_majority_check CHECK ((majority = ANY (ARRAY['simple'::text, 'absolute'::text, 'two_thirds'::text]))),
    CONSTRAINT mtg_decisions_outcome_check CHECK ((outcome = ANY (ARRAY['adopted'::text, 'rejected'::text, 'noted'::text]))),
    CONSTRAINT mtg_decisions_task_status_check CHECK ((task_status = ANY (ARRAY['open'::text, 'reported'::text, 'done'::text, 'not_done'::text]))),
    CONSTRAINT mtg_decisions_votes_abstain_check CHECK ((votes_abstain >= 0)),
    CONSTRAINT mtg_decisions_votes_against_check CHECK ((votes_against >= 0)),
    CONSTRAINT mtg_decisions_votes_for_check CHECK ((votes_for >= 0))
);


--
-- Name: mtg_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mtg_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    meeting_id uuid NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    rapporteur_id uuid,
    rapporteur_text text,
    discussion text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mtg_meetings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mtg_meetings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body text DEFAULT 'ps'::text NOT NULL,
    academic_year_id uuid,
    meeting_no integer,
    kind text DEFAULT 'regular'::text NOT NULL,
    title text,
    meeting_date date NOT NULL,
    start_time time without time zone,
    end_time time without time zone,
    place text,
    chair_id uuid,
    secretary_id uuid,
    quorum_rule text DEFAULT 'two_thirds'::text NOT NULL,
    council_set_id uuid,
    intro text,
    status text DEFAULT 'planned'::text NOT NULL,
    finalized_at timestamp with time zone,
    finalized_by uuid,
    amended_at timestamp with time zone,
    amend_note text,
    scan_path text,
    created_by uuid DEFAULT public.get_my_staff_id(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mtg_meetings_body_check CHECK ((body = ANY (ARRAY['ps'::text, 'os'::text]))),
    CONSTRAINT mtg_meetings_kind_check CHECK ((kind = ANY (ARRAY['regular'::text, 'extraordinary'::text]))),
    CONSTRAINT mtg_meetings_quorum_rule_check CHECK ((quorum_rule = ANY (ARRAY['two_thirds'::text, 'half'::text]))),
    CONSTRAINT mtg_meetings_status_check CHECK ((status = ANY (ARRAY['planned'::text, 'held'::text, 'final'::text])))
);


--
-- Name: nomenclature_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.nomenclature_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    section_code text NOT NULL,
    item_code text NOT NULL,
    name text NOT NULL,
    retention_years text,
    created_at timestamp with time zone DEFAULT now(),
    for_correspondence boolean DEFAULT false,
    for_orders boolean DEFAULT false,
    default_direction text,
    allowed_directions text,
    quick_incoming boolean DEFAULT false,
    quick_outgoing boolean DEFAULT false,
    quick_orders boolean DEFAULT false
);


--
-- Name: online_room_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.online_room_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    post_id uuid NOT NULL,
    ores_id uuid NOT NULL,
    from_parent boolean DEFAULT false NOT NULL,
    author_id uuid,
    kind text DEFAULT 'text'::text NOT NULL,
    body text,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT online_room_messages_body_check CHECK (((body IS NULL) OR (length(body) <= 500))),
    CONSTRAINT online_room_messages_kind_check CHECK ((kind = ANY (ARRAY['ok'::text, 'unclear'::text, 'resend'::text, 'text'::text])))
);


--
-- Name: online_room_posts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.online_room_posts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ores_id uuid NOT NULL,
    student_id uuid NOT NULL,
    author_id uuid,
    body text,
    link_url text,
    file_path text,
    file_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    hidden_at timestamp with time zone,
    hidden_by uuid,
    material_id uuid
);


--
-- Name: online_room_visits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.online_room_visits (
    id bigint NOT NULL,
    ores_id uuid NOT NULL,
    visited_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: online_room_visits_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.online_room_visits ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.online_room_visits_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: order_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text DEFAULT 'draft'::text NOT NULL,
    template_key text NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    name text,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    body jsonb,
    order_date date,
    order_id uuid,
    order_number text,
    registered_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_drafts_kind_check CHECK ((kind = ANY (ARRAY['draft'::text, 'template'::text])))
);


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    number text NOT NULL,
    date date DEFAULT CURRENT_DATE NOT NULL,
    title text NOT NULL,
    description text,
    file_url text,
    file_name text,
    student_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    nomenclature_item text,
    seq integer,
    is_reserved boolean DEFAULT false NOT NULL,
    without_hours boolean DEFAULT false NOT NULL
);


--
-- Name: parent_workshop_leaders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.parent_workshop_leaders (
    academic_year_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: parent_workshop_setup; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.parent_workshop_setup (
    academic_year_id uuid NOT NULL,
    order_id uuid,
    rate numeric(6,2) DEFAULT 8.18 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);


--
-- Name: parent_workshops; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.parent_workshops (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid,
    staff_id uuid NOT NULL,
    date date NOT NULL,
    time_from text NOT NULL,
    time_to text NOT NULL,
    topic text NOT NULL,
    parents integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pecs_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pecs_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    label text NOT NULL,
    picto_key text,
    photo text,
    is_reinforcer boolean DEFAULT false NOT NULL,
    status text DEFAULT 'learning'::text NOT NULL,
    added_on date DEFAULT CURRENT_DATE NOT NULL,
    mastered_on date,
    added_by uuid,
    sort integer DEFAULT 0 NOT NULL,
    CONSTRAINT pecs_items_status_check CHECK ((status = ANY (ARRAY['learning'::text, 'independent'::text, 'archived'::text])))
);


--
-- Name: pecs_phase_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pecs_phase_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    phase smallint NOT NULL,
    changed_on date DEFAULT CURRENT_DATE NOT NULL,
    changed_by uuid,
    note text,
    CONSTRAINT pecs_phase_log_phase_check CHECK (((phase >= 1) AND (phase <= 6)))
);


--
-- Name: pecs_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pecs_preferences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    item_a uuid NOT NULL,
    item_b uuid NOT NULL,
    chosen uuid,
    chosen_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pecs_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pecs_profiles (
    student_id uuid NOT NULL,
    phase smallint DEFAULT 1 NOT NULL,
    phase_since date DEFAULT CURRENT_DATE NOT NULL,
    started_at date DEFAULT CURRENT_DATE NOT NULL,
    started_by uuid,
    criterion_pct smallint DEFAULT 80 NOT NULL,
    criterion_sessions smallint DEFAULT 3 NOT NULL,
    note text,
    active boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pecs_profiles_criterion_pct_check CHECK (((criterion_pct >= 50) AND (criterion_pct <= 100))),
    CONSTRAINT pecs_profiles_criterion_sessions_check CHECK (((criterion_sessions >= 1) AND (criterion_sessions <= 10))),
    CONSTRAINT pecs_profiles_phase_check CHECK (((phase >= 1) AND (phase <= 6)))
);


--
-- Name: pecs_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pecs_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    staff_id uuid,
    held_on date DEFAULT CURRENT_DATE NOT NULL,
    phase smallint NOT NULL,
    place text,
    trials integer DEFAULT 0 NOT NULL,
    independent integer DEFAULT 0 NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pecs_sessions_phase_check CHECK (((phase >= 1) AND (phase <= 6)))
);


--
-- Name: pecs_trials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pecs_trials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    student_id uuid NOT NULL,
    item_id uuid,
    prompt text NOT NULL,
    seq integer DEFAULT 0 NOT NULL,
    CONSTRAINT pecs_trials_prompt_check CHECK ((prompt = ANY (ARRAY['independent'::text, 'partial'::text, 'full'::text, 'error'::text])))
);


--
-- Name: portfolio_dates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolio_dates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    post_id uuid NOT NULL,
    date date NOT NULL,
    time_from time without time zone,
    time_to time without time zone,
    title text NOT NULL,
    place text,
    note text,
    highlight boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: portfolio_media; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolio_media (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    post_id uuid NOT NULL,
    path text NOT NULL,
    thumb_path text,
    name text,
    mime text,
    size bigint,
    caption text,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: portfolio_post_classes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolio_post_classes (
    post_id uuid NOT NULL,
    class_id uuid NOT NULL
);


--
-- Name: portfolio_post_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolio_post_groups (
    post_id uuid NOT NULL,
    group_id uuid NOT NULL
);


--
-- Name: portfolio_post_staff; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolio_post_staff (
    post_id uuid NOT NULL,
    staff_id uuid NOT NULL
);


--
-- Name: portfolio_posts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolio_posts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    author_id uuid,
    kind text DEFAULT 'cabinet'::text NOT NULL,
    title text NOT NULL,
    body text,
    cover_path text,
    event_date date,
    ideas text,
    activities text,
    goals text,
    period_from date,
    period_to date,
    status text,
    academic_year_id uuid,
    site_status text DEFAULT 'none'::text NOT NULL,
    site_consent boolean DEFAULT false NOT NULL,
    site_note text,
    site_reply text,
    site_news_id uuid,
    site_requested_at timestamp with time zone,
    site_published_at timestamp with time zone,
    legacy_project_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_shared boolean DEFAULT true NOT NULL,
    CONSTRAINT portfolio_posts_kind_check CHECK ((kind = ANY (ARRAY['cabinet'::text, 'project'::text, 'event'::text, 'material'::text]))),
    CONSTRAINT portfolio_posts_site_status_check CHECK ((site_status = ANY (ARRAY['none'::text, 'requested'::text, 'published'::text, 'declined'::text]))),
    CONSTRAINT portfolio_posts_status_check CHECK ((status = ANY (ARRAY['idea'::text, 'in_progress'::text, 'done'::text])))
);


--
-- Name: pp_eval_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pp_eval_links (
    participant_id uuid NOT NULL,
    item_id uuid NOT NULL,
    criterion text DEFAULT ''::text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pp_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pp_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    name text NOT NULL,
    path text NOT NULL,
    mime text,
    size bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pp_goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pp_goals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    academic_year_id uuid,
    area text,
    goal text NOT NULL,
    actions text,
    indicator text,
    due date,
    status text DEFAULT 'planned'::text NOT NULL,
    reflection text,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pp_goals_status_check CHECK ((status = ANY (ARRAY['planned'::text, 'in_progress'::text, 'done'::text, 'dropped'::text])))
);


--
-- Name: pp_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pp_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    section text NOT NULL,
    title text NOT NULL,
    body text,
    reflection text,
    date_from date,
    date_to date,
    kind text,
    level text,
    part_role text,
    provider text,
    doc_no text,
    hours numeric,
    credits numeric,
    url text,
    post_id uuid,
    visibility text DEFAULT 'managers'::text NOT NULL,
    featured boolean DEFAULT false NOT NULL,
    created_by uuid DEFAULT public.get_my_staff_id(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    training_id uuid,
    CONSTRAINT pp_items_section_check CHECK ((section = ANY (ARRAY['practice'::text, 'results'::text, 'achievements'::text, 'qualification'::text, 'aids'::text, 'events'::text, 'creative'::text, 'interaction'::text, 'mtb'::text, 'policy'::text, 'feedback'::text, 'other'::text]))),
    CONSTRAINT pp_items_visibility_check CHECK ((visibility = ANY (ARRAY['private'::text, 'managers'::text, 'colleagues'::text])))
);


--
-- Name: pp_profile; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pp_profile (
    staff_id uuid NOT NULL,
    philosophy text,
    about text,
    education jsonb DEFAULT '[]'::jsonb NOT NULL,
    specialty text,
    teacher_q boolean,
    other_q text,
    pks text,
    pks_year integer,
    work_since date,
    teacher_since date,
    years_extra jsonb,
    strengths text,
    growth text,
    visibility text DEFAULT 'managers'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    neispuo jsonb,
    career jsonb DEFAULT '[]'::jsonb NOT NULL,
    memberships jsonb DEFAULT '[]'::jsonb NOT NULL,
    motto text,
    CONSTRAINT pp_profile_visibility_check CHECK ((visibility = ANY (ARRAY['private'::text, 'managers'::text, 'colleagues'::text])))
);


--
-- Name: pp_trainings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pp_trainings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    date_from date NOT NULL,
    date_to date,
    hours numeric,
    provider text DEFAULT 'ЦСОП – Варна'::text,
    lecturer text,
    kind text DEFAULT 'internal'::text NOT NULL,
    note text,
    created_by uuid DEFAULT public.get_my_staff_id(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pp_trainings_kind_check CHECK ((kind = ANY (ARRAY['internal'::text, 'external'::text, 'self'::text])))
);


--
-- Name: procurement_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.procurement_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    procurement_id uuid,
    file_url text NOT NULL,
    file_name text NOT NULL,
    doc_type text DEFAULT 'other'::text,
    uploaded_at timestamp with time zone DEFAULT now()
);


--
-- Name: procurements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.procurements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    number text,
    subject text NOT NULL,
    procedure_type text,
    estimated_value numeric,
    cpv_code text,
    status text DEFAULT 'in_progress'::text,
    date date DEFAULT CURRENT_DATE,
    description text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    object_type text
);


--
-- Name: site_team; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_team (
    staff_id uuid NOT NULL,
    show boolean DEFAULT true NOT NULL,
    title text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: staff_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_profiles (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    first_name text NOT NULL,
    middle_name text,
    last_name text NOT NULL,
    role public.user_role NOT NULL,
    "position" text,
    email text NOT NULL,
    phone text,
    photo_url text,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    class_id uuid,
    is_coordinator boolean DEFAULT false,
    therapy_role public.user_role,
    last_login_at timestamp with time zone,
    prev_login_at timestamp with time zone,
    last_seen_at timestamp with time zone,
    inactive_reason text,
    inactive_until date,
    replaced_by uuid,
    neispuo_id text
);


--
-- Name: COLUMN staff_profiles.therapy_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.staff_profiles.therapy_role IS 'Ако е зададена (psychologist/speech_therapist/rehabilitator), човекът е избираем като такъв терапевт в ЕПЛР, независимо от основната си роля.';


--
-- Name: public_team; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.public_team AS
 SELECT p.id,
    ((p.first_name || ' '::text) || p.last_name) AS name,
        CASE
            WHEN (p.role = ANY (ARRAY['director'::public.user_role, 'zdud'::public.user_role, 'admin'::public.user_role, 'secretary'::public.user_role])) THEN 'admin'::text
            WHEN (p.role = ANY (ARRAY['psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role])) THEN 'therapy'::text
            WHEN (p.role = ANY (ARRAY['class_teacher'::public.user_role, 'teacher'::public.user_role, 'coordinator'::public.user_role])) THEN 'teachers'::text
            WHEN (p.role = 'educator'::public.user_role) THEN 'educators'::text
            WHEN ((p.role = 'support'::public.user_role) AND ((COALESCE(p."position", ''::text) ~~* '%помощник%'::text) OR (COALESCE(t.title, ''::text) ~~* '%помощник%'::text))) THEN 'assistants'::text
            ELSE 'other'::text
        END AS grp,
    COALESCE(NULLIF(TRIM(BOTH FROM t.title), ''::text),
        CASE
            WHEN (p.role = 'director'::public.user_role) THEN 'Директор'::text
            WHEN (p.role = 'zdud'::public.user_role) THEN 'Зам.-директор УД'::text
            WHEN (p.role = ANY (ARRAY['class_teacher'::public.user_role, 'teacher'::public.user_role])) THEN 'Учител'::text
            WHEN (p.role = 'psychologist'::public.user_role) THEN 'Психолог'::text
            WHEN (p.role = 'speech_therapist'::public.user_role) THEN 'Логопед'::text
            WHEN ((p.role = 'rehabilitator'::public.user_role) AND (COALESCE(p."position", ''::text) ~~* 'ерготерапевт%'::text)) THEN 'Ерготерапевт'::text
            WHEN (p.role = 'rehabilitator'::public.user_role) THEN 'Рехабилитатор'::text
            WHEN (p.role = 'educator'::public.user_role) THEN 'Учител ЦОУД'::text
            WHEN ((p.role = 'support'::public.user_role) AND (COALESCE(p."position", ''::text) ~~* '%помощник%'::text)) THEN 'Помощник на учителя'::text
            ELSE COALESCE(NULLIF(TRIM(BOTH FROM p."position"), ''::text), 'Служител'::text)
        END) AS title,
        CASE p.role
            WHEN 'director'::public.user_role THEN 1
            WHEN 'zdud'::public.user_role THEN 2
            WHEN 'admin'::public.user_role THEN 3
            WHEN 'secretary'::public.user_role THEN 4
            WHEN 'psychologist'::public.user_role THEN 5
            WHEN 'speech_therapist'::public.user_role THEN 6
            WHEN 'rehabilitator'::public.user_role THEN 7
            ELSE 9
        END AS sort
   FROM (public.staff_profiles p
     LEFT JOIN public.site_team t ON ((t.staff_id = p.id)))
  WHERE ((p.is_active IS NOT FALSE) AND COALESCE(t.show, (NOT ((p.role = 'support'::public.user_role) AND (COALESCE(p."position", ''::text) !~~* '%помощник%'::text)))))
  ORDER BY
        CASE
            WHEN (p.role = ANY (ARRAY['director'::public.user_role, 'zdud'::public.user_role, 'admin'::public.user_role, 'secretary'::public.user_role])) THEN 'admin'::text
            WHEN (p.role = ANY (ARRAY['psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role])) THEN 'therapy'::text
            WHEN (p.role = ANY (ARRAY['class_teacher'::public.user_role, 'teacher'::public.user_role, 'coordinator'::public.user_role])) THEN 'teachers'::text
            WHEN (p.role = 'educator'::public.user_role) THEN 'educators'::text
            WHEN ((p.role = 'support'::public.user_role) AND ((COALESCE(p."position", ''::text) ~~* '%помощник%'::text) OR (COALESCE(t.title, ''::text) ~~* '%помощник%'::text))) THEN 'assistants'::text
            ELSE 'other'::text
        END,
        CASE p.role
            WHEN 'director'::public.user_role THEN 1
            WHEN 'zdud'::public.user_role THEN 2
            WHEN 'admin'::public.user_role THEN 3
            WHEN 'secretary'::public.user_role THEN 4
            WHEN 'psychologist'::public.user_role THEN 5
            WHEN 'speech_therapist'::public.user_role THEN 6
            WHEN 'rehabilitator'::public.user_role THEN 7
            ELSE 9
        END, p.last_name, p.first_name;


--
-- Name: recurring_task_completions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recurring_task_completions (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    task_id uuid NOT NULL,
    occurrence_date date NOT NULL,
    done_by uuid,
    done_at timestamp with time zone DEFAULT now() NOT NULL,
    note text
);


--
-- Name: recurring_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recurring_tasks (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    title text NOT NULL,
    description text,
    freq text NOT NULL,
    weekdays integer[],
    day_of_month integer,
    months integer[],
    once_date date,
    lead_days integer DEFAULT 3 NOT NULL,
    color text DEFAULT 'amber'::text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT recurring_tasks_freq_check CHECK ((freq = ANY (ARRAY['once'::text, 'weekly'::text, 'monthly'::text, 'yearly'::text])))
);


--
-- Name: remelka_assessments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.remelka_assessments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    kind text NOT NULL,
    held_on date DEFAULT CURRENT_DATE NOT NULL,
    staff_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT remelka_assessments_kind_check CHECK ((kind = ANY (ARRAY['entry'::text, 'mid'::text, 'exit'::text])))
);


--
-- Name: remelka_goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.remelka_goals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    target_level smallint DEFAULT 3 NOT NULL,
    added_on date DEFAULT CURRENT_DATE NOT NULL,
    mastered_on date,
    added_by uuid,
    note text,
    CONSTRAINT remelka_goals_status_check CHECK ((status = ANY (ARRAY['active'::text, 'mastered'::text, 'paused'::text]))),
    CONSTRAINT remelka_goals_target_level_check CHECK (((target_level >= 1) AND (target_level <= 4)))
);


--
-- Name: remelka_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.remelka_profiles (
    student_id uuid NOT NULL,
    parts text[] DEFAULT ARRAY['math'::text, 'social'::text] NOT NULL,
    started_at date DEFAULT CURRENT_DATE NOT NULL,
    started_by uuid,
    note text,
    active boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: remelka_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.remelka_results (
    assessment_id uuid NOT NULL,
    student_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    level smallint NOT NULL,
    errors text[] DEFAULT '{}'::text[] NOT NULL,
    note text,
    CONSTRAINT remelka_results_level_check CHECK (((level >= 0) AND (level <= 4)))
);


--
-- Name: remelka_session_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.remelka_session_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    student_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    level smallint NOT NULL,
    support text NOT NULL,
    activity text,
    CONSTRAINT remelka_session_items_level_check CHECK (((level >= 1) AND (level <= 4))),
    CONSTRAINT remelka_session_items_support_check CHECK ((support = ANY (ARRAY['independent'::text, 'partial'::text, 'full'::text])))
);


--
-- Name: remelka_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.remelka_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    staff_id uuid,
    held_on date DEFAULT CURRENT_DATE NOT NULL,
    minutes smallint,
    place text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: remelka_skills; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.remelka_skills (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    part text NOT NULL,
    area text NOT NULL,
    code text NOT NULL,
    title text NOT NULL,
    hint text,
    sort integer DEFAULT 0 NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT remelka_skills_part_check CHECK ((part = ANY (ARRAY['math'::text, 'social'::text])))
);


--
-- Name: ruo_change_details; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ruo_change_details (
    snapshot_id uuid NOT NULL,
    student_id uuid NOT NULL,
    kind text NOT NULL,
    parent_name text,
    application_no text,
    opinion_no text,
    opinion_in_no text,
    order_no text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ruo_change_details_kind_check CHECK ((kind = ANY (ARRAY['in'::text, 'out'::text])))
);


--
-- Name: ruo_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ruo_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    academic_year_id uuid,
    out_number text,
    out_date date,
    note text,
    data jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: schedule_locks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_locks (
    academic_year_id uuid NOT NULL,
    term smallint NOT NULL,
    locked_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_by uuid,
    CONSTRAINT schedule_locks_term_check CHECK ((term = ANY (ARRAY[1, 2])))
);


--
-- Name: schedule_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    schedule_id uuid NOT NULL,
    day smallint NOT NULL,
    period smallint NOT NULL,
    subject_id uuid,
    created_at timestamp with time zone DEFAULT now(),
    staff_id uuid,
    is_group boolean DEFAULT false NOT NULL
);


--
-- Name: school_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.school_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    school_id uuid,
    name text NOT NULL,
    path text NOT NULL,
    size bigint,
    mime_type text,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    status text DEFAULT 'filed'::text NOT NULL,
    doc_type text,
    student_id uuid,
    academic_year_id uuid,
    original_name text,
    attachment_id uuid,
    filed_at timestamp with time zone
);


--
-- Name: school_year_ends; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.school_year_ends (
    academic_year_id uuid NOT NULL,
    grp text NOT NULL,
    end_date date NOT NULL,
    CONSTRAINT school_year_ends_grp_check CHECK ((grp = ANY (ARRAY['1-3'::text, '4-6'::text, '7-11'::text, '12'::text])))
);


--
-- Name: sending_schools; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sending_schools (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    city text DEFAULT 'Варна'::text NOT NULL,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    director_name text,
    address text,
    deputy_director text,
    phone text,
    email text,
    type text,
    neispuo_code text
);


--
-- Name: site_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_audit (
    id bigint NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    staff_id uuid,
    staff_name text,
    tbl text NOT NULL,
    op text NOT NULL,
    title text,
    ref_id text
);


--
-- Name: site_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.site_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: site_audit_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.site_audit_id_seq OWNED BY public.site_audit.id;


--
-- Name: site_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    file_url text NOT NULL,
    academic_year text,
    section text DEFAULT 'internal'::text NOT NULL,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    category text,
    on_site boolean DEFAULT true NOT NULL
);


--
-- Name: site_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    event_date date NOT NULL,
    event_time text,
    location text,
    description text,
    created_at timestamp with time zone DEFAULT now(),
    event_end_date date,
    event_end_time text
);


--
-- Name: site_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    employment text,
    description text,
    requirements text,
    location text DEFAULT 'ЦСОП – Варна'::text,
    status text DEFAULT 'active'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid
);


--
-- Name: site_news; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_news (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    excerpt text,
    content text,
    cover_url text,
    category text DEFAULT 'Новини'::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    author_id uuid,
    published_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    gallery_images jsonb DEFAULT '[]'::jsonb
);


--
-- Name: site_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_settings (
    key text NOT NULL,
    value jsonb,
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: staff_birthdays; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_birthdays (
    staff_id uuid NOT NULL,
    day smallint NOT NULL,
    month smallint NOT NULL,
    hidden boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT staff_birthdays_day_check CHECK (((day >= 1) AND (day <= 31))),
    CONSTRAINT staff_birthdays_month_check CHECK (((month >= 1) AND (month <= 12)))
);


--
-- Name: staff_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    name text NOT NULL,
    path text NOT NULL,
    size bigint DEFAULT 0 NOT NULL,
    mime_type text,
    folder text,
    is_shared boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    folder_id uuid
);


--
-- Name: staff_folders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_folders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: staff_namedays; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_namedays (
    staff_id uuid NOT NULL,
    feast text,
    day smallint,
    month smallint,
    off boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT staff_namedays_check CHECK (((day IS NULL) = (month IS NULL))),
    CONSTRAINT staff_namedays_day_check CHECK (((day >= 1) AND (day <= 31))),
    CONSTRAINT staff_namedays_month_check CHECK (((month >= 1) AND (month <= 12)))
);


--
-- Name: student_absences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_absences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    reason text NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT student_absences_check CHECK ((date_to >= date_from)),
    CONSTRAINT student_absences_reason_check CHECK ((reason = ANY (ARRAY['family'::text, 'medical'::text, 'other'::text])))
);


--
-- Name: student_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    file_name text NOT NULL,
    file_path text NOT NULL,
    file_size integer,
    doc_type text NOT NULL,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    valid_until_year text
);


--
-- Name: student_class_moves; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_class_moves (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    academic_year_id uuid,
    from_class_id uuid,
    to_class_id uuid,
    moved_on date DEFAULT CURRENT_DATE NOT NULL,
    note text,
    moved_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: student_declarations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_declarations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    decl_type text NOT NULL,
    name text NOT NULL,
    path text NOT NULL,
    size bigint,
    mime_type text,
    valid_month smallint,
    valid_year smallint,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: student_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    doc_type text NOT NULL,
    valid_until date,
    note text,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    doc_number text,
    issued_on date,
    support_type text,
    diagnosis text,
    indefinite boolean DEFAULT false NOT NULL,
    valid_label text,
    allergy_status text,
    allergy_kinds text[] DEFAULT '{}'::text[] NOT NULL,
    allergens text[] DEFAULT '{}'::text[] NOT NULL,
    reaction_plan text,
    emergency_med boolean DEFAULT false NOT NULL,
    CONSTRAINT student_documents_allergy_status_check CHECK ((allergy_status = ANY (ARRAY['none'::text, 'has'::text])))
);


--
-- Name: student_drive_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_drive_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    title text NOT NULL,
    url text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: student_enrollments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_enrollments (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    student_id uuid,
    class_id uuid,
    academic_year_id uuid,
    enrolled_at timestamp with time zone DEFAULT now(),
    left_at timestamp with time zone,
    education_form text DEFAULT 'daily'::text,
    coud_enrolled boolean DEFAULT false,
    confirmed boolean DEFAULT true
);


--
-- Name: student_guardians; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_guardians (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid,
    full_name text NOT NULL,
    relation text NOT NULL,
    phone text,
    created_at timestamp with time zone DEFAULT now(),
    email text
);


--
-- Name: student_ores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_ores (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid,
    from_date date NOT NULL,
    to_date date,
    reason text,
    created_at timestamp with time zone DEFAULT now(),
    room_token uuid DEFAULT gen_random_uuid() NOT NULL,
    room_closed_at timestamp with time zone,
    room_closed_by uuid,
    to_date_before_close date
);


--
-- Name: student_passports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_passports (
    student_id uuid NOT NULL,
    communication text[] DEFAULT '{}'::text[] NOT NULL,
    communication_note text,
    likes text,
    triggers text,
    calming text,
    eating text,
    eating_note text,
    toilet text,
    mobility text,
    safety text,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT student_passports_eating_check CHECK ((eating = ANY (ARRAY['self'::text, 'help'::text]))),
    CONSTRAINT student_passports_mobility_check CHECK ((mobility = ANY (ARRAY['self'::text, 'help'::text, 'wheelchair'::text]))),
    CONSTRAINT student_passports_toilet_check CHECK ((toilet = ANY (ARRAY['self'::text, 'help'::text, 'diaper'::text])))
);


--
-- Name: student_surveys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_surveys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    filled_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    status text DEFAULT 'empty'::text NOT NULL
);


--
-- Name: students; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.students (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    first_name text NOT NULL,
    middle_name text,
    last_name text NOT NULL,
    birth_date date NOT NULL,
    status public.student_status DEFAULT 'active'::public.student_status,
    archive_reason text,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    sending_school_id uuid,
    sending_school_other text,
    external_class text,
    egn text,
    therapist_psychologist_id uuid,
    therapist_speech_id uuid,
    therapist_rehab_id uuid,
    is_new boolean DEFAULT true,
    intensity text,
    is_traveling boolean DEFAULT false,
    external_class_letter text,
    therapist_rehab2_id uuid,
    archived_class_id uuid
);


--
-- Name: subjects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subjects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    allows_pullout boolean DEFAULT false NOT NULL,
    is_therapy boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: substitution_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.substitution_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    substitution_id uuid NOT NULL,
    substitute_staff_id uuid NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    over_norm boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    periods smallint[],
    order_id uuid
);


--
-- Name: substitution_kt_parts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.substitution_kt_parts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    substitution_id uuid NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    kt_article text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: substitution_no_cover; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.substitution_no_cover (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    substitution_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: substitutions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.substitutions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    absent_staff_id uuid NOT NULL,
    substitute_staff_id uuid,
    date_from date NOT NULL,
    date_to date NOT NULL,
    reason text DEFAULT 'vacation'::text NOT NULL,
    correspondence_id uuid,
    leave_order_number text,
    leave_order_date date,
    substitution_order_id uuid,
    bsch_eligible boolean,
    note text,
    academic_year_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    kt_article text,
    manual_order_number text,
    manual_order_date date,
    no_order_needed boolean DEFAULT false NOT NULL,
    over_norm boolean DEFAULT true NOT NULL,
    acting_staff_id uuid,
    leave_group uuid
);


--
-- Name: COLUMN substitutions.kt_article; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.substitutions.kt_article IS 'Член от КТ на отпуска на титуляря (155/157/159/161/162/168/169/170/176) — за справка-декларация и МОН импорт';


--
-- Name: teacher_ifo_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teacher_ifo_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    teacher_id uuid NOT NULL,
    student_id uuid NOT NULL,
    academic_year_id uuid NOT NULL,
    term smallint NOT NULL,
    day smallint NOT NULL,
    period smallint NOT NULL,
    subject_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT teacher_ifo_slots_day_check CHECK (((day >= 1) AND (day <= 5))),
    CONSTRAINT teacher_ifo_slots_period_check CHECK (((period >= 0) AND (period <= 13))),
    CONSTRAINT teacher_ifo_slots_term_check CHECK ((term = ANY (ARRAY[1, 2])))
);


--
-- Name: template_collections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.template_collections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    icon text DEFAULT 'folder'::text NOT NULL,
    sort integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: template_favorites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.template_favorites (
    staff_id uuid NOT NULL,
    template_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: therapist_changes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.therapist_changes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    student_id uuid NOT NULL,
    role text NOT NULL,
    old_staff_id uuid,
    new_staff_id uuid,
    changed_by uuid,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: therapist_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.therapist_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid NOT NULL,
    academic_year_id uuid NOT NULL,
    term smallint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: therapist_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.therapist_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    schedule_id uuid NOT NULL,
    day smallint NOT NULL,
    period smallint NOT NULL,
    student_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: user_favorites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_favorites (
    user_id uuid DEFAULT auth.uid() NOT NULL,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: visit_bookings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visit_bookings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    campaign_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    date date NOT NULL,
    period integer NOT NULL,
    class_name text,
    subject text,
    topic text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT visit_bookings_period_check CHECK (((period >= 0) AND (period <= 26)))
);


--
-- Name: visit_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visit_campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text DEFAULT 'Посещение на час'::text NOT NULL,
    focus_subject text,
    note text,
    date_from date NOT NULL,
    date_to date NOT NULL,
    excluded_dates date[] DEFAULT '{}'::date[] NOT NULL,
    per_day integer DEFAULT 2 NOT NULL,
    use_schedule boolean DEFAULT true NOT NULL,
    roles text[] DEFAULT '{class_teacher,teacher}'::text[] NOT NULL,
    is_open boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    slot_periods integer[] DEFAULT '{}'::integer[] NOT NULL,
    excluded_staff uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    slot_periods_pm integer[] DEFAULT '{}'::integer[] NOT NULL,
    per_day_pm integer DEFAULT 1 NOT NULL,
    CONSTRAINT visit_campaigns_check CHECK ((date_to >= date_from)),
    CONSTRAINT visit_campaigns_per_day_check CHECK (((per_day >= 1) AND (per_day <= 10))),
    CONSTRAINT visit_campaigns_per_day_pm_check CHECK (((per_day_pm >= 0) AND (per_day_pm <= 10)))
);


--
-- Name: visual_schedule_pictos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visual_schedule_pictos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    class_id uuid NOT NULL,
    subject_key text NOT NULL,
    picto text,
    label text,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: warning_acks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warning_acks (
    kind text NOT NULL,
    ref text NOT NULL,
    note text,
    acked_by uuid,
    acked_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: impersonation_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.impersonation_log ALTER COLUMN id SET DEFAULT nextval('public.impersonation_log_id_seq'::regclass);


--
-- Name: login_email_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_email_log ALTER COLUMN id SET DEFAULT nextval('public.login_email_log_id_seq'::regclass);


--
-- Name: site_audit id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_audit ALTER COLUMN id SET DEFAULT nextval('public.site_audit_id_seq'::regclass);


--
-- Name: abc_records abc_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abc_records
    ADD CONSTRAINT abc_records_pkey PRIMARY KEY (id);


--
-- Name: absence_entries absence_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absence_entries
    ADD CONSTRAINT absence_entries_pkey PRIMARY KEY (id);


--
-- Name: academic_calendar_days academic_calendar_days_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_calendar_days
    ADD CONSTRAINT academic_calendar_days_pkey PRIMARY KEY (date);


--
-- Name: academic_years academic_years_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_years
    ADD CONSTRAINT academic_years_name_key UNIQUE (name);


--
-- Name: academic_years academic_years_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_years
    ADD CONSTRAINT academic_years_pkey PRIMARY KEY (id);


--
-- Name: announcement_reads announcement_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcement_reads
    ADD CONSTRAINT announcement_reads_pkey PRIMARY KEY (announcement_id, user_id);


--
-- Name: announcements announcements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_pkey PRIMARY KEY (id);


--
-- Name: bullying_council_members bullying_council_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_council_members
    ADD CONSTRAINT bullying_council_members_pkey PRIMARY KEY (id);


--
-- Name: bullying_documents bullying_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_documents
    ADD CONSTRAINT bullying_documents_pkey PRIMARY KEY (id);


--
-- Name: bullying_protocols bullying_protocols_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_protocols
    ADD CONSTRAINT bullying_protocols_pkey PRIMARY KEY (id);


--
-- Name: cal_event_attendees cal_event_attendees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cal_event_attendees
    ADD CONSTRAINT cal_event_attendees_pkey PRIMARY KEY (event_id, staff_id);


--
-- Name: cal_events cal_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cal_events
    ADD CONSTRAINT cal_events_pkey PRIMARY KEY (id);


--
-- Name: calendar_deadlines calendar_deadlines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_deadlines
    ADD CONSTRAINT calendar_deadlines_pkey PRIMARY KEY (id);


--
-- Name: class_project_classes class_project_classes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_project_classes
    ADD CONSTRAINT class_project_classes_pkey PRIMARY KEY (project_id, class_id);


--
-- Name: class_projects class_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_projects
    ADD CONSTRAINT class_projects_pkey PRIMARY KEY (id);


--
-- Name: class_room_members class_room_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_members
    ADD CONSTRAINT class_room_members_pkey PRIMARY KEY (id);


--
-- Name: class_room_members class_room_members_room_id_student_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_members
    ADD CONSTRAINT class_room_members_room_id_student_id_key UNIQUE (room_id, student_id);


--
-- Name: class_room_messages class_room_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_messages
    ADD CONSTRAINT class_room_messages_pkey PRIMARY KEY (id);


--
-- Name: class_room_posts class_room_posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_posts
    ADD CONSTRAINT class_room_posts_pkey PRIMARY KEY (id);


--
-- Name: class_room_visits class_room_visits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_visits
    ADD CONSTRAINT class_room_visits_pkey PRIMARY KEY (id);


--
-- Name: class_rooms class_rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_rooms
    ADD CONSTRAINT class_rooms_pkey PRIMARY KEY (id);


--
-- Name: class_schedules class_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_schedules
    ADD CONSTRAINT class_schedules_pkey PRIMARY KEY (id);


--
-- Name: class_teacher_assignments class_teacher_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_teacher_assignments
    ADD CONSTRAINT class_teacher_assignments_pkey PRIMARY KEY (id);


--
-- Name: classes classes_name_academic_year_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.classes
    ADD CONSTRAINT classes_name_academic_year_id_key UNIQUE (name, academic_year_id);


--
-- Name: classes classes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.classes
    ADD CONSTRAINT classes_pkey PRIMARY KEY (id);


--
-- Name: committee_members committee_members_committee_id_staff_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_members
    ADD CONSTRAINT committee_members_committee_id_staff_id_key UNIQUE (committee_id, staff_id);


--
-- Name: committee_members committee_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_members
    ADD CONSTRAINT committee_members_pkey PRIMARY KEY (id);


--
-- Name: committee_sessions committee_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_sessions
    ADD CONSTRAINT committee_sessions_pkey PRIMARY KEY (id);


--
-- Name: committees committees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committees
    ADD CONSTRAINT committees_pkey PRIMARY KEY (id);


--
-- Name: contracts contracts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT contracts_pkey PRIMARY KEY (id);


--
-- Name: control_book_closures control_book_closures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_book_closures
    ADD CONSTRAINT control_book_closures_pkey PRIMARY KEY (academic_year_id);


--
-- Name: control_check_staff control_check_staff_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_check_staff
    ADD CONSTRAINT control_check_staff_pkey PRIMARY KEY (check_id, staff_id);


--
-- Name: control_checks control_checks_academic_year_id_book_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_checks
    ADD CONSTRAINT control_checks_academic_year_id_book_no_key UNIQUE (academic_year_id, book_no);


--
-- Name: control_checks control_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_checks
    ADD CONSTRAINT control_checks_pkey PRIMARY KEY (id);


--
-- Name: control_inspectors control_inspectors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_inspectors
    ADD CONSTRAINT control_inspectors_pkey PRIMARY KEY (staff_id);


--
-- Name: control_plan_items control_plan_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_plan_items
    ADD CONSTRAINT control_plan_items_pkey PRIMARY KEY (id);


--
-- Name: control_plans control_plans_academic_year_id_owner_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_plans
    ADD CONSTRAINT control_plans_academic_year_id_owner_id_key UNIQUE (academic_year_id, owner_id);


--
-- Name: control_plans control_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_plans
    ADD CONSTRAINT control_plans_pkey PRIMARY KEY (id);


--
-- Name: control_recommendations control_recommendations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_recommendations
    ADD CONSTRAINT control_recommendations_pkey PRIMARY KEY (id);


--
-- Name: control_templates control_templates_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_templates
    ADD CONSTRAINT control_templates_code_key UNIQUE (code);


--
-- Name: control_templates control_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_templates
    ADD CONSTRAINT control_templates_pkey PRIMARY KEY (id);


--
-- Name: coordinating_team_documents coordinating_team_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team_documents
    ADD CONSTRAINT coordinating_team_documents_pkey PRIMARY KEY (id);


--
-- Name: coordinating_team coordinating_team_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team
    ADD CONSTRAINT coordinating_team_pkey PRIMARY KEY (id);


--
-- Name: coordinating_team_sessions coordinating_team_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team_sessions
    ADD CONSTRAINT coordinating_team_sessions_pkey PRIMARY KEY (id);


--
-- Name: coordinating_team coordinating_team_staff_id_academic_year_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team
    ADD CONSTRAINT coordinating_team_staff_id_academic_year_id_key UNIQUE (staff_id, academic_year_id);


--
-- Name: correspondence correspondence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.correspondence
    ADD CONSTRAINT correspondence_pkey PRIMARY KEY (id);


--
-- Name: coud_enrollments coud_enrollments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coud_enrollments
    ADD CONSTRAINT coud_enrollments_pkey PRIMARY KEY (id);


--
-- Name: coud_enrollments coud_enrollments_student_id_academic_year_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coud_enrollments
    ADD CONSTRAINT coud_enrollments_student_id_academic_year_id_key UNIQUE (student_id, academic_year_id);


--
-- Name: coud_groups coud_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coud_groups
    ADD CONSTRAINT coud_groups_pkey PRIMARY KEY (id);


--
-- Name: council_acks council_acks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.council_acks
    ADD CONSTRAINT council_acks_pkey PRIMARY KEY (set_id, staff_id);


--
-- Name: council_files council_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.council_files
    ADD CONSTRAINT council_files_pkey PRIMARY KEY (id);


--
-- Name: council_sets council_sets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.council_sets
    ADD CONSTRAINT council_sets_pkey PRIMARY KEY (id);


--
-- Name: curriculum_lines curriculum_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_lines
    ADD CONSTRAINT curriculum_lines_pkey PRIMARY KEY (id);


--
-- Name: curriculum_name_map curriculum_name_map_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_name_map
    ADD CONSTRAINT curriculum_name_map_pkey PRIMARY KEY (kind, source_name);


--
-- Name: declaration_edits declaration_edits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.declaration_edits
    ADD CONSTRAINT declaration_edits_pkey PRIMARY KEY (staff_id, period_from, period_to);


--
-- Name: dev_assessments dev_assessments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_assessments
    ADD CONSTRAINT dev_assessments_pkey PRIMARY KEY (id);


--
-- Name: dev_gas dev_gas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_gas
    ADD CONSTRAINT dev_gas_pkey PRIMARY KEY (target_id, assessment_id);


--
-- Name: dev_profiles dev_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_profiles
    ADD CONSTRAINT dev_profiles_pkey PRIMARY KEY (student_id);


--
-- Name: dev_scores dev_scores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_scores
    ADD CONSTRAINT dev_scores_pkey PRIMARY KEY (assessment_id, skill_id);


--
-- Name: dev_skills dev_skills_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_skills
    ADD CONSTRAINT dev_skills_pkey PRIMARY KEY (id);


--
-- Name: dev_targets dev_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_targets
    ADD CONSTRAINT dev_targets_pkey PRIMARY KEY (id);


--
-- Name: dev_targets dev_targets_student_id_skill_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_targets
    ADD CONSTRAINT dev_targets_student_id_skill_id_key UNIQUE (student_id, skill_id);


--
-- Name: document_edits document_edits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_edits
    ADD CONSTRAINT document_edits_pkey PRIMARY KEY (id);


--
-- Name: document_templates document_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_templates
    ADD CONSTRAINT document_templates_pkey PRIMARY KEY (id);


--
-- Name: documents documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_pkey PRIMARY KEY (id);


--
-- Name: documents documents_student_id_academic_year_id_doc_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_student_id_academic_year_id_doc_type_key UNIQUE (student_id, academic_year_id, doc_type);


--
-- Name: dtt_sessions dtt_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtt_sessions
    ADD CONSTRAINT dtt_sessions_pkey PRIMARY KEY (id);


--
-- Name: dtt_targets dtt_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtt_targets
    ADD CONSTRAINT dtt_targets_pkey PRIMARY KEY (id);


--
-- Name: duty_pool duty_pool_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duty_pool
    ADD CONSTRAINT duty_pool_pkey PRIMARY KEY (academic_year_id, staff_id);


--
-- Name: duty_slots duty_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duty_slots
    ADD CONSTRAINT duty_slots_pkey PRIMARY KEY (id);


--
-- Name: educator_slots educator_slots_educator_id_academic_year_id_term_day_period_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.educator_slots
    ADD CONSTRAINT educator_slots_educator_id_academic_year_id_term_day_period_key UNIQUE (educator_id, academic_year_id, term, day, period);


--
-- Name: educator_slots educator_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.educator_slots
    ADD CONSTRAINT educator_slots_pkey PRIMARY KEY (id);


--
-- Name: eplr_attachments eplr_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_attachments
    ADD CONSTRAINT eplr_attachments_pkey PRIMARY KEY (id);


--
-- Name: eplr_external_members eplr_external_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_external_members
    ADD CONSTRAINT eplr_external_members_pkey PRIMARY KEY (id);


--
-- Name: eplr_schedule_slots eplr_schedule_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedule_slots
    ADD CONSTRAINT eplr_schedule_slots_pkey PRIMARY KEY (id);


--
-- Name: eplr_schedule_slots eplr_schedule_slots_schedule_id_student_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedule_slots
    ADD CONSTRAINT eplr_schedule_slots_schedule_id_student_id_key UNIQUE (schedule_id, student_id);


--
-- Name: eplr_schedules eplr_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedules
    ADD CONSTRAINT eplr_schedules_pkey PRIMARY KEY (id);


--
-- Name: eplr_schedules eplr_schedules_year_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedules
    ADD CONSTRAINT eplr_schedules_year_name_key UNIQUE (academic_year_id, name);


--
-- Name: eplr_teams eplr_teams_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_teams
    ADD CONSTRAINT eplr_teams_pkey PRIMARY KEY (id);


--
-- Name: eplr_teams eplr_teams_student_id_academic_year_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_teams
    ADD CONSTRAINT eplr_teams_student_id_academic_year_id_key UNIQUE (student_id, academic_year_id);


--
-- Name: eval_access eval_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_access
    ADD CONSTRAINT eval_access_pkey PRIMARY KEY (staff_id, kind);


--
-- Name: eval_attest_defer eval_attest_defer_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_attest_defer
    ADD CONSTRAINT eval_attest_defer_pkey PRIMARY KEY (staff_id);


--
-- Name: eval_attest_history eval_attest_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_attest_history
    ADD CONSTRAINT eval_attest_history_pkey PRIMARY KEY (id);


--
-- Name: eval_campaigns eval_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_campaigns
    ADD CONSTRAINT eval_campaigns_pkey PRIMARY KEY (id);


--
-- Name: eval_commission eval_commission_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_commission
    ADD CONSTRAINT eval_commission_pkey PRIMARY KEY (campaign_id, staff_id);


--
-- Name: eval_external eval_external_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_external
    ADD CONSTRAINT eval_external_pkey PRIMARY KEY (id);


--
-- Name: eval_files eval_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_files
    ADD CONSTRAINT eval_files_pkey PRIMARY KEY (id);


--
-- Name: eval_funds eval_funds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_funds
    ADD CONSTRAINT eval_funds_pkey PRIMARY KEY (campaign_id, grp);


--
-- Name: eval_participants eval_participants_campaign_id_staff_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_participants
    ADD CONSTRAINT eval_participants_campaign_id_staff_id_key UNIQUE (campaign_id, staff_id);


--
-- Name: eval_participants eval_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_participants
    ADD CONSTRAINT eval_participants_pkey PRIMARY KEY (id);


--
-- Name: eval_pay eval_pay_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_pay
    ADD CONSTRAINT eval_pay_pkey PRIMARY KEY (participant_id);


--
-- Name: eval_scores eval_scores_ext_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_scores
    ADD CONSTRAINT eval_scores_ext_uq UNIQUE (participant_id, ext_id);


--
-- Name: eval_scores eval_scores_member_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_scores
    ADD CONSTRAINT eval_scores_member_uq UNIQUE (participant_id, member_id);


--
-- Name: eval_scores eval_scores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_scores
    ADD CONSTRAINT eval_scores_pkey PRIMARY KEY (id);


--
-- Name: eval_support eval_support_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_support
    ADD CONSTRAINT eval_support_pkey PRIMARY KEY (participant_id);


--
-- Name: eval_templates eval_templates_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_templates
    ADD CONSTRAINT eval_templates_code_key UNIQUE (code);


--
-- Name: eval_templates eval_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_templates
    ADD CONSTRAINT eval_templates_pkey PRIMARY KEY (id);


--
-- Name: facility_issue_events facility_issue_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.facility_issue_events
    ADD CONSTRAINT facility_issue_events_pkey PRIMARY KEY (id);


--
-- Name: facility_issues facility_issues_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.facility_issues
    ADD CONSTRAINT facility_issues_pkey PRIMARY KEY (id);


--
-- Name: gallery_albums gallery_albums_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gallery_albums
    ADD CONSTRAINT gallery_albums_pkey PRIMARY KEY (id);


--
-- Name: gallery_photos gallery_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gallery_photos
    ADD CONSTRAINT gallery_photos_pkey PRIMARY KEY (id);


--
-- Name: impersonation_log impersonation_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.impersonation_log
    ADD CONSTRAINT impersonation_log_pkey PRIMARY KEY (id);


--
-- Name: incident_cases incident_cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_cases
    ADD CONSTRAINT incident_cases_pkey PRIMARY KEY (id);


--
-- Name: incident_events incident_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_events
    ADD CONSTRAINT incident_events_pkey PRIMARY KEY (id);


--
-- Name: incident_participants incident_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_participants
    ADD CONSTRAINT incident_participants_pkey PRIMARY KEY (id);


--
-- Name: job_subscribers job_subscribers_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_subscribers
    ADD CONSTRAINT job_subscribers_email_key UNIQUE (email);


--
-- Name: job_subscribers job_subscribers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_subscribers
    ADD CONSTRAINT job_subscribers_pkey PRIMARY KEY (id);


--
-- Name: lecturer_checks lecturer_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_checks
    ADD CONSTRAINT lecturer_checks_pkey PRIMARY KEY (id);


--
-- Name: lecturer_checks lecturer_checks_staff_id_kind_period_from_period_to_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_checks
    ADD CONSTRAINT lecturer_checks_staff_id_kind_period_from_period_to_key UNIQUE (staff_id, kind, period_from, period_to);


--
-- Name: lecturer_declarations lecturer_declarations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_declarations
    ADD CONSTRAINT lecturer_declarations_pkey PRIMARY KEY (id);


--
-- Name: lecturer_orders lecturer_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_orders
    ADD CONSTRAINT lecturer_orders_pkey PRIMARY KEY (academic_year_id, staff_id, kind);


--
-- Name: lecturer_plans lecturer_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_plans
    ADD CONSTRAINT lecturer_plans_pkey PRIMARY KEY (id);


--
-- Name: lecturer_plans lecturer_plans_staff_id_academic_year_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_plans
    ADD CONSTRAINT lecturer_plans_staff_id_academic_year_id_key UNIQUE (staff_id, academic_year_id);


--
-- Name: lecturer_rates lecturer_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_rates
    ADD CONSTRAINT lecturer_rates_pkey PRIMARY KEY (id);


--
-- Name: lecturer_slots lecturer_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_slots
    ADD CONSTRAINT lecturer_slots_pkey PRIMARY KEY (id);


--
-- Name: lesson_bank_items lesson_bank_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lesson_bank_items
    ADD CONSTRAINT lesson_bank_items_pkey PRIMARY KEY (id);


--
-- Name: lesson_bank_owners lesson_bank_owners_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lesson_bank_owners
    ADD CONSTRAINT lesson_bank_owners_pkey PRIMARY KEY (item_id);


--
-- Name: lesson_bank_uses lesson_bank_uses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lesson_bank_uses
    ADD CONSTRAINT lesson_bank_uses_pkey PRIMARY KEY (item_id, staff_id);


--
-- Name: login_email_log login_email_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_email_log
    ADD CONSTRAINT login_email_log_pkey PRIMARY KEY (id);


--
-- Name: material_sources material_sources_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_sources
    ADD CONSTRAINT material_sources_name_key UNIQUE (name);


--
-- Name: material_sources material_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_sources
    ADD CONSTRAINT material_sources_pkey PRIMARY KEY (id);


--
-- Name: materials materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_pkey PRIMARY KEY (id);


--
-- Name: monthly_absences monthly_absences_class_id_month_year_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_absences
    ADD CONSTRAINT monthly_absences_class_id_month_year_key UNIQUE (class_id, month, year);


--
-- Name: monthly_absences monthly_absences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_absences
    ADD CONSTRAINT monthly_absences_pkey PRIMARY KEY (id);


--
-- Name: motor_goals motor_goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_goals
    ADD CONSTRAINT motor_goals_pkey PRIMARY KEY (id);


--
-- Name: motor_results motor_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_results
    ADD CONSTRAINT motor_results_pkey PRIMARY KEY (session_id, item);


--
-- Name: motor_sessions motor_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_sessions
    ADD CONSTRAINT motor_sessions_pkey PRIMARY KEY (id);


--
-- Name: mtg_attendance mtg_attendance_meeting_id_staff_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_attendance
    ADD CONSTRAINT mtg_attendance_meeting_id_staff_id_key UNIQUE (meeting_id, staff_id);


--
-- Name: mtg_attendance mtg_attendance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_attendance
    ADD CONSTRAINT mtg_attendance_pkey PRIMARY KEY (id);


--
-- Name: mtg_decisions mtg_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_decisions
    ADD CONSTRAINT mtg_decisions_pkey PRIMARY KEY (id);


--
-- Name: mtg_items mtg_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_items
    ADD CONSTRAINT mtg_items_pkey PRIMARY KEY (id);


--
-- Name: mtg_meetings mtg_meetings_body_academic_year_id_meeting_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_meetings
    ADD CONSTRAINT mtg_meetings_body_academic_year_id_meeting_no_key UNIQUE (body, academic_year_id, meeting_no);


--
-- Name: mtg_meetings mtg_meetings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_meetings
    ADD CONSTRAINT mtg_meetings_pkey PRIMARY KEY (id);


--
-- Name: nomenclature_items nomenclature_items_item_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nomenclature_items
    ADD CONSTRAINT nomenclature_items_item_code_key UNIQUE (item_code);


--
-- Name: nomenclature_items nomenclature_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nomenclature_items
    ADD CONSTRAINT nomenclature_items_pkey PRIMARY KEY (id);


--
-- Name: online_room_messages online_room_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_messages
    ADD CONSTRAINT online_room_messages_pkey PRIMARY KEY (id);


--
-- Name: online_room_posts online_room_posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_posts
    ADD CONSTRAINT online_room_posts_pkey PRIMARY KEY (id);


--
-- Name: online_room_visits online_room_visits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_visits
    ADD CONSTRAINT online_room_visits_pkey PRIMARY KEY (id);


--
-- Name: order_drafts order_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_drafts
    ADD CONSTRAINT order_drafts_pkey PRIMARY KEY (id);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: parent_workshop_leaders parent_workshop_leaders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshop_leaders
    ADD CONSTRAINT parent_workshop_leaders_pkey PRIMARY KEY (academic_year_id, staff_id);


--
-- Name: parent_workshop_setup parent_workshop_setup_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshop_setup
    ADD CONSTRAINT parent_workshop_setup_pkey PRIMARY KEY (academic_year_id);


--
-- Name: parent_workshops parent_workshops_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshops
    ADD CONSTRAINT parent_workshops_pkey PRIMARY KEY (id);


--
-- Name: pecs_items pecs_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_items
    ADD CONSTRAINT pecs_items_pkey PRIMARY KEY (id);


--
-- Name: pecs_phase_log pecs_phase_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_phase_log
    ADD CONSTRAINT pecs_phase_log_pkey PRIMARY KEY (id);


--
-- Name: pecs_preferences pecs_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_preferences
    ADD CONSTRAINT pecs_preferences_pkey PRIMARY KEY (id);


--
-- Name: pecs_profiles pecs_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_profiles
    ADD CONSTRAINT pecs_profiles_pkey PRIMARY KEY (student_id);


--
-- Name: pecs_sessions pecs_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_sessions
    ADD CONSTRAINT pecs_sessions_pkey PRIMARY KEY (id);


--
-- Name: pecs_trials pecs_trials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_trials
    ADD CONSTRAINT pecs_trials_pkey PRIMARY KEY (id);


--
-- Name: portfolio_dates portfolio_dates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_dates
    ADD CONSTRAINT portfolio_dates_pkey PRIMARY KEY (id);


--
-- Name: portfolio_media portfolio_media_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_media
    ADD CONSTRAINT portfolio_media_pkey PRIMARY KEY (id);


--
-- Name: portfolio_post_classes portfolio_post_classes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_classes
    ADD CONSTRAINT portfolio_post_classes_pkey PRIMARY KEY (post_id, class_id);


--
-- Name: portfolio_post_groups portfolio_post_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_groups
    ADD CONSTRAINT portfolio_post_groups_pkey PRIMARY KEY (post_id, group_id);


--
-- Name: portfolio_post_staff portfolio_post_staff_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_staff
    ADD CONSTRAINT portfolio_post_staff_pkey PRIMARY KEY (post_id, staff_id);


--
-- Name: portfolio_posts portfolio_posts_legacy_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_posts
    ADD CONSTRAINT portfolio_posts_legacy_project_id_key UNIQUE (legacy_project_id);


--
-- Name: portfolio_posts portfolio_posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_posts
    ADD CONSTRAINT portfolio_posts_pkey PRIMARY KEY (id);


--
-- Name: pp_eval_links pp_eval_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_eval_links
    ADD CONSTRAINT pp_eval_links_pkey PRIMARY KEY (participant_id, item_id, criterion);


--
-- Name: pp_files pp_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_files
    ADD CONSTRAINT pp_files_pkey PRIMARY KEY (id);


--
-- Name: pp_goals pp_goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_goals
    ADD CONSTRAINT pp_goals_pkey PRIMARY KEY (id);


--
-- Name: pp_items pp_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_items
    ADD CONSTRAINT pp_items_pkey PRIMARY KEY (id);


--
-- Name: pp_profile pp_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_profile
    ADD CONSTRAINT pp_profile_pkey PRIMARY KEY (staff_id);


--
-- Name: pp_trainings pp_trainings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_trainings
    ADD CONSTRAINT pp_trainings_pkey PRIMARY KEY (id);


--
-- Name: procurement_files procurement_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.procurement_files
    ADD CONSTRAINT procurement_files_pkey PRIMARY KEY (id);


--
-- Name: procurements procurements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.procurements
    ADD CONSTRAINT procurements_pkey PRIMARY KEY (id);


--
-- Name: recurring_task_completions recurring_task_completions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_task_completions
    ADD CONSTRAINT recurring_task_completions_pkey PRIMARY KEY (id);


--
-- Name: recurring_task_completions recurring_task_completions_task_id_occurrence_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_task_completions
    ADD CONSTRAINT recurring_task_completions_task_id_occurrence_date_key UNIQUE (task_id, occurrence_date);


--
-- Name: recurring_tasks recurring_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_tasks
    ADD CONSTRAINT recurring_tasks_pkey PRIMARY KEY (id);


--
-- Name: remelka_assessments remelka_assessments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_assessments
    ADD CONSTRAINT remelka_assessments_pkey PRIMARY KEY (id);


--
-- Name: remelka_goals remelka_goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_goals
    ADD CONSTRAINT remelka_goals_pkey PRIMARY KEY (id);


--
-- Name: remelka_goals remelka_goals_student_id_skill_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_goals
    ADD CONSTRAINT remelka_goals_student_id_skill_id_key UNIQUE (student_id, skill_id);


--
-- Name: remelka_profiles remelka_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_profiles
    ADD CONSTRAINT remelka_profiles_pkey PRIMARY KEY (student_id);


--
-- Name: remelka_results remelka_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_results
    ADD CONSTRAINT remelka_results_pkey PRIMARY KEY (assessment_id, skill_id);


--
-- Name: remelka_session_items remelka_session_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_session_items
    ADD CONSTRAINT remelka_session_items_pkey PRIMARY KEY (id);


--
-- Name: remelka_sessions remelka_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_sessions
    ADD CONSTRAINT remelka_sessions_pkey PRIMARY KEY (id);


--
-- Name: remelka_skills remelka_skills_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_skills
    ADD CONSTRAINT remelka_skills_code_key UNIQUE (code);


--
-- Name: remelka_skills remelka_skills_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_skills
    ADD CONSTRAINT remelka_skills_pkey PRIMARY KEY (id);


--
-- Name: ruo_change_details ruo_change_details_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ruo_change_details
    ADD CONSTRAINT ruo_change_details_pkey PRIMARY KEY (snapshot_id, student_id, kind);


--
-- Name: ruo_snapshots ruo_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ruo_snapshots
    ADD CONSTRAINT ruo_snapshots_pkey PRIMARY KEY (id);


--
-- Name: schedule_locks schedule_locks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_locks
    ADD CONSTRAINT schedule_locks_pkey PRIMARY KEY (academic_year_id, term);


--
-- Name: schedule_slots schedule_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_pkey PRIMARY KEY (id);


--
-- Name: schedule_slots schedule_slots_sched_day_period_staff_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_sched_day_period_staff_key UNIQUE (schedule_id, day, period, staff_id);


--
-- Name: school_files school_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.school_files
    ADD CONSTRAINT school_files_pkey PRIMARY KEY (id);


--
-- Name: school_year_ends school_year_ends_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.school_year_ends
    ADD CONSTRAINT school_year_ends_pkey PRIMARY KEY (academic_year_id, grp);


--
-- Name: sending_schools sending_schools_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sending_schools
    ADD CONSTRAINT sending_schools_pkey PRIMARY KEY (id);


--
-- Name: site_audit site_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_audit
    ADD CONSTRAINT site_audit_pkey PRIMARY KEY (id);


--
-- Name: site_documents site_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_documents
    ADD CONSTRAINT site_documents_pkey PRIMARY KEY (id);


--
-- Name: site_events site_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_events
    ADD CONSTRAINT site_events_pkey PRIMARY KEY (id);


--
-- Name: site_jobs site_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_jobs
    ADD CONSTRAINT site_jobs_pkey PRIMARY KEY (id);


--
-- Name: site_news site_news_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_news
    ADD CONSTRAINT site_news_pkey PRIMARY KEY (id);


--
-- Name: site_settings site_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_settings
    ADD CONSTRAINT site_settings_pkey PRIMARY KEY (key);


--
-- Name: site_team site_team_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_team
    ADD CONSTRAINT site_team_pkey PRIMARY KEY (staff_id);


--
-- Name: staff_birthdays staff_birthdays_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_birthdays
    ADD CONSTRAINT staff_birthdays_pkey PRIMARY KEY (staff_id);


--
-- Name: staff_files staff_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_files
    ADD CONSTRAINT staff_files_pkey PRIMARY KEY (id);


--
-- Name: staff_folders staff_folders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_folders
    ADD CONSTRAINT staff_folders_pkey PRIMARY KEY (id);


--
-- Name: staff_namedays staff_namedays_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_namedays
    ADD CONSTRAINT staff_namedays_pkey PRIMARY KEY (staff_id);


--
-- Name: staff_profiles staff_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_profiles
    ADD CONSTRAINT staff_profiles_pkey PRIMARY KEY (id);


--
-- Name: staff_profiles staff_profiles_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_profiles
    ADD CONSTRAINT staff_profiles_user_id_key UNIQUE (user_id);


--
-- Name: student_absences student_absences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_absences
    ADD CONSTRAINT student_absences_pkey PRIMARY KEY (id);


--
-- Name: student_attachments student_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_attachments
    ADD CONSTRAINT student_attachments_pkey PRIMARY KEY (id);


--
-- Name: student_class_moves student_class_moves_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_class_moves
    ADD CONSTRAINT student_class_moves_pkey PRIMARY KEY (id);


--
-- Name: student_declarations student_declarations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_declarations
    ADD CONSTRAINT student_declarations_pkey PRIMARY KEY (id);


--
-- Name: student_documents student_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_documents
    ADD CONSTRAINT student_documents_pkey PRIMARY KEY (id);


--
-- Name: student_documents student_documents_student_id_doc_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_documents
    ADD CONSTRAINT student_documents_student_id_doc_type_key UNIQUE (student_id, doc_type);


--
-- Name: student_drive_files student_drive_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_drive_files
    ADD CONSTRAINT student_drive_files_pkey PRIMARY KEY (id);


--
-- Name: student_enrollments student_enrollments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_enrollments
    ADD CONSTRAINT student_enrollments_pkey PRIMARY KEY (id);


--
-- Name: student_enrollments student_enrollments_student_id_academic_year_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_enrollments
    ADD CONSTRAINT student_enrollments_student_id_academic_year_id_key UNIQUE (student_id, academic_year_id);


--
-- Name: student_guardians student_guardians_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_guardians
    ADD CONSTRAINT student_guardians_pkey PRIMARY KEY (id);


--
-- Name: student_ores student_ores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_ores
    ADD CONSTRAINT student_ores_pkey PRIMARY KEY (id);


--
-- Name: student_passports student_passports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_passports
    ADD CONSTRAINT student_passports_pkey PRIMARY KEY (student_id);


--
-- Name: student_surveys student_surveys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_surveys
    ADD CONSTRAINT student_surveys_pkey PRIMARY KEY (id);


--
-- Name: student_surveys student_surveys_student_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_surveys
    ADD CONSTRAINT student_surveys_student_id_key UNIQUE (student_id);


--
-- Name: students students_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_pkey PRIMARY KEY (id);


--
-- Name: subjects subjects_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_name_key UNIQUE (name);


--
-- Name: subjects subjects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_pkey PRIMARY KEY (id);


--
-- Name: substitution_assignments substitution_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_assignments
    ADD CONSTRAINT substitution_assignments_pkey PRIMARY KEY (id);


--
-- Name: substitution_kt_parts substitution_kt_parts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_kt_parts
    ADD CONSTRAINT substitution_kt_parts_pkey PRIMARY KEY (id);


--
-- Name: substitution_no_cover substitution_no_cover_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_no_cover
    ADD CONSTRAINT substitution_no_cover_pkey PRIMARY KEY (id);


--
-- Name: substitutions substitutions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_pkey PRIMARY KEY (id);


--
-- Name: teacher_ifo_slots teacher_ifo_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_ifo_slots
    ADD CONSTRAINT teacher_ifo_slots_pkey PRIMARY KEY (id);


--
-- Name: teacher_ifo_slots teacher_ifo_slots_teacher_id_student_id_academic_year_id_te_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_ifo_slots
    ADD CONSTRAINT teacher_ifo_slots_teacher_id_student_id_academic_year_id_te_key UNIQUE (teacher_id, student_id, academic_year_id, term, day, period);


--
-- Name: template_collections template_collections_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.template_collections
    ADD CONSTRAINT template_collections_name_key UNIQUE (name);


--
-- Name: template_collections template_collections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.template_collections
    ADD CONSTRAINT template_collections_pkey PRIMARY KEY (id);


--
-- Name: template_favorites template_favorites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.template_favorites
    ADD CONSTRAINT template_favorites_pkey PRIMARY KEY (staff_id, template_id);


--
-- Name: therapist_changes therapist_changes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_changes
    ADD CONSTRAINT therapist_changes_pkey PRIMARY KEY (id);


--
-- Name: therapist_schedules therapist_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_schedules
    ADD CONSTRAINT therapist_schedules_pkey PRIMARY KEY (id);


--
-- Name: therapist_schedules therapist_schedules_staff_id_academic_year_id_term_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_schedules
    ADD CONSTRAINT therapist_schedules_staff_id_academic_year_id_term_key UNIQUE (staff_id, academic_year_id, term);


--
-- Name: therapist_slots therapist_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_slots
    ADD CONSTRAINT therapist_slots_pkey PRIMARY KEY (id);


--
-- Name: therapist_slots therapist_slots_sched_day_period_student_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_slots
    ADD CONSTRAINT therapist_slots_sched_day_period_student_key UNIQUE (schedule_id, day, period, student_id);


--
-- Name: class_schedules uniq_class_sched; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_schedules
    ADD CONSTRAINT uniq_class_sched UNIQUE (academic_year_id, term, class_id);


--
-- Name: class_schedules uniq_student_sched; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_schedules
    ADD CONSTRAINT uniq_student_sched UNIQUE (academic_year_id, term, student_id);


--
-- Name: user_favorites user_favorites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_favorites
    ADD CONSTRAINT user_favorites_pkey PRIMARY KEY (user_id);


--
-- Name: visit_bookings visit_bookings_campaign_id_date_period_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_bookings
    ADD CONSTRAINT visit_bookings_campaign_id_date_period_key UNIQUE (campaign_id, date, period);


--
-- Name: visit_bookings visit_bookings_campaign_id_staff_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_bookings
    ADD CONSTRAINT visit_bookings_campaign_id_staff_id_key UNIQUE (campaign_id, staff_id);


--
-- Name: visit_bookings visit_bookings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_bookings
    ADD CONSTRAINT visit_bookings_pkey PRIMARY KEY (id);


--
-- Name: visit_campaigns visit_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_campaigns
    ADD CONSTRAINT visit_campaigns_pkey PRIMARY KEY (id);


--
-- Name: visual_schedule_pictos visual_schedule_pictos_class_id_subject_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visual_schedule_pictos
    ADD CONSTRAINT visual_schedule_pictos_class_id_subject_key_key UNIQUE (class_id, subject_key);


--
-- Name: visual_schedule_pictos visual_schedule_pictos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visual_schedule_pictos
    ADD CONSTRAINT visual_schedule_pictos_pkey PRIMARY KEY (id);


--
-- Name: warning_acks warning_acks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warning_acks
    ADD CONSTRAINT warning_acks_pkey PRIMARY KEY (kind, ref);


--
-- Name: abc_records_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX abc_records_idx ON public.abc_records USING btree (student_id, occurred_on);


--
-- Name: cal_event_attendees_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cal_event_attendees_staff_idx ON public.cal_event_attendees USING btree (staff_id);


--
-- Name: cal_events_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cal_events_owner_idx ON public.cal_events USING btree (owner_id);


--
-- Name: cal_events_range_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cal_events_range_idx ON public.cal_events USING btree (starts_at, ends_at);


--
-- Name: class_room_members_token_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX class_room_members_token_idx ON public.class_room_members USING btree (token);


--
-- Name: class_room_messages_room_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX class_room_messages_room_idx ON public.class_room_messages USING btree (room_id, created_at);


--
-- Name: class_room_posts_room_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX class_room_posts_room_idx ON public.class_room_posts USING btree (room_id, created_at DESC);


--
-- Name: class_room_visits_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX class_room_visits_idx ON public.class_room_visits USING btree (room_id, member_id, visited_at);


--
-- Name: class_rooms_class_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX class_rooms_class_idx ON public.class_rooms USING btree (class_id, from_date DESC);


--
-- Name: control_check_staff_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_check_staff_staff_idx ON public.control_check_staff USING btree (staff_id);


--
-- Name: control_checks_follow_up_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_checks_follow_up_idx ON public.control_checks USING btree (follow_up_of);


--
-- Name: control_checks_inspector_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_checks_inspector_idx ON public.control_checks USING btree (inspector_id);


--
-- Name: control_checks_plan_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_checks_plan_item_idx ON public.control_checks USING btree (plan_item_id);


--
-- Name: control_checks_visit_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_checks_visit_idx ON public.control_checks USING btree (visit_booking_id);


--
-- Name: control_checks_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_checks_year_idx ON public.control_checks USING btree (academic_year_id, check_date);


--
-- Name: control_plan_items_plan_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_plan_items_plan_idx ON public.control_plan_items USING btree (plan_id, month);


--
-- Name: control_recommendations_check_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_recommendations_check_idx ON public.control_recommendations USING btree (check_id);


--
-- Name: control_recommendations_resp_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX control_recommendations_resp_idx ON public.control_recommendations USING btree (responsible_id);


--
-- Name: curriculum_lines_class_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX curriculum_lines_class_idx ON public.curriculum_lines USING btree (class_id);


--
-- Name: curriculum_lines_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX curriculum_lines_staff_idx ON public.curriculum_lines USING btree (staff_id);


--
-- Name: curriculum_lines_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX curriculum_lines_year_idx ON public.curriculum_lines USING btree (academic_year_id);


--
-- Name: dev_assessments_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dev_assessments_student_idx ON public.dev_assessments USING btree (student_id, assessed_on);


--
-- Name: dtt_sessions_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dtt_sessions_idx ON public.dtt_sessions USING btree (target_id, held_on);


--
-- Name: dtt_targets_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dtt_targets_idx ON public.dtt_targets USING btree (student_id, status);


--
-- Name: educator_slots_lookup_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX educator_slots_lookup_idx ON public.educator_slots USING btree (educator_id, academic_year_id, term);


--
-- Name: eval_attest_history_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX eval_attest_history_staff_idx ON public.eval_attest_history USING btree (staff_id);


--
-- Name: eval_external_campaign_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX eval_external_campaign_idx ON public.eval_external USING btree (campaign_id);


--
-- Name: eval_files_participant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX eval_files_participant_idx ON public.eval_files USING btree (participant_id);


--
-- Name: eval_participants_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX eval_participants_staff_idx ON public.eval_participants USING btree (staff_id);


--
-- Name: facility_issue_events_issue_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX facility_issue_events_issue_idx ON public.facility_issue_events USING btree (issue_id, created_at);


--
-- Name: facility_issues_reporter_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX facility_issues_reporter_idx ON public.facility_issues USING btree (reporter_id);


--
-- Name: facility_issues_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX facility_issues_status_idx ON public.facility_issues USING btree (status, urgent DESC, created_at DESC);


--
-- Name: idx_bcm_staff; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bcm_staff ON public.bullying_council_members USING btree (staff_id);


--
-- Name: idx_bcm_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bcm_year ON public.bullying_council_members USING btree (academic_year_id);


--
-- Name: idx_bd_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bd_year ON public.bullying_documents USING btree (academic_year_id);


--
-- Name: idx_bp_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bp_year ON public.bullying_protocols USING btree (academic_year_id);


--
-- Name: idx_council_files_set; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_council_files_set ON public.council_files USING btree (set_id);


--
-- Name: idx_council_sets_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_council_sets_date ON public.council_sets USING btree (event_date DESC);


--
-- Name: idx_cpc_class; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cpc_class ON public.class_project_classes USING btree (class_id);


--
-- Name: idx_eplr_attachments_student; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eplr_attachments_student ON public.eplr_attachments USING btree (student_id, academic_year_id);


--
-- Name: idx_eplr_teams_psychologist_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eplr_teams_psychologist_id ON public.eplr_teams USING btree (psychologist_id);


--
-- Name: idx_eplr_teams_rehabilitator_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eplr_teams_rehabilitator_id ON public.eplr_teams USING btree (rehabilitator_id);


--
-- Name: idx_eplr_teams_speech_therapist_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eplr_teams_speech_therapist_id ON public.eplr_teams USING btree (speech_therapist_id);


--
-- Name: idx_eplr_teams_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eplr_teams_student_id ON public.eplr_teams USING btree (student_id);


--
-- Name: idx_ext_members_student; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ext_members_student ON public.eplr_external_members USING btree (student_id, academic_year_id);


--
-- Name: idx_lecdecl_staff; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lecdecl_staff ON public.lecturer_declarations USING btree (staff_id);


--
-- Name: idx_lecturer_dates; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lecturer_dates ON public.lecturer_slots USING btree (date_from, date_to);


--
-- Name: idx_lecturer_staff; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lecturer_staff ON public.lecturer_slots USING btree (staff_id);


--
-- Name: idx_nom_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_nom_code ON public.nomenclature_items USING btree (item_code);


--
-- Name: idx_nom_section; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_nom_section ON public.nomenclature_items USING btree (section_code);


--
-- Name: idx_one_current_year; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_one_current_year ON public.academic_years USING btree (is_current) WHERE (is_current = true);


--
-- Name: idx_rtc_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rtc_task ON public.recurring_task_completions USING btree (task_id);


--
-- Name: idx_schedule_slots_staff; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_schedule_slots_staff ON public.schedule_slots USING btree (staff_id);


--
-- Name: idx_school_files_school; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_school_files_school ON public.school_files USING btree (school_id);


--
-- Name: idx_slots_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_slots_date ON public.eplr_schedule_slots USING btree (meeting_date);


--
-- Name: idx_slots_schedule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_slots_schedule ON public.eplr_schedule_slots USING btree (schedule_id);


--
-- Name: idx_student_decl_student; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_decl_student ON public.student_declarations USING btree (student_id);


--
-- Name: idx_student_documents_student; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_documents_student ON public.student_documents USING btree (student_id);


--
-- Name: idx_student_documents_valid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_documents_valid ON public.student_documents USING btree (valid_until);


--
-- Name: idx_student_enrollments_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_enrollments_class_id ON public.student_enrollments USING btree (class_id);


--
-- Name: idx_student_enrollments_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_student_enrollments_student_id ON public.student_enrollments USING btree (student_id);


--
-- Name: idx_students_therapist_psych; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_students_therapist_psych ON public.students USING btree (therapist_psychologist_id);


--
-- Name: idx_students_therapist_rehab; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_students_therapist_rehab ON public.students USING btree (therapist_rehab_id);


--
-- Name: idx_students_therapist_speech; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_students_therapist_speech ON public.students USING btree (therapist_speech_id);


--
-- Name: idx_subst_absent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subst_absent ON public.substitutions USING btree (absent_staff_id);


--
-- Name: idx_subst_assign_sub; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subst_assign_sub ON public.substitution_assignments USING btree (substitution_id);


--
-- Name: idx_subst_dates; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subst_dates ON public.substitutions USING btree (date_from, date_to);


--
-- Name: idx_subst_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subst_order ON public.substitutions USING btree (substitution_order_id);


--
-- Name: idx_teacher_ifo_student; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_ifo_student ON public.teacher_ifo_slots USING btree (student_id, academic_year_id, term);


--
-- Name: idx_teacher_ifo_teacher; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_teacher_ifo_teacher ON public.teacher_ifo_slots USING btree (teacher_id, academic_year_id, term);


--
-- Name: idx_templates_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_templates_category ON public.document_templates USING btree (category, title);


--
-- Name: idx_therapist_slots_student; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_therapist_slots_student ON public.therapist_slots USING btree (student_id, day, period);


--
-- Name: incident_cases_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX incident_cases_year_idx ON public.incident_cases USING btree (academic_year_id, occurred_on);


--
-- Name: incident_events_case_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX incident_events_case_idx ON public.incident_events USING btree (case_id, at);


--
-- Name: incident_participants_case_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX incident_participants_case_idx ON public.incident_participants USING btree (case_id);


--
-- Name: incident_participants_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX incident_participants_student_idx ON public.incident_participants USING btree (student_id);


--
-- Name: lesson_bank_items_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX lesson_bank_items_created_idx ON public.lesson_bank_items USING btree (created_at DESC);


--
-- Name: materials_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX materials_created_idx ON public.materials USING btree (created_at DESC);


--
-- Name: materials_seed_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX materials_seed_key_idx ON public.materials USING btree (seed_key) WHERE (seed_key IS NOT NULL);


--
-- Name: motor_goals_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX motor_goals_student_idx ON public.motor_goals USING btree (student_id);


--
-- Name: motor_sessions_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX motor_sessions_student_idx ON public.motor_sessions USING btree (student_id, assessed_on);


--
-- Name: mtg_attendance_meeting_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mtg_attendance_meeting_idx ON public.mtg_attendance USING btree (meeting_id);


--
-- Name: mtg_decisions_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mtg_decisions_due_idx ON public.mtg_decisions USING btree (due_date);


--
-- Name: mtg_decisions_meeting_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mtg_decisions_meeting_idx ON public.mtg_decisions USING btree (meeting_id, sort);


--
-- Name: mtg_decisions_resp_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mtg_decisions_resp_idx ON public.mtg_decisions USING btree (responsible_id);


--
-- Name: mtg_items_meeting_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mtg_items_meeting_idx ON public.mtg_items USING btree (meeting_id, sort);


--
-- Name: mtg_meetings_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mtg_meetings_date_idx ON public.mtg_meetings USING btree (meeting_date);


--
-- Name: mtg_meetings_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mtg_meetings_year_idx ON public.mtg_meetings USING btree (academic_year_id, body);


--
-- Name: online_room_messages_ores_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX online_room_messages_ores_idx ON public.online_room_messages USING btree (ores_id, created_at);


--
-- Name: online_room_posts_ores_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX online_room_posts_ores_idx ON public.online_room_posts USING btree (ores_id, created_at DESC);


--
-- Name: online_room_visits_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX online_room_visits_idx ON public.online_room_visits USING btree (ores_id, visited_at);


--
-- Name: order_drafts_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_drafts_order_idx ON public.order_drafts USING btree (order_id);


--
-- Name: order_drafts_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_drafts_updated_idx ON public.order_drafts USING btree (updated_at DESC);


--
-- Name: parent_workshops_staff_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX parent_workshops_staff_date_idx ON public.parent_workshops USING btree (staff_id, date);


--
-- Name: pecs_items_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pecs_items_idx ON public.pecs_items USING btree (student_id);


--
-- Name: pecs_phase_log_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pecs_phase_log_idx ON public.pecs_phase_log USING btree (student_id, changed_on);


--
-- Name: pecs_sessions_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pecs_sessions_idx ON public.pecs_sessions USING btree (student_id, held_on);


--
-- Name: pecs_trials_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pecs_trials_idx ON public.pecs_trials USING btree (student_id, item_id);


--
-- Name: portfolio_dates_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX portfolio_dates_date_idx ON public.portfolio_dates USING btree (date) WHERE highlight;


--
-- Name: portfolio_dates_post_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX portfolio_dates_post_idx ON public.portfolio_dates USING btree (post_id, date);


--
-- Name: portfolio_media_post_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX portfolio_media_post_idx ON public.portfolio_media USING btree (post_id, sort);


--
-- Name: portfolio_posts_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX portfolio_posts_created_idx ON public.portfolio_posts USING btree (created_at DESC);


--
-- Name: portfolio_posts_site_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX portfolio_posts_site_idx ON public.portfolio_posts USING btree (site_status);


--
-- Name: pp_eval_links_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pp_eval_links_item_idx ON public.pp_eval_links USING btree (item_id);


--
-- Name: pp_files_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pp_files_item_idx ON public.pp_files USING btree (item_id);


--
-- Name: pp_goals_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pp_goals_staff_idx ON public.pp_goals USING btree (staff_id);


--
-- Name: pp_items_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pp_items_staff_idx ON public.pp_items USING btree (staff_id, section, date_from DESC);


--
-- Name: pp_items_training_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pp_items_training_idx ON public.pp_items USING btree (training_id) WHERE (training_id IS NOT NULL);


--
-- Name: pp_trainings_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pp_trainings_date_idx ON public.pp_trainings USING btree (date_from DESC);


--
-- Name: remelka_assessments_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX remelka_assessments_idx ON public.remelka_assessments USING btree (student_id, held_on);


--
-- Name: remelka_results_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX remelka_results_idx ON public.remelka_results USING btree (student_id, skill_id);


--
-- Name: remelka_session_items_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX remelka_session_items_idx ON public.remelka_session_items USING btree (student_id, skill_id);


--
-- Name: remelka_sessions_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX remelka_sessions_idx ON public.remelka_sessions USING btree (student_id, held_on);


--
-- Name: ruo_snapshots_year_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ruo_snapshots_year_idx ON public.ruo_snapshots USING btree (academic_year_id, created_at);


--
-- Name: schedule_slots_one_per_cell; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX schedule_slots_one_per_cell ON public.schedule_slots USING btree (schedule_id, day, period) WHERE (NOT is_group);


--
-- Name: school_files_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX school_files_status_idx ON public.school_files USING btree (status);


--
-- Name: site_audit_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX site_audit_at_idx ON public.site_audit USING btree (at DESC);


--
-- Name: site_jobs_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX site_jobs_status_idx ON public.site_jobs USING btree (status, sort_order);


--
-- Name: staff_files_shared_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX staff_files_shared_idx ON public.staff_files USING btree (is_shared) WHERE (is_shared = true);


--
-- Name: staff_files_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX staff_files_staff_idx ON public.staff_files USING btree (staff_id);


--
-- Name: staff_profiles_neispuo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX staff_profiles_neispuo_id_key ON public.staff_profiles USING btree (lower(neispuo_id)) WHERE (neispuo_id IS NOT NULL);


--
-- Name: student_absences_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_absences_idx ON public.student_absences USING btree (student_id, date_from, date_to);


--
-- Name: student_class_moves_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_class_moves_student_idx ON public.student_class_moves USING btree (student_id);


--
-- Name: student_ores_room_token_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX student_ores_room_token_idx ON public.student_ores USING btree (room_token);


--
-- Name: substitution_kt_parts_sub_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX substitution_kt_parts_sub_idx ON public.substitution_kt_parts USING btree (substitution_id);


--
-- Name: substitution_no_cover_sub_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX substitution_no_cover_sub_idx ON public.substitution_no_cover USING btree (substitution_id);


--
-- Name: substitutions_correspondence_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX substitutions_correspondence_idx ON public.substitutions USING btree (correspondence_id);


--
-- Name: substitutions_leave_group_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX substitutions_leave_group_idx ON public.substitutions USING btree (leave_group) WHERE (leave_group IS NOT NULL);


--
-- Name: teacher_ifo_slots_student_slot_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX teacher_ifo_slots_student_slot_uniq ON public.teacher_ifo_slots USING btree (student_id, academic_year_id, term, day, period);


--
-- Name: therapist_changes_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX therapist_changes_student_idx ON public.therapist_changes USING btree (student_id, changed_at DESC);


--
-- Name: visit_bookings_campaign_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visit_bookings_campaign_idx ON public.visit_bookings USING btree (campaign_id, date);


--
-- Name: visual_schedule_pictos_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visual_schedule_pictos_updated_idx ON public.visual_schedule_pictos USING btree (updated_at DESC);


--
-- Name: control_checks control_book_open_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER control_book_open_guard BEFORE UPDATE ON public.control_checks FOR EACH ROW EXECUTE FUNCTION public.control_book_open_guard();


--
-- Name: control_checks control_checks_lock; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER control_checks_lock BEFORE INSERT OR UPDATE ON public.control_checks FOR EACH ROW EXECUTE FUNCTION public.control_checks_lock();


--
-- Name: control_plans control_plans_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER control_plans_guard BEFORE UPDATE ON public.control_plans FOR EACH ROW EXECUTE FUNCTION public.control_plans_guard();


--
-- Name: eval_commission eval_commission_sync; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER eval_commission_sync AFTER INSERT ON public.eval_commission FOR EACH ROW EXECUTE FUNCTION public.eval_commission_sync();


--
-- Name: eval_participants eval_participants_evaluator; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER eval_participants_evaluator BEFORE INSERT OR UPDATE OF staff_id, evaluator ON public.eval_participants FOR EACH ROW EXECUTE FUNCTION public.eval_participants_evaluator();


--
-- Name: incident_cases incident_cases_number; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER incident_cases_number BEFORE INSERT ON public.incident_cases FOR EACH ROW EXECUTE FUNCTION public.incident_set_number();


--
-- Name: incident_events incident_events_after; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER incident_events_after AFTER INSERT ON public.incident_events FOR EACH ROW EXECUTE FUNCTION public.incident_event_after();


--
-- Name: mtg_meetings mtg_meetings_defaults; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mtg_meetings_defaults BEFORE INSERT ON public.mtg_meetings FOR EACH ROW EXECUTE FUNCTION public.mtg_meetings_defaults();


--
-- Name: mtg_meetings mtg_meetings_lock; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mtg_meetings_lock BEFORE INSERT OR UPDATE ON public.mtg_meetings FOR EACH ROW EXECUTE FUNCTION public.mtg_meetings_lock();


--
-- Name: gallery_albums site_audit_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER site_audit_trg AFTER INSERT OR DELETE OR UPDATE ON public.gallery_albums FOR EACH ROW EXECUTE FUNCTION public.site_audit_log();


--
-- Name: gallery_photos site_audit_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER site_audit_trg AFTER INSERT OR DELETE OR UPDATE ON public.gallery_photos FOR EACH ROW EXECUTE FUNCTION public.site_audit_log();


--
-- Name: site_documents site_audit_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER site_audit_trg AFTER INSERT OR DELETE OR UPDATE ON public.site_documents FOR EACH ROW EXECUTE FUNCTION public.site_audit_log();


--
-- Name: site_events site_audit_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER site_audit_trg AFTER INSERT OR DELETE OR UPDATE ON public.site_events FOR EACH ROW EXECUTE FUNCTION public.site_audit_log();


--
-- Name: site_jobs site_audit_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER site_audit_trg AFTER INSERT OR DELETE OR UPDATE ON public.site_jobs FOR EACH ROW EXECUTE FUNCTION public.site_audit_log();


--
-- Name: site_news site_audit_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER site_audit_trg AFTER INSERT OR DELETE OR UPDATE ON public.site_news FOR EACH ROW EXECUTE FUNCTION public.site_audit_log();


--
-- Name: site_settings site_audit_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER site_audit_trg AFTER INSERT OR DELETE OR UPDATE ON public.site_settings FOR EACH ROW EXECUTE FUNCTION public.site_audit_log();


--
-- Name: site_team site_audit_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER site_audit_trg AFTER INSERT OR DELETE OR UPDATE ON public.site_team FOR EACH ROW EXECUTE FUNCTION public.site_audit_log();


--
-- Name: monthly_absences trg_absences_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_absences_updated_at BEFORE UPDATE ON public.monthly_absences FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: documents trg_documents_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_documents_updated_at BEFORE UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: eplr_teams trg_eplr_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_eplr_updated_at BEFORE UPDATE ON public.eplr_teams FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: students trg_log_therapist_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_log_therapist_change AFTER UPDATE OF therapist_psychologist_id, therapist_speech_id, therapist_rehab_id, therapist_rehab2_id ON public.students FOR EACH ROW EXECUTE FUNCTION public.log_therapist_change();


--
-- Name: recurring_tasks trg_recurring_tasks_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_recurring_tasks_updated BEFORE UPDATE ON public.recurring_tasks FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: staff_profiles trg_staff_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_staff_updated_at BEFORE UPDATE ON public.staff_profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: students trg_students_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_students_updated_at BEFORE UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: visit_bookings visit_booking_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER visit_booking_check BEFORE INSERT OR UPDATE ON public.visit_bookings FOR EACH ROW EXECUTE FUNCTION public.visit_booking_check();


--
-- Name: abc_records abc_records_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abc_records
    ADD CONSTRAINT abc_records_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: abc_records abc_records_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abc_records
    ADD CONSTRAINT abc_records_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: absence_entries absence_entries_monthly_absence_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absence_entries
    ADD CONSTRAINT absence_entries_monthly_absence_id_fkey FOREIGN KEY (monthly_absence_id) REFERENCES public.monthly_absences(id) ON DELETE CASCADE;


--
-- Name: absence_entries absence_entries_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absence_entries
    ADD CONSTRAINT absence_entries_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: academic_calendar_days academic_calendar_days_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_calendar_days
    ADD CONSTRAINT academic_calendar_days_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id);


--
-- Name: announcement_reads announcement_reads_announcement_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcement_reads
    ADD CONSTRAINT announcement_reads_announcement_id_fkey FOREIGN KEY (announcement_id) REFERENCES public.announcements(id) ON DELETE CASCADE;


--
-- Name: announcement_reads announcement_reads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcement_reads
    ADD CONSTRAINT announcement_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: announcements announcements_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: bullying_council_members bullying_council_members_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_council_members
    ADD CONSTRAINT bullying_council_members_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id);


--
-- Name: bullying_council_members bullying_council_members_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_council_members
    ADD CONSTRAINT bullying_council_members_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id);


--
-- Name: bullying_documents bullying_documents_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_documents
    ADD CONSTRAINT bullying_documents_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id);


--
-- Name: bullying_documents bullying_documents_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_documents
    ADD CONSTRAINT bullying_documents_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id);


--
-- Name: bullying_protocols bullying_protocols_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_protocols
    ADD CONSTRAINT bullying_protocols_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id);


--
-- Name: bullying_protocols bullying_protocols_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bullying_protocols
    ADD CONSTRAINT bullying_protocols_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: cal_event_attendees cal_event_attendees_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cal_event_attendees
    ADD CONSTRAINT cal_event_attendees_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.cal_events(id) ON DELETE CASCADE;


--
-- Name: cal_event_attendees cal_event_attendees_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cal_event_attendees
    ADD CONSTRAINT cal_event_attendees_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: cal_events cal_events_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cal_events
    ADD CONSTRAINT cal_events_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: calendar_deadlines calendar_deadlines_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_deadlines
    ADD CONSTRAINT calendar_deadlines_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: calendar_deadlines calendar_deadlines_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_deadlines
    ADD CONSTRAINT calendar_deadlines_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: class_project_classes class_project_classes_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_project_classes
    ADD CONSTRAINT class_project_classes_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: class_project_classes class_project_classes_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_project_classes
    ADD CONSTRAINT class_project_classes_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.class_projects(id) ON DELETE CASCADE;


--
-- Name: class_projects class_projects_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_projects
    ADD CONSTRAINT class_projects_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id);


--
-- Name: class_projects class_projects_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_projects
    ADD CONSTRAINT class_projects_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: class_room_members class_room_members_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_members
    ADD CONSTRAINT class_room_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.class_rooms(id) ON DELETE CASCADE;


--
-- Name: class_room_members class_room_members_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_members
    ADD CONSTRAINT class_room_members_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: class_room_messages class_room_messages_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_messages
    ADD CONSTRAINT class_room_messages_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: class_room_messages class_room_messages_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_messages
    ADD CONSTRAINT class_room_messages_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.class_room_members(id) ON DELETE CASCADE;


--
-- Name: class_room_messages class_room_messages_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_messages
    ADD CONSTRAINT class_room_messages_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.class_room_posts(id) ON DELETE CASCADE;


--
-- Name: class_room_messages class_room_messages_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_messages
    ADD CONSTRAINT class_room_messages_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.class_rooms(id) ON DELETE CASCADE;


--
-- Name: class_room_posts class_room_posts_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_posts
    ADD CONSTRAINT class_room_posts_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: class_room_posts class_room_posts_hidden_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_posts
    ADD CONSTRAINT class_room_posts_hidden_by_fkey FOREIGN KEY (hidden_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: class_room_posts class_room_posts_material_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_posts
    ADD CONSTRAINT class_room_posts_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.materials(id) ON DELETE SET NULL;


--
-- Name: class_room_posts class_room_posts_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_posts
    ADD CONSTRAINT class_room_posts_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.class_rooms(id) ON DELETE RESTRICT;


--
-- Name: class_room_posts class_room_posts_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_posts
    ADD CONSTRAINT class_room_posts_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE SET NULL;


--
-- Name: class_room_visits class_room_visits_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_visits
    ADD CONSTRAINT class_room_visits_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.class_room_members(id) ON DELETE CASCADE;


--
-- Name: class_room_visits class_room_visits_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_room_visits
    ADD CONSTRAINT class_room_visits_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.class_rooms(id) ON DELETE CASCADE;


--
-- Name: class_rooms class_rooms_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_rooms
    ADD CONSTRAINT class_rooms_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: class_rooms class_rooms_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_rooms
    ADD CONSTRAINT class_rooms_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: class_rooms class_rooms_closed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_rooms
    ADD CONSTRAINT class_rooms_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: class_rooms class_rooms_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_rooms
    ADD CONSTRAINT class_rooms_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: class_schedules class_schedules_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_schedules
    ADD CONSTRAINT class_schedules_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: class_schedules class_schedules_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_schedules
    ADD CONSTRAINT class_schedules_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: class_schedules class_schedules_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_schedules
    ADD CONSTRAINT class_schedules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: class_schedules class_schedules_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_schedules
    ADD CONSTRAINT class_schedules_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: class_teacher_assignments class_teacher_assignments_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_teacher_assignments
    ADD CONSTRAINT class_teacher_assignments_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: class_teacher_assignments class_teacher_assignments_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_teacher_assignments
    ADD CONSTRAINT class_teacher_assignments_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: class_teacher_assignments class_teacher_assignments_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_teacher_assignments
    ADD CONSTRAINT class_teacher_assignments_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: classes classes_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.classes
    ADD CONSTRAINT classes_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: committee_members committee_members_committee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_members
    ADD CONSTRAINT committee_members_committee_id_fkey FOREIGN KEY (committee_id) REFERENCES public.committees(id) ON DELETE CASCADE;


--
-- Name: committee_members committee_members_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_members
    ADD CONSTRAINT committee_members_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: committee_sessions committee_sessions_committee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_sessions
    ADD CONSTRAINT committee_sessions_committee_id_fkey FOREIGN KEY (committee_id) REFERENCES public.committees(id) ON DELETE CASCADE;


--
-- Name: committee_sessions committee_sessions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committee_sessions
    ADD CONSTRAINT committee_sessions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: committees committees_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.committees
    ADD CONSTRAINT committees_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: contracts contracts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT contracts_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: contracts contracts_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT contracts_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE SET NULL;


--
-- Name: control_book_closures control_book_closures_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_book_closures
    ADD CONSTRAINT control_book_closures_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: control_book_closures control_book_closures_closed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_book_closures
    ADD CONSTRAINT control_book_closures_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: control_check_staff control_check_staff_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_check_staff
    ADD CONSTRAINT control_check_staff_check_id_fkey FOREIGN KEY (check_id) REFERENCES public.control_checks(id) ON DELETE CASCADE;


--
-- Name: control_check_staff control_check_staff_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_check_staff
    ADD CONSTRAINT control_check_staff_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: control_checks control_checks_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_checks
    ADD CONSTRAINT control_checks_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: control_checks control_checks_follow_up_of_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_checks
    ADD CONSTRAINT control_checks_follow_up_of_fkey FOREIGN KEY (follow_up_of) REFERENCES public.control_checks(id) ON DELETE SET NULL;


--
-- Name: control_checks control_checks_inspector_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_checks
    ADD CONSTRAINT control_checks_inspector_id_fkey FOREIGN KEY (inspector_id) REFERENCES public.staff_profiles(id) ON DELETE RESTRICT;


--
-- Name: control_checks control_checks_plan_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_checks
    ADD CONSTRAINT control_checks_plan_item_id_fkey FOREIGN KEY (plan_item_id) REFERENCES public.control_plan_items(id) ON DELETE SET NULL;


--
-- Name: control_checks control_checks_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_checks
    ADD CONSTRAINT control_checks_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.control_templates(id) ON DELETE SET NULL;


--
-- Name: control_checks control_checks_visit_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_checks
    ADD CONSTRAINT control_checks_visit_booking_id_fkey FOREIGN KEY (visit_booking_id) REFERENCES public.visit_bookings(id) ON DELETE SET NULL;


--
-- Name: control_inspectors control_inspectors_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_inspectors
    ADD CONSTRAINT control_inspectors_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: control_inspectors control_inspectors_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_inspectors
    ADD CONSTRAINT control_inspectors_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: control_plan_items control_plan_items_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_plan_items
    ADD CONSTRAINT control_plan_items_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.control_plans(id) ON DELETE CASCADE;


--
-- Name: control_plan_items control_plan_items_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_plan_items
    ADD CONSTRAINT control_plan_items_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.control_templates(id) ON DELETE SET NULL;


--
-- Name: control_plans control_plans_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_plans
    ADD CONSTRAINT control_plans_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: control_plans control_plans_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_plans
    ADD CONSTRAINT control_plans_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: control_recommendations control_recommendations_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_recommendations
    ADD CONSTRAINT control_recommendations_check_id_fkey FOREIGN KEY (check_id) REFERENCES public.control_checks(id) ON DELETE CASCADE;


--
-- Name: control_recommendations control_recommendations_responsible_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_recommendations
    ADD CONSTRAINT control_recommendations_responsible_id_fkey FOREIGN KEY (responsible_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: control_recommendations control_recommendations_verified_in_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.control_recommendations
    ADD CONSTRAINT control_recommendations_verified_in_fkey FOREIGN KEY (verified_in) REFERENCES public.control_checks(id) ON DELETE SET NULL;


--
-- Name: coordinating_team coordinating_team_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team
    ADD CONSTRAINT coordinating_team_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: coordinating_team_documents coordinating_team_documents_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team_documents
    ADD CONSTRAINT coordinating_team_documents_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: coordinating_team_documents coordinating_team_documents_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team_documents
    ADD CONSTRAINT coordinating_team_documents_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id);


--
-- Name: coordinating_team_sessions coordinating_team_sessions_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team_sessions
    ADD CONSTRAINT coordinating_team_sessions_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: coordinating_team_sessions coordinating_team_sessions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team_sessions
    ADD CONSTRAINT coordinating_team_sessions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: coordinating_team coordinating_team_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coordinating_team
    ADD CONSTRAINT coordinating_team_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: correspondence correspondence_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.correspondence
    ADD CONSTRAINT correspondence_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: correspondence correspondence_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.correspondence
    ADD CONSTRAINT correspondence_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: correspondence correspondence_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.correspondence
    ADD CONSTRAINT correspondence_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE SET NULL;


--
-- Name: coud_enrollments coud_enrollments_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coud_enrollments
    ADD CONSTRAINT coud_enrollments_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: coud_enrollments coud_enrollments_coud_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coud_enrollments
    ADD CONSTRAINT coud_enrollments_coud_group_id_fkey FOREIGN KEY (coud_group_id) REFERENCES public.coud_groups(id) ON DELETE CASCADE;


--
-- Name: coud_enrollments coud_enrollments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coud_enrollments
    ADD CONSTRAINT coud_enrollments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: coud_groups coud_groups_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coud_groups
    ADD CONSTRAINT coud_groups_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: coud_groups coud_groups_teacher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coud_groups
    ADD CONSTRAINT coud_groups_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES public.staff_profiles(id);


--
-- Name: council_acks council_acks_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.council_acks
    ADD CONSTRAINT council_acks_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.council_sets(id) ON DELETE CASCADE;


--
-- Name: council_acks council_acks_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.council_acks
    ADD CONSTRAINT council_acks_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: council_files council_files_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.council_files
    ADD CONSTRAINT council_files_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.council_sets(id) ON DELETE CASCADE;


--
-- Name: council_files council_files_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.council_files
    ADD CONSTRAINT council_files_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: council_sets council_sets_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.council_sets
    ADD CONSTRAINT council_sets_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: curriculum_lines curriculum_lines_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_lines
    ADD CONSTRAINT curriculum_lines_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: curriculum_lines curriculum_lines_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_lines
    ADD CONSTRAINT curriculum_lines_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE SET NULL;


--
-- Name: curriculum_lines curriculum_lines_coud_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_lines
    ADD CONSTRAINT curriculum_lines_coud_group_id_fkey FOREIGN KEY (coud_group_id) REFERENCES public.coud_groups(id) ON DELETE SET NULL;


--
-- Name: curriculum_lines curriculum_lines_imported_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_lines
    ADD CONSTRAINT curriculum_lines_imported_by_fkey FOREIGN KEY (imported_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: curriculum_lines curriculum_lines_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curriculum_lines
    ADD CONSTRAINT curriculum_lines_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: declaration_edits declaration_edits_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.declaration_edits
    ADD CONSTRAINT declaration_edits_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: dev_assessments dev_assessments_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_assessments
    ADD CONSTRAINT dev_assessments_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: dev_assessments dev_assessments_assessor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_assessments
    ADD CONSTRAINT dev_assessments_assessor_id_fkey FOREIGN KEY (assessor_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: dev_assessments dev_assessments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_assessments
    ADD CONSTRAINT dev_assessments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: dev_gas dev_gas_assessment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_gas
    ADD CONSTRAINT dev_gas_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES public.dev_assessments(id) ON DELETE CASCADE;


--
-- Name: dev_gas dev_gas_rated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_gas
    ADD CONSTRAINT dev_gas_rated_by_fkey FOREIGN KEY (rated_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: dev_gas dev_gas_target_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_gas
    ADD CONSTRAINT dev_gas_target_id_fkey FOREIGN KEY (target_id) REFERENCES public.dev_targets(id) ON DELETE CASCADE;


--
-- Name: dev_profiles dev_profiles_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_profiles
    ADD CONSTRAINT dev_profiles_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: dev_profiles dev_profiles_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_profiles
    ADD CONSTRAINT dev_profiles_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: dev_scores dev_scores_assessment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_scores
    ADD CONSTRAINT dev_scores_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES public.dev_assessments(id) ON DELETE CASCADE;


--
-- Name: dev_scores dev_scores_skill_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_scores
    ADD CONSTRAINT dev_scores_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES public.dev_skills(id) ON DELETE CASCADE;


--
-- Name: dev_skills dev_skills_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_skills
    ADD CONSTRAINT dev_skills_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: dev_targets dev_targets_set_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_targets
    ADD CONSTRAINT dev_targets_set_by_fkey FOREIGN KEY (set_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: dev_targets dev_targets_skill_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_targets
    ADD CONSTRAINT dev_targets_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES public.dev_skills(id) ON DELETE CASCADE;


--
-- Name: dev_targets dev_targets_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dev_targets
    ADD CONSTRAINT dev_targets_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: document_edits document_edits_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_edits
    ADD CONSTRAINT document_edits_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;


--
-- Name: document_edits document_edits_editor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_edits
    ADD CONSTRAINT document_edits_editor_id_fkey FOREIGN KEY (editor_id) REFERENCES public.staff_profiles(id);


--
-- Name: document_templates document_templates_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_templates
    ADD CONSTRAINT document_templates_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: documents documents_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: documents documents_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: documents documents_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: documents documents_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.staff_profiles(id);


--
-- Name: dtt_sessions dtt_sessions_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtt_sessions
    ADD CONSTRAINT dtt_sessions_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: dtt_sessions dtt_sessions_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtt_sessions
    ADD CONSTRAINT dtt_sessions_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: dtt_sessions dtt_sessions_target_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtt_sessions
    ADD CONSTRAINT dtt_sessions_target_id_fkey FOREIGN KEY (target_id) REFERENCES public.dtt_targets(id) ON DELETE CASCADE;


--
-- Name: dtt_targets dtt_targets_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtt_targets
    ADD CONSTRAINT dtt_targets_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: dtt_targets dtt_targets_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dtt_targets
    ADD CONSTRAINT dtt_targets_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: duty_pool duty_pool_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duty_pool
    ADD CONSTRAINT duty_pool_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: duty_pool duty_pool_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duty_pool
    ADD CONSTRAINT duty_pool_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: duty_slots duty_slots_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duty_slots
    ADD CONSTRAINT duty_slots_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: duty_slots duty_slots_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duty_slots
    ADD CONSTRAINT duty_slots_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: educator_slots educator_slots_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.educator_slots
    ADD CONSTRAINT educator_slots_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: educator_slots educator_slots_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.educator_slots
    ADD CONSTRAINT educator_slots_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: educator_slots educator_slots_educator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.educator_slots
    ADD CONSTRAINT educator_slots_educator_id_fkey FOREIGN KEY (educator_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: eplr_attachments eplr_attachments_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_attachments
    ADD CONSTRAINT eplr_attachments_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: eplr_attachments eplr_attachments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_attachments
    ADD CONSTRAINT eplr_attachments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: eplr_attachments eplr_attachments_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_attachments
    ADD CONSTRAINT eplr_attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: eplr_external_members eplr_external_members_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_external_members
    ADD CONSTRAINT eplr_external_members_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: eplr_external_members eplr_external_members_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_external_members
    ADD CONSTRAINT eplr_external_members_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: eplr_schedule_slots eplr_schedule_slots_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedule_slots
    ADD CONSTRAINT eplr_schedule_slots_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: eplr_schedule_slots eplr_schedule_slots_schedule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedule_slots
    ADD CONSTRAINT eplr_schedule_slots_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES public.eplr_schedules(id) ON DELETE CASCADE;


--
-- Name: eplr_schedule_slots eplr_schedule_slots_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedule_slots
    ADD CONSTRAINT eplr_schedule_slots_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: eplr_schedules eplr_schedules_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedules
    ADD CONSTRAINT eplr_schedules_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: eplr_schedules eplr_schedules_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_schedules
    ADD CONSTRAINT eplr_schedules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: eplr_teams eplr_teams_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_teams
    ADD CONSTRAINT eplr_teams_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: eplr_teams eplr_teams_class_teacher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_teams
    ADD CONSTRAINT eplr_teams_class_teacher_id_fkey FOREIGN KEY (class_teacher_id) REFERENCES public.staff_profiles(id);


--
-- Name: eplr_teams eplr_teams_psychologist_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_teams
    ADD CONSTRAINT eplr_teams_psychologist_id_fkey FOREIGN KEY (psychologist_id) REFERENCES public.staff_profiles(id);


--
-- Name: eplr_teams eplr_teams_rehabilitator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_teams
    ADD CONSTRAINT eplr_teams_rehabilitator_id_fkey FOREIGN KEY (rehabilitator_id) REFERENCES public.staff_profiles(id);


--
-- Name: eplr_teams eplr_teams_speech_therapist_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_teams
    ADD CONSTRAINT eplr_teams_speech_therapist_id_fkey FOREIGN KEY (speech_therapist_id) REFERENCES public.staff_profiles(id);


--
-- Name: eplr_teams eplr_teams_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eplr_teams
    ADD CONSTRAINT eplr_teams_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: eval_access eval_access_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_access
    ADD CONSTRAINT eval_access_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: eval_access eval_access_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_access
    ADD CONSTRAINT eval_access_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: eval_attest_defer eval_attest_defer_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_attest_defer
    ADD CONSTRAINT eval_attest_defer_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: eval_attest_defer eval_attest_defer_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_attest_defer
    ADD CONSTRAINT eval_attest_defer_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: eval_attest_history eval_attest_history_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_attest_history
    ADD CONSTRAINT eval_attest_history_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: eval_attest_history eval_attest_history_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_attest_history
    ADD CONSTRAINT eval_attest_history_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: eval_campaigns eval_campaigns_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_campaigns
    ADD CONSTRAINT eval_campaigns_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: eval_campaigns eval_campaigns_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_campaigns
    ADD CONSTRAINT eval_campaigns_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: eval_campaigns eval_campaigns_secretary_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_campaigns
    ADD CONSTRAINT eval_campaigns_secretary_id_fkey FOREIGN KEY (secretary_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: eval_campaigns eval_campaigns_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_campaigns
    ADD CONSTRAINT eval_campaigns_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.eval_campaigns(id) ON DELETE SET NULL;


--
-- Name: eval_commission eval_commission_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_commission
    ADD CONSTRAINT eval_commission_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.eval_campaigns(id) ON DELETE CASCADE;


--
-- Name: eval_commission eval_commission_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_commission
    ADD CONSTRAINT eval_commission_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: eval_external eval_external_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_external
    ADD CONSTRAINT eval_external_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.eval_campaigns(id) ON DELETE CASCADE;


--
-- Name: eval_files eval_files_participant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_files
    ADD CONSTRAINT eval_files_participant_id_fkey FOREIGN KEY (participant_id) REFERENCES public.eval_participants(id) ON DELETE CASCADE;


--
-- Name: eval_files eval_files_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_files
    ADD CONSTRAINT eval_files_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: eval_funds eval_funds_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_funds
    ADD CONSTRAINT eval_funds_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.eval_campaigns(id) ON DELETE CASCADE;


--
-- Name: eval_participants eval_participants_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_participants
    ADD CONSTRAINT eval_participants_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.eval_campaigns(id) ON DELETE CASCADE;


--
-- Name: eval_participants eval_participants_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_participants
    ADD CONSTRAINT eval_participants_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: eval_participants eval_participants_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_participants
    ADD CONSTRAINT eval_participants_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.eval_templates(id) ON DELETE SET NULL;


--
-- Name: eval_pay eval_pay_participant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_pay
    ADD CONSTRAINT eval_pay_participant_id_fkey FOREIGN KEY (participant_id) REFERENCES public.eval_participants(id) ON DELETE CASCADE;


--
-- Name: eval_scores eval_scores_ext_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_scores
    ADD CONSTRAINT eval_scores_ext_id_fkey FOREIGN KEY (ext_id) REFERENCES public.eval_external(id) ON DELETE CASCADE;


--
-- Name: eval_scores eval_scores_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_scores
    ADD CONSTRAINT eval_scores_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: eval_scores eval_scores_participant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_scores
    ADD CONSTRAINT eval_scores_participant_id_fkey FOREIGN KEY (participant_id) REFERENCES public.eval_participants(id) ON DELETE CASCADE;


--
-- Name: eval_support eval_support_mentor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_support
    ADD CONSTRAINT eval_support_mentor_id_fkey FOREIGN KEY (mentor_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: eval_support eval_support_participant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eval_support
    ADD CONSTRAINT eval_support_participant_id_fkey FOREIGN KEY (participant_id) REFERENCES public.eval_participants(id) ON DELETE CASCADE;


--
-- Name: facility_issue_events facility_issue_events_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.facility_issue_events
    ADD CONSTRAINT facility_issue_events_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: facility_issue_events facility_issue_events_issue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.facility_issue_events
    ADD CONSTRAINT facility_issue_events_issue_id_fkey FOREIGN KEY (issue_id) REFERENCES public.facility_issues(id) ON DELETE CASCADE;


--
-- Name: facility_issues facility_issues_handled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.facility_issues
    ADD CONSTRAINT facility_issues_handled_by_fkey FOREIGN KEY (handled_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: facility_issues facility_issues_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.facility_issues
    ADD CONSTRAINT facility_issues_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: gallery_photos gallery_photos_album_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gallery_photos
    ADD CONSTRAINT gallery_photos_album_id_fkey FOREIGN KEY (album_id) REFERENCES public.gallery_albums(id) ON DELETE CASCADE;


--
-- Name: impersonation_log impersonation_log_admin_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.impersonation_log
    ADD CONSTRAINT impersonation_log_admin_staff_id_fkey FOREIGN KEY (admin_staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: impersonation_log impersonation_log_target_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.impersonation_log
    ADD CONSTRAINT impersonation_log_target_staff_id_fkey FOREIGN KEY (target_staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: incident_cases incident_cases_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_cases
    ADD CONSTRAINT incident_cases_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: incident_cases incident_cases_protocol_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_cases
    ADD CONSTRAINT incident_cases_protocol_id_fkey FOREIGN KEY (protocol_id) REFERENCES public.bullying_protocols(id) ON DELETE SET NULL;


--
-- Name: incident_cases incident_cases_reported_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_cases
    ADD CONSTRAINT incident_cases_reported_by_fkey FOREIGN KEY (reported_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: incident_events incident_events_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_events
    ADD CONSTRAINT incident_events_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.incident_cases(id) ON DELETE CASCADE;


--
-- Name: incident_events incident_events_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_events
    ADD CONSTRAINT incident_events_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: incident_participants incident_participants_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_participants
    ADD CONSTRAINT incident_participants_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.incident_cases(id) ON DELETE CASCADE;


--
-- Name: incident_participants incident_participants_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incident_participants
    ADD CONSTRAINT incident_participants_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE SET NULL;


--
-- Name: lecturer_checks lecturer_checks_checked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_checks
    ADD CONSTRAINT lecturer_checks_checked_by_fkey FOREIGN KEY (checked_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: lecturer_checks lecturer_checks_paid_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_checks
    ADD CONSTRAINT lecturer_checks_paid_by_fkey FOREIGN KEY (paid_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: lecturer_checks lecturer_checks_received_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_checks
    ADD CONSTRAINT lecturer_checks_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: lecturer_checks lecturer_checks_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_checks
    ADD CONSTRAINT lecturer_checks_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: lecturer_declarations lecturer_declarations_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_declarations
    ADD CONSTRAINT lecturer_declarations_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: lecturer_declarations lecturer_declarations_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_declarations
    ADD CONSTRAINT lecturer_declarations_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: lecturer_declarations lecturer_declarations_verified_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_declarations
    ADD CONSTRAINT lecturer_declarations_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: lecturer_orders lecturer_orders_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_orders
    ADD CONSTRAINT lecturer_orders_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: lecturer_orders lecturer_orders_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_orders
    ADD CONSTRAINT lecturer_orders_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: lecturer_orders lecturer_orders_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_orders
    ADD CONSTRAINT lecturer_orders_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: lecturer_plans lecturer_plans_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_plans
    ADD CONSTRAINT lecturer_plans_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: lecturer_plans lecturer_plans_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_plans
    ADD CONSTRAINT lecturer_plans_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: lecturer_plans lecturer_plans_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_plans
    ADD CONSTRAINT lecturer_plans_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: lecturer_rates lecturer_rates_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_rates
    ADD CONSTRAINT lecturer_rates_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: lecturer_slots lecturer_slots_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_slots
    ADD CONSTRAINT lecturer_slots_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: lecturer_slots lecturer_slots_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_slots
    ADD CONSTRAINT lecturer_slots_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: lecturer_slots lecturer_slots_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_slots
    ADD CONSTRAINT lecturer_slots_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: lecturer_slots lecturer_slots_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturer_slots
    ADD CONSTRAINT lecturer_slots_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE SET NULL;


--
-- Name: lesson_bank_owners lesson_bank_owners_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lesson_bank_owners
    ADD CONSTRAINT lesson_bank_owners_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.lesson_bank_items(id) ON DELETE CASCADE;


--
-- Name: lesson_bank_owners lesson_bank_owners_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lesson_bank_owners
    ADD CONSTRAINT lesson_bank_owners_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: lesson_bank_uses lesson_bank_uses_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lesson_bank_uses
    ADD CONSTRAINT lesson_bank_uses_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.lesson_bank_items(id) ON DELETE CASCADE;


--
-- Name: lesson_bank_uses lesson_bank_uses_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lesson_bank_uses
    ADD CONSTRAINT lesson_bank_uses_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: login_email_log login_email_log_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_email_log
    ADD CONSTRAINT login_email_log_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: login_email_log login_email_log_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_email_log
    ADD CONSTRAINT login_email_log_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: materials materials_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.material_sources(id) ON DELETE SET NULL;


--
-- Name: materials materials_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: monthly_absences monthly_absences_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_absences
    ADD CONSTRAINT monthly_absences_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: monthly_absences monthly_absences_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_absences
    ADD CONSTRAINT monthly_absences_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: monthly_absences monthly_absences_submitted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.monthly_absences
    ADD CONSTRAINT monthly_absences_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES public.staff_profiles(id);


--
-- Name: motor_goals motor_goals_set_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_goals
    ADD CONSTRAINT motor_goals_set_by_fkey FOREIGN KEY (set_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: motor_goals motor_goals_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_goals
    ADD CONSTRAINT motor_goals_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: motor_results motor_results_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_results
    ADD CONSTRAINT motor_results_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.motor_sessions(id) ON DELETE CASCADE;


--
-- Name: motor_sessions motor_sessions_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_sessions
    ADD CONSTRAINT motor_sessions_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: motor_sessions motor_sessions_assessor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_sessions
    ADD CONSTRAINT motor_sessions_assessor_id_fkey FOREIGN KEY (assessor_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: motor_sessions motor_sessions_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motor_sessions
    ADD CONSTRAINT motor_sessions_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: mtg_attendance mtg_attendance_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_attendance
    ADD CONSTRAINT mtg_attendance_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.mtg_meetings(id) ON DELETE CASCADE;


--
-- Name: mtg_attendance mtg_attendance_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_attendance
    ADD CONSTRAINT mtg_attendance_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: mtg_decisions mtg_decisions_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_decisions
    ADD CONSTRAINT mtg_decisions_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.mtg_items(id) ON DELETE SET NULL;


--
-- Name: mtg_decisions mtg_decisions_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_decisions
    ADD CONSTRAINT mtg_decisions_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.mtg_meetings(id) ON DELETE CASCADE;


--
-- Name: mtg_decisions mtg_decisions_responsible_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_decisions
    ADD CONSTRAINT mtg_decisions_responsible_id_fkey FOREIGN KEY (responsible_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: mtg_items mtg_items_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_items
    ADD CONSTRAINT mtg_items_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.mtg_meetings(id) ON DELETE CASCADE;


--
-- Name: mtg_items mtg_items_rapporteur_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_items
    ADD CONSTRAINT mtg_items_rapporteur_id_fkey FOREIGN KEY (rapporteur_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: mtg_meetings mtg_meetings_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_meetings
    ADD CONSTRAINT mtg_meetings_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: mtg_meetings mtg_meetings_chair_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_meetings
    ADD CONSTRAINT mtg_meetings_chair_id_fkey FOREIGN KEY (chair_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: mtg_meetings mtg_meetings_council_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_meetings
    ADD CONSTRAINT mtg_meetings_council_set_id_fkey FOREIGN KEY (council_set_id) REFERENCES public.council_sets(id) ON DELETE SET NULL;


--
-- Name: mtg_meetings mtg_meetings_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_meetings
    ADD CONSTRAINT mtg_meetings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: mtg_meetings mtg_meetings_finalized_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_meetings
    ADD CONSTRAINT mtg_meetings_finalized_by_fkey FOREIGN KEY (finalized_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: mtg_meetings mtg_meetings_secretary_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mtg_meetings
    ADD CONSTRAINT mtg_meetings_secretary_id_fkey FOREIGN KEY (secretary_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: online_room_messages online_room_messages_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_messages
    ADD CONSTRAINT online_room_messages_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: online_room_messages online_room_messages_ores_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_messages
    ADD CONSTRAINT online_room_messages_ores_id_fkey FOREIGN KEY (ores_id) REFERENCES public.student_ores(id) ON DELETE CASCADE;


--
-- Name: online_room_messages online_room_messages_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_messages
    ADD CONSTRAINT online_room_messages_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.online_room_posts(id) ON DELETE CASCADE;


--
-- Name: online_room_posts online_room_posts_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_posts
    ADD CONSTRAINT online_room_posts_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: online_room_posts online_room_posts_hidden_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_posts
    ADD CONSTRAINT online_room_posts_hidden_by_fkey FOREIGN KEY (hidden_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: online_room_posts online_room_posts_material_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_posts
    ADD CONSTRAINT online_room_posts_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.materials(id) ON DELETE SET NULL;


--
-- Name: online_room_posts online_room_posts_ores_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_posts
    ADD CONSTRAINT online_room_posts_ores_id_fkey FOREIGN KEY (ores_id) REFERENCES public.student_ores(id) ON DELETE RESTRICT;


--
-- Name: online_room_posts online_room_posts_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_posts
    ADD CONSTRAINT online_room_posts_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: online_room_visits online_room_visits_ores_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_room_visits
    ADD CONSTRAINT online_room_visits_ores_id_fkey FOREIGN KEY (ores_id) REFERENCES public.student_ores(id) ON DELETE CASCADE;


--
-- Name: order_drafts order_drafts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_drafts
    ADD CONSTRAINT order_drafts_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: order_drafts order_drafts_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_drafts
    ADD CONSTRAINT order_drafts_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;


--
-- Name: orders orders_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: orders orders_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE SET NULL;


--
-- Name: parent_workshop_leaders parent_workshop_leaders_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshop_leaders
    ADD CONSTRAINT parent_workshop_leaders_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: parent_workshop_leaders parent_workshop_leaders_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshop_leaders
    ADD CONSTRAINT parent_workshop_leaders_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: parent_workshop_setup parent_workshop_setup_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshop_setup
    ADD CONSTRAINT parent_workshop_setup_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: parent_workshop_setup parent_workshop_setup_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshop_setup
    ADD CONSTRAINT parent_workshop_setup_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;


--
-- Name: parent_workshop_setup parent_workshop_setup_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshop_setup
    ADD CONSTRAINT parent_workshop_setup_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: parent_workshops parent_workshops_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshops
    ADD CONSTRAINT parent_workshops_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: parent_workshops parent_workshops_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_workshops
    ADD CONSTRAINT parent_workshops_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: pecs_items pecs_items_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_items
    ADD CONSTRAINT pecs_items_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: pecs_items pecs_items_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_items
    ADD CONSTRAINT pecs_items_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: pecs_phase_log pecs_phase_log_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_phase_log
    ADD CONSTRAINT pecs_phase_log_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: pecs_phase_log pecs_phase_log_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_phase_log
    ADD CONSTRAINT pecs_phase_log_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: pecs_preferences pecs_preferences_chosen_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_preferences
    ADD CONSTRAINT pecs_preferences_chosen_by_fkey FOREIGN KEY (chosen_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: pecs_preferences pecs_preferences_chosen_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_preferences
    ADD CONSTRAINT pecs_preferences_chosen_fkey FOREIGN KEY (chosen) REFERENCES public.pecs_items(id) ON DELETE CASCADE;


--
-- Name: pecs_preferences pecs_preferences_item_a_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_preferences
    ADD CONSTRAINT pecs_preferences_item_a_fkey FOREIGN KEY (item_a) REFERENCES public.pecs_items(id) ON DELETE CASCADE;


--
-- Name: pecs_preferences pecs_preferences_item_b_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_preferences
    ADD CONSTRAINT pecs_preferences_item_b_fkey FOREIGN KEY (item_b) REFERENCES public.pecs_items(id) ON DELETE CASCADE;


--
-- Name: pecs_preferences pecs_preferences_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_preferences
    ADD CONSTRAINT pecs_preferences_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: pecs_profiles pecs_profiles_started_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_profiles
    ADD CONSTRAINT pecs_profiles_started_by_fkey FOREIGN KEY (started_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: pecs_profiles pecs_profiles_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_profiles
    ADD CONSTRAINT pecs_profiles_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: pecs_sessions pecs_sessions_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_sessions
    ADD CONSTRAINT pecs_sessions_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: pecs_sessions pecs_sessions_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_sessions
    ADD CONSTRAINT pecs_sessions_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: pecs_trials pecs_trials_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_trials
    ADD CONSTRAINT pecs_trials_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.pecs_items(id) ON DELETE SET NULL;


--
-- Name: pecs_trials pecs_trials_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_trials
    ADD CONSTRAINT pecs_trials_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.pecs_sessions(id) ON DELETE CASCADE;


--
-- Name: pecs_trials pecs_trials_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pecs_trials
    ADD CONSTRAINT pecs_trials_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: portfolio_dates portfolio_dates_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_dates
    ADD CONSTRAINT portfolio_dates_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.portfolio_posts(id) ON DELETE CASCADE;


--
-- Name: portfolio_media portfolio_media_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_media
    ADD CONSTRAINT portfolio_media_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.portfolio_posts(id) ON DELETE CASCADE;


--
-- Name: portfolio_post_classes portfolio_post_classes_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_classes
    ADD CONSTRAINT portfolio_post_classes_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: portfolio_post_classes portfolio_post_classes_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_classes
    ADD CONSTRAINT portfolio_post_classes_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.portfolio_posts(id) ON DELETE CASCADE;


--
-- Name: portfolio_post_groups portfolio_post_groups_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_groups
    ADD CONSTRAINT portfolio_post_groups_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.coud_groups(id) ON DELETE CASCADE;


--
-- Name: portfolio_post_groups portfolio_post_groups_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_groups
    ADD CONSTRAINT portfolio_post_groups_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.portfolio_posts(id) ON DELETE CASCADE;


--
-- Name: portfolio_post_staff portfolio_post_staff_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_staff
    ADD CONSTRAINT portfolio_post_staff_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.portfolio_posts(id) ON DELETE CASCADE;


--
-- Name: portfolio_post_staff portfolio_post_staff_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_post_staff
    ADD CONSTRAINT portfolio_post_staff_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: portfolio_posts portfolio_posts_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_posts
    ADD CONSTRAINT portfolio_posts_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: portfolio_posts portfolio_posts_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_posts
    ADD CONSTRAINT portfolio_posts_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: pp_eval_links pp_eval_links_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_eval_links
    ADD CONSTRAINT pp_eval_links_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.pp_items(id) ON DELETE CASCADE;


--
-- Name: pp_eval_links pp_eval_links_participant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_eval_links
    ADD CONSTRAINT pp_eval_links_participant_id_fkey FOREIGN KEY (participant_id) REFERENCES public.eval_participants(id) ON DELETE CASCADE;


--
-- Name: pp_files pp_files_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_files
    ADD CONSTRAINT pp_files_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.pp_items(id) ON DELETE CASCADE;


--
-- Name: pp_files pp_files_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_files
    ADD CONSTRAINT pp_files_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: pp_goals pp_goals_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_goals
    ADD CONSTRAINT pp_goals_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: pp_goals pp_goals_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_goals
    ADD CONSTRAINT pp_goals_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: pp_items pp_items_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_items
    ADD CONSTRAINT pp_items_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: pp_items pp_items_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_items
    ADD CONSTRAINT pp_items_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.portfolio_posts(id) ON DELETE SET NULL;


--
-- Name: pp_items pp_items_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_items
    ADD CONSTRAINT pp_items_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: pp_items pp_items_training_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_items
    ADD CONSTRAINT pp_items_training_id_fkey FOREIGN KEY (training_id) REFERENCES public.pp_trainings(id) ON DELETE CASCADE;


--
-- Name: pp_profile pp_profile_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_profile
    ADD CONSTRAINT pp_profile_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: pp_trainings pp_trainings_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pp_trainings
    ADD CONSTRAINT pp_trainings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: procurement_files procurement_files_procurement_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.procurement_files
    ADD CONSTRAINT procurement_files_procurement_id_fkey FOREIGN KEY (procurement_id) REFERENCES public.procurements(id) ON DELETE CASCADE;


--
-- Name: procurements procurements_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.procurements
    ADD CONSTRAINT procurements_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: recurring_task_completions recurring_task_completions_done_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_task_completions
    ADD CONSTRAINT recurring_task_completions_done_by_fkey FOREIGN KEY (done_by) REFERENCES public.staff_profiles(id);


--
-- Name: recurring_task_completions recurring_task_completions_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_task_completions
    ADD CONSTRAINT recurring_task_completions_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.recurring_tasks(id) ON DELETE CASCADE;


--
-- Name: recurring_tasks recurring_tasks_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_tasks
    ADD CONSTRAINT recurring_tasks_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: remelka_assessments remelka_assessments_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_assessments
    ADD CONSTRAINT remelka_assessments_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: remelka_assessments remelka_assessments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_assessments
    ADD CONSTRAINT remelka_assessments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: remelka_goals remelka_goals_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_goals
    ADD CONSTRAINT remelka_goals_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: remelka_goals remelka_goals_skill_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_goals
    ADD CONSTRAINT remelka_goals_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES public.remelka_skills(id) ON DELETE CASCADE;


--
-- Name: remelka_goals remelka_goals_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_goals
    ADD CONSTRAINT remelka_goals_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: remelka_profiles remelka_profiles_started_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_profiles
    ADD CONSTRAINT remelka_profiles_started_by_fkey FOREIGN KEY (started_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: remelka_profiles remelka_profiles_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_profiles
    ADD CONSTRAINT remelka_profiles_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: remelka_results remelka_results_assessment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_results
    ADD CONSTRAINT remelka_results_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES public.remelka_assessments(id) ON DELETE CASCADE;


--
-- Name: remelka_results remelka_results_skill_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_results
    ADD CONSTRAINT remelka_results_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES public.remelka_skills(id) ON DELETE CASCADE;


--
-- Name: remelka_results remelka_results_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_results
    ADD CONSTRAINT remelka_results_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: remelka_session_items remelka_session_items_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_session_items
    ADD CONSTRAINT remelka_session_items_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.remelka_sessions(id) ON DELETE CASCADE;


--
-- Name: remelka_session_items remelka_session_items_skill_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_session_items
    ADD CONSTRAINT remelka_session_items_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES public.remelka_skills(id) ON DELETE CASCADE;


--
-- Name: remelka_session_items remelka_session_items_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_session_items
    ADD CONSTRAINT remelka_session_items_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: remelka_sessions remelka_sessions_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_sessions
    ADD CONSTRAINT remelka_sessions_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: remelka_sessions remelka_sessions_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_sessions
    ADD CONSTRAINT remelka_sessions_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: remelka_skills remelka_skills_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.remelka_skills
    ADD CONSTRAINT remelka_skills_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: ruo_change_details ruo_change_details_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ruo_change_details
    ADD CONSTRAINT ruo_change_details_snapshot_id_fkey FOREIGN KEY (snapshot_id) REFERENCES public.ruo_snapshots(id) ON DELETE CASCADE;


--
-- Name: ruo_change_details ruo_change_details_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ruo_change_details
    ADD CONSTRAINT ruo_change_details_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: ruo_snapshots ruo_snapshots_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ruo_snapshots
    ADD CONSTRAINT ruo_snapshots_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: ruo_snapshots ruo_snapshots_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ruo_snapshots
    ADD CONSTRAINT ruo_snapshots_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: schedule_locks schedule_locks_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_locks
    ADD CONSTRAINT schedule_locks_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: schedule_locks schedule_locks_locked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_locks
    ADD CONSTRAINT schedule_locks_locked_by_fkey FOREIGN KEY (locked_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: schedule_slots schedule_slots_schedule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES public.class_schedules(id) ON DELETE CASCADE;


--
-- Name: schedule_slots schedule_slots_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: schedule_slots schedule_slots_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE SET NULL;


--
-- Name: school_files school_files_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.school_files
    ADD CONSTRAINT school_files_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: school_files school_files_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.school_files
    ADD CONSTRAINT school_files_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.sending_schools(id) ON DELETE CASCADE;


--
-- Name: school_files school_files_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.school_files
    ADD CONSTRAINT school_files_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE SET NULL;


--
-- Name: school_files school_files_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.school_files
    ADD CONSTRAINT school_files_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: school_year_ends school_year_ends_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.school_year_ends
    ADD CONSTRAINT school_year_ends_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: site_jobs site_jobs_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_jobs
    ADD CONSTRAINT site_jobs_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: site_news site_news_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_news
    ADD CONSTRAINT site_news_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: site_team site_team_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_team
    ADD CONSTRAINT site_team_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: staff_birthdays staff_birthdays_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_birthdays
    ADD CONSTRAINT staff_birthdays_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: staff_files staff_files_folder_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_files
    ADD CONSTRAINT staff_files_folder_id_fkey FOREIGN KEY (folder_id) REFERENCES public.staff_folders(id) ON DELETE SET NULL;


--
-- Name: staff_files staff_files_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_files
    ADD CONSTRAINT staff_files_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: staff_folders staff_folders_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_folders
    ADD CONSTRAINT staff_folders_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: staff_namedays staff_namedays_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_namedays
    ADD CONSTRAINT staff_namedays_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: staff_profiles staff_profiles_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_profiles
    ADD CONSTRAINT staff_profiles_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id);


--
-- Name: staff_profiles staff_profiles_replaced_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_profiles
    ADD CONSTRAINT staff_profiles_replaced_by_fkey FOREIGN KEY (replaced_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: student_absences student_absences_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_absences
    ADD CONSTRAINT student_absences_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: student_absences student_absences_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_absences
    ADD CONSTRAINT student_absences_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_attachments student_attachments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_attachments
    ADD CONSTRAINT student_attachments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_attachments student_attachments_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_attachments
    ADD CONSTRAINT student_attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id);


--
-- Name: student_class_moves student_class_moves_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_class_moves
    ADD CONSTRAINT student_class_moves_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: student_class_moves student_class_moves_from_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_class_moves
    ADD CONSTRAINT student_class_moves_from_class_id_fkey FOREIGN KEY (from_class_id) REFERENCES public.classes(id) ON DELETE SET NULL;


--
-- Name: student_class_moves student_class_moves_moved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_class_moves
    ADD CONSTRAINT student_class_moves_moved_by_fkey FOREIGN KEY (moved_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: student_class_moves student_class_moves_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_class_moves
    ADD CONSTRAINT student_class_moves_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_class_moves student_class_moves_to_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_class_moves
    ADD CONSTRAINT student_class_moves_to_class_id_fkey FOREIGN KEY (to_class_id) REFERENCES public.classes(id) ON DELETE SET NULL;


--
-- Name: student_declarations student_declarations_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_declarations
    ADD CONSTRAINT student_declarations_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_declarations student_declarations_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_declarations
    ADD CONSTRAINT student_declarations_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: student_documents student_documents_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_documents
    ADD CONSTRAINT student_documents_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_documents student_documents_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_documents
    ADD CONSTRAINT student_documents_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.staff_profiles(id);


--
-- Name: student_drive_files student_drive_files_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_drive_files
    ADD CONSTRAINT student_drive_files_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id);


--
-- Name: student_drive_files student_drive_files_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_drive_files
    ADD CONSTRAINT student_drive_files_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_enrollments student_enrollments_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_enrollments
    ADD CONSTRAINT student_enrollments_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: student_enrollments student_enrollments_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_enrollments
    ADD CONSTRAINT student_enrollments_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: student_enrollments student_enrollments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_enrollments
    ADD CONSTRAINT student_enrollments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_guardians student_guardians_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_guardians
    ADD CONSTRAINT student_guardians_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_ores student_ores_room_closed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_ores
    ADD CONSTRAINT student_ores_room_closed_by_fkey FOREIGN KEY (room_closed_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: student_ores student_ores_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_ores
    ADD CONSTRAINT student_ores_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_passports student_passports_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_passports
    ADD CONSTRAINT student_passports_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: student_passports student_passports_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_passports
    ADD CONSTRAINT student_passports_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: student_surveys student_surveys_filled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_surveys
    ADD CONSTRAINT student_surveys_filled_by_fkey FOREIGN KEY (filled_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: student_surveys student_surveys_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_surveys
    ADD CONSTRAINT student_surveys_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: students students_archived_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_archived_class_id_fkey FOREIGN KEY (archived_class_id) REFERENCES public.classes(id) ON DELETE SET NULL;


--
-- Name: students students_sending_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_sending_school_id_fkey FOREIGN KEY (sending_school_id) REFERENCES public.sending_schools(id);


--
-- Name: students students_therapist_psychologist_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_therapist_psychologist_id_fkey FOREIGN KEY (therapist_psychologist_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: students students_therapist_rehab2_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_therapist_rehab2_id_fkey FOREIGN KEY (therapist_rehab2_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: students students_therapist_rehab_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_therapist_rehab_id_fkey FOREIGN KEY (therapist_rehab_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: students students_therapist_speech_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_therapist_speech_id_fkey FOREIGN KEY (therapist_speech_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: subjects subjects_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: substitution_assignments substitution_assignments_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_assignments
    ADD CONSTRAINT substitution_assignments_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;


--
-- Name: substitution_assignments substitution_assignments_substitute_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_assignments
    ADD CONSTRAINT substitution_assignments_substitute_staff_id_fkey FOREIGN KEY (substitute_staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: substitution_assignments substitution_assignments_substitution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_assignments
    ADD CONSTRAINT substitution_assignments_substitution_id_fkey FOREIGN KEY (substitution_id) REFERENCES public.substitutions(id) ON DELETE CASCADE;


--
-- Name: substitution_kt_parts substitution_kt_parts_substitution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_kt_parts
    ADD CONSTRAINT substitution_kt_parts_substitution_id_fkey FOREIGN KEY (substitution_id) REFERENCES public.substitutions(id) ON DELETE CASCADE;


--
-- Name: substitution_no_cover substitution_no_cover_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_no_cover
    ADD CONSTRAINT substitution_no_cover_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: substitution_no_cover substitution_no_cover_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_no_cover
    ADD CONSTRAINT substitution_no_cover_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: substitution_no_cover substitution_no_cover_substitution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitution_no_cover
    ADD CONSTRAINT substitution_no_cover_substitution_id_fkey FOREIGN KEY (substitution_id) REFERENCES public.substitutions(id) ON DELETE CASCADE;


--
-- Name: substitutions substitutions_absent_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_absent_staff_id_fkey FOREIGN KEY (absent_staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: substitutions substitutions_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE SET NULL;


--
-- Name: substitutions substitutions_acting_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_acting_staff_id_fkey FOREIGN KEY (acting_staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: substitutions substitutions_correspondence_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_correspondence_id_fkey FOREIGN KEY (correspondence_id) REFERENCES public.correspondence(id) ON DELETE SET NULL;


--
-- Name: substitutions substitutions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: substitutions substitutions_substitute_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_substitute_staff_id_fkey FOREIGN KEY (substitute_staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: substitutions substitutions_substitution_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_substitution_order_id_fkey FOREIGN KEY (substitution_order_id) REFERENCES public.orders(id) ON DELETE SET NULL;


--
-- Name: teacher_ifo_slots teacher_ifo_slots_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_ifo_slots
    ADD CONSTRAINT teacher_ifo_slots_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: teacher_ifo_slots teacher_ifo_slots_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_ifo_slots
    ADD CONSTRAINT teacher_ifo_slots_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: teacher_ifo_slots teacher_ifo_slots_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_ifo_slots
    ADD CONSTRAINT teacher_ifo_slots_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE SET NULL;


--
-- Name: teacher_ifo_slots teacher_ifo_slots_teacher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teacher_ifo_slots
    ADD CONSTRAINT teacher_ifo_slots_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: template_favorites template_favorites_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.template_favorites
    ADD CONSTRAINT template_favorites_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: template_favorites template_favorites_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.template_favorites
    ADD CONSTRAINT template_favorites_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.document_templates(id) ON DELETE CASCADE;


--
-- Name: therapist_changes therapist_changes_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_changes
    ADD CONSTRAINT therapist_changes_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: therapist_changes therapist_changes_new_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_changes
    ADD CONSTRAINT therapist_changes_new_staff_id_fkey FOREIGN KEY (new_staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: therapist_changes therapist_changes_old_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_changes
    ADD CONSTRAINT therapist_changes_old_staff_id_fkey FOREIGN KEY (old_staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: therapist_changes therapist_changes_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_changes
    ADD CONSTRAINT therapist_changes_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: therapist_schedules therapist_schedules_academic_year_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_schedules
    ADD CONSTRAINT therapist_schedules_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES public.academic_years(id) ON DELETE CASCADE;


--
-- Name: therapist_schedules therapist_schedules_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_schedules
    ADD CONSTRAINT therapist_schedules_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: therapist_slots therapist_slots_schedule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_slots
    ADD CONSTRAINT therapist_slots_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES public.therapist_schedules(id) ON DELETE CASCADE;


--
-- Name: therapist_slots therapist_slots_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.therapist_slots
    ADD CONSTRAINT therapist_slots_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: user_favorites user_favorites_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_favorites
    ADD CONSTRAINT user_favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: visit_bookings visit_bookings_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_bookings
    ADD CONSTRAINT visit_bookings_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.visit_campaigns(id) ON DELETE CASCADE;


--
-- Name: visit_bookings visit_bookings_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_bookings
    ADD CONSTRAINT visit_bookings_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE;


--
-- Name: visit_campaigns visit_campaigns_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_campaigns
    ADD CONSTRAINT visit_campaigns_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: visual_schedule_pictos visual_schedule_pictos_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visual_schedule_pictos
    ADD CONSTRAINT visual_schedule_pictos_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: visual_schedule_pictos visual_schedule_pictos_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visual_schedule_pictos
    ADD CONSTRAINT visual_schedule_pictos_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: warning_acks warning_acks_acked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warning_acks
    ADD CONSTRAINT warning_acks_acked_by_fkey FOREIGN KEY (acked_by) REFERENCES public.staff_profiles(id) ON DELETE SET NULL;


--
-- Name: abc_records; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.abc_records ENABLE ROW LEVEL SECURITY;

--
-- Name: abc_records abc_records_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY abc_records_delete ON public.abc_records FOR DELETE TO authenticated USING ((public.works_with_student(student_id) AND ((staff_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))));


--
-- Name: abc_records abc_records_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY abc_records_insert ON public.abc_records FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: abc_records abc_records_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY abc_records_read ON public.abc_records FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: abc_records abc_records_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY abc_records_update ON public.abc_records FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: absence_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.absence_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: absence_entries absence_entries_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY absence_entries_read ON public.absence_entries FOR SELECT USING (true);


--
-- Name: absence_entries absence_entries_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY absence_entries_write ON public.absence_entries USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'class_teacher'::public.user_role])));


--
-- Name: monthly_absences absences_admin_zdud_director; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY absences_admin_zdud_director ON public.monthly_absences FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: monthly_absences absences_admin_zdud_director_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY absences_admin_zdud_director_insert ON public.monthly_absences FOR INSERT TO authenticated WITH CHECK ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: monthly_absences absences_admin_zdud_director_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY absences_admin_zdud_director_update ON public.monthly_absences FOR UPDATE TO authenticated USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: monthly_absences absences_class_teacher_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY absences_class_teacher_insert ON public.monthly_absences FOR INSERT TO authenticated WITH CHECK (((public.get_my_role() = 'class_teacher'::public.user_role) AND (EXISTS ( SELECT 1
   FROM public.class_teacher_assignments cta
  WHERE ((cta.class_id = monthly_absences.class_id) AND (cta.staff_id = public.get_my_staff_id()))))));


--
-- Name: monthly_absences absences_class_teacher_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY absences_class_teacher_select ON public.monthly_absences FOR SELECT TO authenticated USING (((public.get_my_role() = 'class_teacher'::public.user_role) AND (EXISTS ( SELECT 1
   FROM public.class_teacher_assignments cta
  WHERE ((cta.class_id = monthly_absences.class_id) AND (cta.staff_id = public.get_my_staff_id()))))));


--
-- Name: monthly_absences absences_class_teacher_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY absences_class_teacher_update ON public.monthly_absences FOR UPDATE TO authenticated USING (((public.get_my_role() = 'class_teacher'::public.user_role) AND (submitted_by = public.get_my_staff_id())));


--
-- Name: academic_calendar_days; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.academic_calendar_days ENABLE ROW LEVEL SECURITY;

--
-- Name: academic_years; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;

--
-- Name: academic_years academic_years_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY academic_years_admin ON public.academic_years USING ((public.get_my_role() = 'admin'::public.user_role));


--
-- Name: academic_years academic_years_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY academic_years_insert ON public.academic_years FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: academic_years academic_years_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY academic_years_read ON public.academic_years FOR SELECT USING (true);


--
-- Name: academic_years academic_years_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY academic_years_update ON public.academic_years FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: gallery_albums albums_editor_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY albums_editor_all ON public.gallery_albums USING (public.is_site_editor()) WITH CHECK (public.is_site_editor());


--
-- Name: gallery_albums albums_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY albums_public_read ON public.gallery_albums FOR SELECT USING (true);


--
-- Name: announcement_reads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: announcements; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

--
-- Name: announcements announcements_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY announcements_read ON public.announcements FOR SELECT TO authenticated USING (((is_active = true) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))));


--
-- Name: announcements announcements_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY announcements_write ON public.announcements TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])));


--
-- Name: student_attachments attachments_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY attachments_read ON public.student_attachments FOR SELECT TO authenticated USING (true);


--
-- Name: student_attachments attachments_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY attachments_write ON public.student_attachments TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'class_teacher'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'class_teacher'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: bullying_council_members bcm_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bcm_read ON public.bullying_council_members FOR SELECT TO authenticated USING (true);


--
-- Name: bullying_council_members bcm_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bcm_write ON public.bullying_council_members TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))));


--
-- Name: bullying_documents bd_rw; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bd_rw ON public.bullying_documents TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.bullying_council_members m
     JOIN public.staff_profiles sp ON ((sp.id = m.staff_id)))
  WHERE (sp.user_id = auth.uid()))))) WITH CHECK (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.bullying_council_members m
     JOIN public.staff_profiles sp ON ((sp.id = m.staff_id)))
  WHERE (sp.user_id = auth.uid())))));


--
-- Name: bullying_protocols bp_rw; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bp_rw ON public.bullying_protocols TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.bullying_council_members m
     JOIN public.staff_profiles sp ON ((sp.id = m.staff_id)))
  WHERE (sp.user_id = auth.uid()))))) WITH CHECK (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.bullying_council_members m
     JOIN public.staff_profiles sp ON ((sp.id = m.staff_id)))
  WHERE (sp.user_id = auth.uid())))));


--
-- Name: bullying_council_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bullying_council_members ENABLE ROW LEVEL SECURITY;

--
-- Name: bullying_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bullying_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: bullying_protocols; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bullying_protocols ENABLE ROW LEVEL SECURITY;

--
-- Name: cal_event_attendees cal_att_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_att_delete ON public.cal_event_attendees FOR DELETE TO authenticated USING (((staff_id = public.get_my_staff_id()) OR (public.cal_event_owner(event_id) = public.get_my_staff_id()) OR (public.cal_is_publisher() AND public.cal_can_see(event_id))));


--
-- Name: cal_event_attendees cal_att_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_att_insert ON public.cal_event_attendees FOR INSERT TO authenticated WITH CHECK (((public.cal_event_owner(event_id) = public.get_my_staff_id()) OR (public.cal_is_publisher() AND public.cal_can_see(event_id))));


--
-- Name: cal_event_attendees cal_att_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_att_read ON public.cal_event_attendees FOR SELECT TO authenticated USING (((staff_id = public.get_my_staff_id()) OR public.cal_can_see(event_id)));


--
-- Name: cal_event_attendees cal_att_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_att_update ON public.cal_event_attendees FOR UPDATE TO authenticated USING ((staff_id = public.get_my_staff_id())) WITH CHECK ((staff_id = public.get_my_staff_id()));


--
-- Name: cal_event_attendees; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cal_event_attendees ENABLE ROW LEVEL SECURITY;

--
-- Name: cal_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cal_events ENABLE ROW LEVEL SECURITY;

--
-- Name: cal_events cal_events_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_events_delete ON public.cal_events FOR DELETE TO authenticated USING (((owner_id = public.get_my_staff_id()) OR ((visibility <> 'private'::text) AND public.cal_is_publisher())));


--
-- Name: cal_events cal_events_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_events_insert ON public.cal_events FOR INSERT TO authenticated WITH CHECK (((owner_id = public.get_my_staff_id()) AND ((visibility = 'private'::text) OR public.cal_is_publisher())));


--
-- Name: cal_events cal_events_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_events_read ON public.cal_events FOR SELECT TO authenticated USING (((owner_id = public.get_my_staff_id()) OR (visibility = 'staff'::text) OR ((visibility = 'managers'::text) AND public.cal_is_manager()) OR ((visibility = 'roles'::text) AND ((public.get_my_role())::text = ANY (roles))) OR public.cal_is_attendee(id)));


--
-- Name: cal_events cal_events_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_events_update ON public.cal_events FOR UPDATE TO authenticated USING (((owner_id = public.get_my_staff_id()) OR ((visibility <> 'private'::text) AND public.cal_is_publisher()))) WITH CHECK (((visibility = 'private'::text) OR public.cal_is_publisher()));


--
-- Name: academic_calendar_days cal_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_read ON public.academic_calendar_days FOR SELECT TO authenticated USING (true);


--
-- Name: academic_calendar_days cal_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cal_write ON public.academic_calendar_days TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))));


--
-- Name: calendar_deadlines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.calendar_deadlines ENABLE ROW LEVEL SECURITY;

--
-- Name: student_class_moves class_moves_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_moves_read ON public.student_class_moves FOR SELECT USING (true);


--
-- Name: student_class_moves class_moves_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_moves_write ON public.student_class_moves USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])));


--
-- Name: class_project_classes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_project_classes ENABLE ROW LEVEL SECURITY;

--
-- Name: class_projects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_projects ENABLE ROW LEVEL SECURITY;

--
-- Name: class_room_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_room_members ENABLE ROW LEVEL SECURITY;

--
-- Name: class_room_members class_room_members_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_members_insert ON public.class_room_members FOR INSERT TO authenticated WITH CHECK (public.class_room_can_manage(room_id));


--
-- Name: class_room_members class_room_members_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_members_read ON public.class_room_members FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: class_room_members class_room_members_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_members_update ON public.class_room_members FOR UPDATE TO authenticated USING (public.class_room_can_manage(room_id)) WITH CHECK (public.class_room_can_manage(room_id));


--
-- Name: class_room_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_room_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: class_room_messages class_room_msg_mark; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_msg_mark ON public.class_room_messages FOR UPDATE TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text]))) WITH CHECK (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: class_room_messages class_room_msg_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_msg_read ON public.class_room_messages FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: class_room_messages class_room_msg_reply; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_msg_reply ON public.class_room_messages FOR INSERT TO authenticated WITH CHECK (((from_parent = false) AND (author_id = public.get_my_staff_id()) AND ((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text]))));


--
-- Name: class_room_posts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_room_posts ENABLE ROW LEVEL SECURITY;

--
-- Name: class_room_posts class_room_posts_hide; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_posts_hide ON public.class_room_posts FOR UPDATE TO authenticated USING (((author_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))) WITH CHECK (((author_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: class_room_posts class_room_posts_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_posts_insert ON public.class_room_posts FOR INSERT TO authenticated WITH CHECK (((author_id = public.get_my_staff_id()) AND ((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text]))));


--
-- Name: class_room_posts class_room_posts_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_posts_read ON public.class_room_posts FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: class_room_visits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_room_visits ENABLE ROW LEVEL SECURITY;

--
-- Name: class_room_visits class_room_visits_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_room_visits_read ON public.class_room_visits FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: class_rooms; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_rooms ENABLE ROW LEVEL SECURITY;

--
-- Name: class_rooms class_rooms_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_rooms_delete ON public.class_rooms FOR DELETE TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: class_rooms class_rooms_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_rooms_insert ON public.class_rooms FOR INSERT TO authenticated WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: class_rooms class_rooms_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_rooms_read ON public.class_rooms FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: class_rooms class_rooms_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY class_rooms_update ON public.class_rooms FOR UPDATE TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: class_schedules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_schedules ENABLE ROW LEVEL SECURITY;

--
-- Name: class_teacher_assignments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.class_teacher_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: classes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;

--
-- Name: classes classes_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY classes_admin ON public.classes USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: classes classes_coordinator; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY classes_coordinator ON public.classes FOR SELECT TO authenticated USING (public.is_coordinator());


--
-- Name: classes classes_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY classes_insert ON public.classes FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: classes classes_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY classes_read ON public.classes FOR SELECT USING (true);


--
-- Name: classes classes_read_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY classes_read_all ON public.classes FOR SELECT USING (true);


--
-- Name: committee_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.committee_members ENABLE ROW LEVEL SECURITY;

--
-- Name: committee_members committee_members_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY committee_members_read ON public.committee_members FOR SELECT USING (true);


--
-- Name: committee_members committee_members_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY committee_members_write ON public.committee_members USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: committee_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.committee_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: committee_sessions committee_sessions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY committee_sessions_read ON public.committee_sessions FOR SELECT USING (true);


--
-- Name: committee_sessions committee_sessions_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY committee_sessions_write ON public.committee_sessions USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: committees; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.committees ENABLE ROW LEVEL SECURITY;

--
-- Name: committees committees_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY committees_read ON public.committees FOR SELECT USING (true);


--
-- Name: committees committees_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY committees_write ON public.committees USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: contracts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;

--
-- Name: contracts contracts_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contracts_read ON public.contracts FOR SELECT TO authenticated USING (true);


--
-- Name: contracts contracts_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contracts_write ON public.contracts TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: control_book_closures; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.control_book_closures ENABLE ROW LEVEL SECURITY;

--
-- Name: control_book_closures control_book_closures_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_book_closures_read ON public.control_book_closures FOR SELECT TO authenticated USING (true);


--
-- Name: control_check_staff; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.control_check_staff ENABLE ROW LEVEL SECURITY;

--
-- Name: control_check_staff control_check_staff_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_check_staff_read ON public.control_check_staff FOR SELECT TO authenticated USING (public.control_can_see(check_id));


--
-- Name: control_check_staff control_check_staff_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_check_staff_write ON public.control_check_staff TO authenticated USING (public.control_can_edit(check_id)) WITH CHECK (public.control_can_edit(check_id));


--
-- Name: control_checks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.control_checks ENABLE ROW LEVEL SECURITY;

--
-- Name: control_checks control_checks_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_checks_delete ON public.control_checks FOR DELETE TO authenticated USING (((status = 'draft'::text) AND ((inspector_id = public.get_my_staff_id()) OR public.control_is_director())));


--
-- Name: control_checks control_checks_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_checks_insert ON public.control_checks FOR INSERT TO authenticated WITH CHECK ((public.control_is_inspector() AND (inspector_id = public.get_my_staff_id())));


--
-- Name: control_checks control_checks_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_checks_read ON public.control_checks FOR SELECT TO authenticated USING (((inspector_id = public.get_my_staff_id()) OR public.control_can_see(id)));


--
-- Name: control_checks control_checks_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_checks_update ON public.control_checks FOR UPDATE TO authenticated USING (((inspector_id = public.get_my_staff_id()) OR public.control_is_director())) WITH CHECK (((inspector_id = public.get_my_staff_id()) OR public.control_is_director()));


--
-- Name: control_inspectors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.control_inspectors ENABLE ROW LEVEL SECURITY;

--
-- Name: control_inspectors control_inspectors_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_inspectors_read ON public.control_inspectors FOR SELECT TO authenticated USING (true);


--
-- Name: control_plan_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.control_plan_items ENABLE ROW LEVEL SECURITY;

--
-- Name: control_plan_items control_plan_items_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_plan_items_read ON public.control_plan_items FOR SELECT TO authenticated USING (public.control_plan_can_see(plan_id));


--
-- Name: control_plan_items control_plan_items_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_plan_items_write ON public.control_plan_items TO authenticated USING (public.control_plan_can_edit(plan_id)) WITH CHECK (public.control_plan_can_edit(plan_id));


--
-- Name: control_plans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.control_plans ENABLE ROW LEVEL SECURITY;

--
-- Name: control_plans control_plans_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_plans_delete ON public.control_plans FOR DELETE TO authenticated USING (public.control_plan_can_edit(id));


--
-- Name: control_plans control_plans_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_plans_insert ON public.control_plans FOR INSERT TO authenticated WITH CHECK (((status = 'draft'::text) AND public.control_is_inspector() AND ((owner_id = public.get_my_staff_id()) OR public.control_is_director())));


--
-- Name: control_plans control_plans_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_plans_read ON public.control_plans FOR SELECT TO authenticated USING ((public.control_is_director() OR (owner_id = public.get_my_staff_id())));


--
-- Name: control_plans control_plans_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_plans_update ON public.control_plans FOR UPDATE TO authenticated USING ((public.control_is_director() OR (owner_id = public.get_my_staff_id()))) WITH CHECK ((public.control_is_director() OR (owner_id = public.get_my_staff_id())));


--
-- Name: control_recommendations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.control_recommendations ENABLE ROW LEVEL SECURITY;

--
-- Name: control_recommendations control_recommendations_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_recommendations_read ON public.control_recommendations FOR SELECT TO authenticated USING (public.control_can_see(check_id));


--
-- Name: control_recommendations control_recommendations_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_recommendations_write ON public.control_recommendations TO authenticated USING (public.control_can_edit(check_id)) WITH CHECK (public.control_can_edit(check_id));


--
-- Name: control_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.control_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: control_templates control_templates_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_templates_read ON public.control_templates FOR SELECT TO authenticated USING (true);


--
-- Name: control_templates control_templates_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY control_templates_write ON public.control_templates TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['director'::text, 'zdud'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['director'::text, 'zdud'::text])));


--
-- Name: coordinating_team_sessions coord_sessions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coord_sessions_read ON public.coordinating_team_sessions FOR SELECT TO authenticated USING (true);


--
-- Name: coordinating_team_sessions coord_sessions_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coord_sessions_write ON public.coordinating_team_sessions TO authenticated USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: coordinating_team_documents coord_team_docs_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coord_team_docs_read ON public.coordinating_team_documents FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (staff_profiles.is_coordinator = true))))));


--
-- Name: coordinating_team_documents coord_team_docs_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coord_team_docs_write ON public.coordinating_team_documents TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (staff_profiles.is_coordinator = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (staff_profiles.is_coordinator = true))))));


--
-- Name: coordinating_team; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.coordinating_team ENABLE ROW LEVEL SECURITY;

--
-- Name: coordinating_team_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.coordinating_team_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: coordinating_team coordinating_team_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coordinating_team_read ON public.coordinating_team FOR SELECT TO authenticated USING (true);


--
-- Name: coordinating_team_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.coordinating_team_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: coordinating_team coordinating_team_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coordinating_team_write ON public.coordinating_team TO authenticated USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: correspondence; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.correspondence ENABLE ROW LEVEL SECURITY;

--
-- Name: correspondence correspondence_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY correspondence_read ON public.correspondence FOR SELECT TO authenticated USING (true);


--
-- Name: correspondence correspondence_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY correspondence_write ON public.correspondence TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: coud_enrollments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.coud_enrollments ENABLE ROW LEVEL SECURITY;

--
-- Name: coud_enrollments coud_enrollments_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coud_enrollments_read ON public.coud_enrollments FOR SELECT TO authenticated USING (true);


--
-- Name: coud_enrollments coud_enrollments_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coud_enrollments_write ON public.coud_enrollments TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND ((sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])) OR (sp.is_coordinator = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND ((sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])) OR (sp.is_coordinator = true))))));


--
-- Name: coud_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.coud_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: coud_groups coud_groups_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coud_groups_read ON public.coud_groups FOR SELECT TO authenticated USING (true);


--
-- Name: coud_groups coud_groups_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY coud_groups_write ON public.coud_groups TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND ((sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])) OR (sp.is_coordinator = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND ((sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])) OR (sp.is_coordinator = true))))));


--
-- Name: council_acks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.council_acks ENABLE ROW LEVEL SECURITY;

--
-- Name: council_acks council_acks_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY council_acks_own ON public.council_acks USING ((staff_id = public.get_my_staff_id())) WITH CHECK ((staff_id = public.get_my_staff_id()));


--
-- Name: council_acks council_acks_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY council_acks_read ON public.council_acks FOR SELECT USING (true);


--
-- Name: council_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.council_files ENABLE ROW LEVEL SECURITY;

--
-- Name: council_files council_files_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY council_files_read ON public.council_files FOR SELECT TO authenticated USING (true);


--
-- Name: council_files council_files_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY council_files_write ON public.council_files TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: council_sets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.council_sets ENABLE ROW LEVEL SECURITY;

--
-- Name: council_sets council_sets_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY council_sets_read ON public.council_sets FOR SELECT TO authenticated USING (true);


--
-- Name: council_sets council_sets_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY council_sets_write ON public.council_sets TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: class_projects cp_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cp_insert ON public.class_projects FOR INSERT TO authenticated WITH CHECK (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.class_teacher_assignments cta
     JOIN public.staff_profiles sp ON ((sp.id = cta.staff_id)))
  WHERE (sp.user_id = auth.uid())))));


--
-- Name: class_projects cp_modify; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cp_modify ON public.class_projects TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM ((public.class_project_classes pc
     JOIN public.class_teacher_assignments cta ON ((cta.class_id = pc.class_id)))
     JOIN public.staff_profiles sp ON ((sp.id = cta.staff_id)))
  WHERE ((pc.project_id = class_projects.id) AND (sp.user_id = auth.uid())))))) WITH CHECK (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM ((public.class_project_classes pc
     JOIN public.class_teacher_assignments cta ON ((cta.class_id = pc.class_id)))
     JOIN public.staff_profiles sp ON ((sp.id = cta.staff_id)))
  WHERE ((pc.project_id = class_projects.id) AND (sp.user_id = auth.uid()))))));


--
-- Name: class_projects cp_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cp_read ON public.class_projects FOR SELECT TO authenticated USING (true);


--
-- Name: class_project_classes cpc_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cpc_read ON public.class_project_classes FOR SELECT TO authenticated USING (true);


--
-- Name: class_project_classes cpc_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cpc_write ON public.class_project_classes TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.class_teacher_assignments cta
     JOIN public.staff_profiles sp ON ((sp.id = cta.staff_id)))
  WHERE (sp.user_id = auth.uid()))))) WITH CHECK (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.class_teacher_assignments cta
     JOIN public.staff_profiles sp ON ((sp.id = cta.staff_id)))
  WHERE (sp.user_id = auth.uid())))));


--
-- Name: class_teacher_assignments cta_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cta_insert ON public.class_teacher_assignments FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: class_teacher_assignments cta_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cta_read ON public.class_teacher_assignments FOR SELECT USING (true);


--
-- Name: class_teacher_assignments cta_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cta_write ON public.class_teacher_assignments USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: curriculum_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.curriculum_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: curriculum_lines curriculum_lines_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY curriculum_lines_read ON public.curriculum_lines FOR SELECT TO authenticated USING (true);


--
-- Name: curriculum_lines curriculum_lines_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY curriculum_lines_write ON public.curriculum_lines TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: curriculum_name_map; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.curriculum_name_map ENABLE ROW LEVEL SECURITY;

--
-- Name: curriculum_name_map curriculum_name_map_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY curriculum_name_map_read ON public.curriculum_name_map FOR SELECT TO authenticated USING (true);


--
-- Name: curriculum_name_map curriculum_name_map_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY curriculum_name_map_write ON public.curriculum_name_map TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: calendar_deadlines deadlines_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY deadlines_read ON public.calendar_deadlines FOR SELECT USING (true);


--
-- Name: calendar_deadlines deadlines_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY deadlines_write ON public.calendar_deadlines USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: declaration_edits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.declaration_edits ENABLE ROW LEVEL SECURITY;

--
-- Name: declaration_edits declaration_edits_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY declaration_edits_read ON public.declaration_edits FOR SELECT TO authenticated USING (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))));


--
-- Name: declaration_edits declaration_edits_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY declaration_edits_write ON public.declaration_edits TO authenticated USING ((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid())))) WITH CHECK ((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))));


--
-- Name: dev_assessments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dev_assessments ENABLE ROW LEVEL SECURITY;

--
-- Name: dev_assessments dev_assessments_change; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_assessments_change ON public.dev_assessments FOR UPDATE TO authenticated USING (((assessor_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: dev_assessments dev_assessments_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_assessments_delete ON public.dev_assessments FOR DELETE TO authenticated USING (((assessor_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: dev_assessments dev_assessments_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_assessments_insert ON public.dev_assessments FOR INSERT TO authenticated WITH CHECK (((assessor_id = public.get_my_staff_id()) AND public.dev_can_see_student(student_id)));


--
-- Name: dev_assessments dev_assessments_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_assessments_read ON public.dev_assessments FOR SELECT TO authenticated USING (public.dev_can_see_student(student_id));


--
-- Name: dev_gas; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dev_gas ENABLE ROW LEVEL SECURITY;

--
-- Name: dev_gas dev_gas_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_gas_read ON public.dev_gas FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.dev_targets t
  WHERE (t.id = dev_gas.target_id))));


--
-- Name: dev_gas dev_gas_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_gas_write ON public.dev_gas TO authenticated USING ((public.dev_can_assess() AND (EXISTS ( SELECT 1
   FROM public.dev_targets t
  WHERE ((t.id = dev_gas.target_id) AND public.dev_can_see_student(t.student_id)))))) WITH CHECK ((public.dev_can_assess() AND (EXISTS ( SELECT 1
   FROM public.dev_targets t
  WHERE ((t.id = dev_gas.target_id) AND public.dev_can_see_student(t.student_id))))));


--
-- Name: dev_profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dev_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: dev_profiles dev_profiles_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_profiles_read ON public.dev_profiles FOR SELECT TO authenticated USING (public.dev_can_see_student(student_id));


--
-- Name: dev_profiles dev_profiles_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_profiles_write ON public.dev_profiles TO authenticated USING ((public.dev_can_assess() AND public.dev_can_see_student(student_id))) WITH CHECK ((public.dev_can_assess() AND public.dev_can_see_student(student_id)));


--
-- Name: dev_scores; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dev_scores ENABLE ROW LEVEL SECURITY;

--
-- Name: dev_scores dev_scores_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_scores_read ON public.dev_scores FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.dev_assessments a
  WHERE (a.id = dev_scores.assessment_id))));


--
-- Name: dev_scores dev_scores_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_scores_write ON public.dev_scores TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.dev_assessments a
  WHERE ((a.id = dev_scores.assessment_id) AND ((a.assessor_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.dev_assessments a
  WHERE ((a.id = dev_scores.assessment_id) AND ((a.assessor_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))))));


--
-- Name: dev_skills; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dev_skills ENABLE ROW LEVEL SECURITY;

--
-- Name: dev_skills dev_skills_add; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_skills_add ON public.dev_skills FOR INSERT TO authenticated WITH CHECK (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: dev_skills dev_skills_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_skills_manage ON public.dev_skills FOR UPDATE TO authenticated USING ((((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])) OR (created_by = public.get_my_staff_id())));


--
-- Name: dev_skills dev_skills_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_skills_read ON public.dev_skills FOR SELECT TO authenticated USING (true);


--
-- Name: dev_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dev_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: dev_targets dev_targets_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_targets_read ON public.dev_targets FOR SELECT TO authenticated USING (public.dev_can_see_student(student_id));


--
-- Name: dev_targets dev_targets_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dev_targets_write ON public.dev_targets TO authenticated USING (public.dev_can_see_student(student_id)) WITH CHECK (public.dev_can_see_student(student_id));


--
-- Name: site_documents docs_editor_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY docs_editor_all ON public.site_documents USING (public.is_site_editor()) WITH CHECK (public.is_site_editor());


--
-- Name: site_documents docs_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY docs_public_read ON public.site_documents FOR SELECT USING (true);


--
-- Name: document_edits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_edits ENABLE ROW LEVEL SECURITY;

--
-- Name: document_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

--
-- Name: documents documents_admin_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY documents_admin_all ON public.documents USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: documents documents_admin_zdud_director; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY documents_admin_zdud_director ON public.documents FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: documents documents_class_teacher_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY documents_class_teacher_read ON public.documents FOR SELECT TO authenticated USING (((public.get_my_role() = 'class_teacher'::public.user_role) AND (EXISTS ( SELECT 1
   FROM (public.student_enrollments se
     JOIN public.class_teacher_assignments cta ON ((cta.class_id = se.class_id)))
  WHERE ((se.student_id = documents.student_id) AND (cta.staff_id = public.get_my_staff_id()) AND (se.academic_year_id = documents.academic_year_id))))));


--
-- Name: documents documents_class_teacher_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY documents_class_teacher_write ON public.documents TO authenticated USING (((public.get_my_role() = 'class_teacher'::public.user_role) AND (EXISTS ( SELECT 1
   FROM (public.student_enrollments se
     JOIN public.class_teacher_assignments cta ON ((cta.class_id = se.class_id)))
  WHERE ((se.student_id = documents.student_id) AND (cta.staff_id = public.get_my_staff_id()) AND (se.academic_year_id = documents.academic_year_id)))))) WITH CHECK (((public.get_my_role() = 'class_teacher'::public.user_role) AND (EXISTS ( SELECT 1
   FROM (public.student_enrollments se
     JOIN public.class_teacher_assignments cta ON ((cta.class_id = se.class_id)))
  WHERE ((se.student_id = documents.student_id) AND (cta.staff_id = public.get_my_staff_id()) AND (se.academic_year_id = documents.academic_year_id))))));


--
-- Name: documents documents_coordinator; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY documents_coordinator ON public.documents FOR SELECT TO authenticated USING (public.is_coordinator());


--
-- Name: documents documents_specialist_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY documents_specialist_insert ON public.documents FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.eplr_teams et
  WHERE ((et.student_id = documents.student_id) AND ((et.psychologist_id = public.get_my_staff_id()) OR (et.speech_therapist_id = public.get_my_staff_id()) OR (et.rehabilitator_id = public.get_my_staff_id()) OR (et.class_teacher_id = public.get_my_staff_id()))))));


--
-- Name: documents documents_specialist_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY documents_specialist_read ON public.documents FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.eplr_teams et
  WHERE ((et.student_id = documents.student_id) AND ((et.psychologist_id = public.get_my_staff_id()) OR (et.speech_therapist_id = public.get_my_staff_id()) OR (et.rehabilitator_id = public.get_my_staff_id()) OR (et.class_teacher_id = public.get_my_staff_id()))))));


--
-- Name: documents documents_specialist_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY documents_specialist_update ON public.documents FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM public.eplr_teams et
  WHERE ((et.student_id = documents.student_id) AND ((et.psychologist_id = public.get_my_staff_id()) OR (et.speech_therapist_id = public.get_my_staff_id()) OR (et.rehabilitator_id = public.get_my_staff_id()) OR (et.class_teacher_id = public.get_my_staff_id()))))));


--
-- Name: student_drive_files drive_files_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY drive_files_read ON public.student_drive_files FOR SELECT TO authenticated USING (true);


--
-- Name: student_drive_files drive_files_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY drive_files_write ON public.student_drive_files TO authenticated USING (true) WITH CHECK (true);


--
-- Name: dtt_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dtt_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: dtt_sessions dtt_sessions_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dtt_sessions_delete ON public.dtt_sessions FOR DELETE TO authenticated USING ((public.works_with_student(student_id) AND ((staff_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))));


--
-- Name: dtt_sessions dtt_sessions_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dtt_sessions_insert ON public.dtt_sessions FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: dtt_sessions dtt_sessions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dtt_sessions_read ON public.dtt_sessions FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: dtt_sessions dtt_sessions_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dtt_sessions_update ON public.dtt_sessions FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: dtt_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dtt_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: dtt_targets dtt_targets_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dtt_targets_delete ON public.dtt_targets FOR DELETE TO authenticated USING (public.works_with_student(student_id));


--
-- Name: dtt_targets dtt_targets_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dtt_targets_insert ON public.dtt_targets FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: dtt_targets dtt_targets_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dtt_targets_read ON public.dtt_targets FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: dtt_targets dtt_targets_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dtt_targets_update ON public.dtt_targets FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: duty_pool; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.duty_pool ENABLE ROW LEVEL SECURITY;

--
-- Name: duty_pool duty_pool_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY duty_pool_read ON public.duty_pool FOR SELECT TO authenticated USING (true);


--
-- Name: duty_pool duty_pool_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY duty_pool_write ON public.duty_pool TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])));


--
-- Name: duty_slots duty_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY duty_read ON public.duty_slots FOR SELECT TO authenticated USING (true);


--
-- Name: duty_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.duty_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: duty_slots duty_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY duty_write ON public.duty_slots TO authenticated USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role])));


--
-- Name: document_edits edits_insert_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY edits_insert_own ON public.document_edits FOR INSERT WITH CHECK ((editor_id = public.get_my_staff_id()));


--
-- Name: document_edits edits_read_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY edits_read_admin ON public.document_edits FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: educator_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.educator_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: educator_slots educator_slots_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY educator_slots_read ON public.educator_slots FOR SELECT USING (true);


--
-- Name: educator_slots educator_slots_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY educator_slots_write ON public.educator_slots USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: student_enrollments enrollments_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY enrollments_admin_read ON public.student_enrollments FOR SELECT TO authenticated USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: student_enrollments enrollments_class_teacher_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY enrollments_class_teacher_read ON public.student_enrollments FOR SELECT TO authenticated USING (((public.get_my_role() = 'class_teacher'::public.user_role) AND (EXISTS ( SELECT 1
   FROM public.class_teacher_assignments cta
  WHERE ((cta.class_id = student_enrollments.class_id) AND (cta.staff_id = public.get_my_staff_id()))))));


--
-- Name: student_enrollments enrollments_coordinator; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY enrollments_coordinator ON public.student_enrollments FOR SELECT TO authenticated USING (public.is_coordinator());


--
-- Name: student_enrollments enrollments_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY enrollments_insert ON public.student_enrollments FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: student_enrollments enrollments_insert_intake; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY enrollments_insert_intake ON public.student_enrollments FOR INSERT WITH CHECK ((public.get_my_role() = ANY (ARRAY['secretary'::public.user_role, 'director'::public.user_role])));


--
-- Name: student_enrollments enrollments_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY enrollments_read ON public.student_enrollments FOR SELECT TO authenticated USING (true);


--
-- Name: student_enrollments enrollments_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY enrollments_write ON public.student_enrollments FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: eplr_attachments eplr_att_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eplr_att_read ON public.eplr_attachments FOR SELECT TO authenticated USING (true);


--
-- Name: eplr_attachments eplr_att_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eplr_att_write ON public.eplr_attachments TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles p
  WHERE ((p.user_id = auth.uid()) AND ((p.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])) OR (p.is_coordinator = true) OR (p.role = ANY (ARRAY['psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role, 'class_teacher'::public.user_role, 'educator'::public.user_role]))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles p
  WHERE ((p.user_id = auth.uid()) AND ((p.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])) OR (p.is_coordinator = true) OR (p.role = ANY (ARRAY['psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role, 'class_teacher'::public.user_role, 'educator'::public.user_role])))))));


--
-- Name: eplr_attachments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eplr_attachments ENABLE ROW LEVEL SECURITY;

--
-- Name: eplr_external_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eplr_external_members ENABLE ROW LEVEL SECURITY;

--
-- Name: eplr_teams eplr_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eplr_insert ON public.eplr_teams FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: eplr_teams eplr_read_admin_zdud_director; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eplr_read_admin_zdud_director ON public.eplr_teams FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: eplr_teams eplr_read_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eplr_read_own ON public.eplr_teams FOR SELECT USING (((psychologist_id = public.get_my_staff_id()) OR (speech_therapist_id = public.get_my_staff_id()) OR (rehabilitator_id = public.get_my_staff_id()) OR (class_teacher_id = public.get_my_staff_id())));


--
-- Name: eplr_teams eplr_read_specialists; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eplr_read_specialists ON public.eplr_teams FOR SELECT TO authenticated USING ((public.get_my_role() = ANY (ARRAY['psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role])));


--
-- Name: eplr_schedule_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eplr_schedule_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: eplr_schedules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eplr_schedules ENABLE ROW LEVEL SECURITY;

--
-- Name: eplr_teams; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eplr_teams ENABLE ROW LEVEL SECURITY;

--
-- Name: eplr_teams eplr_teams_coordinator; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eplr_teams_coordinator ON public.eplr_teams TO authenticated USING (public.is_coordinator()) WITH CHECK (public.is_coordinator());


--
-- Name: eplr_teams eplr_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eplr_write ON public.eplr_teams USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: eval_access; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_access ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_access eval_access_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_access_read ON public.eval_access FOR SELECT TO authenticated USING (true);


--
-- Name: eval_attest_defer; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_attest_defer ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_attest_defer eval_attest_defer_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_attest_defer_read ON public.eval_attest_defer FOR SELECT TO authenticated USING (public.eval_is_manager());


--
-- Name: eval_attest_defer eval_attest_defer_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_attest_defer_write ON public.eval_attest_defer TO authenticated USING (public.eval_is_manager()) WITH CHECK (public.eval_is_manager());


--
-- Name: eval_attest_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_attest_history ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_attest_history eval_attest_history_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_attest_history_read ON public.eval_attest_history FOR SELECT TO authenticated USING ((public.eval_is_manager() OR (staff_id = public.get_my_staff_id())));


--
-- Name: eval_attest_history eval_attest_history_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_attest_history_write ON public.eval_attest_history TO authenticated USING (public.eval_is_manager()) WITH CHECK (public.eval_is_manager());


--
-- Name: eval_campaigns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_campaigns ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_campaigns eval_campaigns_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_campaigns_delete ON public.eval_campaigns FOR DELETE TO authenticated USING ((public.eval_is_manager() AND (status = 'setup'::text)));


--
-- Name: eval_campaigns eval_campaigns_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_campaigns_insert ON public.eval_campaigns FOR INSERT TO authenticated WITH CHECK (public.eval_is_manager());


--
-- Name: eval_campaigns eval_campaigns_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_campaigns_read ON public.eval_campaigns FOR SELECT TO authenticated USING ((public.eval_can_see_campaign(id) OR public.eval_has_card(id)));


--
-- Name: eval_campaigns eval_campaigns_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_campaigns_update ON public.eval_campaigns FOR UPDATE TO authenticated USING (public.eval_can_lead(id)) WITH CHECK (public.eval_can_lead(id));


--
-- Name: eval_commission; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_commission ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_commission eval_commission_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_commission_read ON public.eval_commission FOR SELECT TO authenticated USING ((public.eval_can_see_campaign(campaign_id) OR public.eval_has_card(campaign_id)));


--
-- Name: eval_commission eval_commission_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_commission_write ON public.eval_commission TO authenticated USING (public.eval_is_manager()) WITH CHECK (public.eval_is_manager());


--
-- Name: eval_external; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_external ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_external eval_external_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_external_read ON public.eval_external FOR SELECT TO authenticated USING ((public.eval_can_see_campaign(campaign_id) OR public.eval_has_card(campaign_id)));


--
-- Name: eval_external eval_external_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_external_write ON public.eval_external TO authenticated USING (public.eval_is_manager()) WITH CHECK (public.eval_is_manager());


--
-- Name: eval_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_files ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_files eval_files_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_files_delete ON public.eval_files FOR DELETE TO authenticated USING (public.eval_can_upload(participant_id));


--
-- Name: eval_files eval_files_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_files_insert ON public.eval_files FOR INSERT TO authenticated WITH CHECK ((public.eval_can_upload(participant_id) AND (uploaded_by = public.get_my_staff_id())));


--
-- Name: eval_files eval_files_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_files_read ON public.eval_files FOR SELECT TO authenticated USING ((public.eval_can_see_campaign(public.eval_campaign_of(participant_id)) OR public.eval_is_mine(participant_id)));


--
-- Name: eval_funds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_funds ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_funds eval_funds_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_funds_all ON public.eval_funds TO authenticated USING (public.eval_is_finance()) WITH CHECK (public.eval_is_finance());


--
-- Name: eval_participants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_participants ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_participants eval_participants_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_participants_read ON public.eval_participants FOR SELECT TO authenticated USING ((public.eval_can_see_campaign(campaign_id) OR ((staff_id = public.get_my_staff_id()) AND ((sent_at IS NOT NULL) OR public.eval_self_stage(campaign_id)))));


--
-- Name: eval_participants eval_participants_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_participants_write ON public.eval_participants TO authenticated USING (public.eval_can_lead(campaign_id)) WITH CHECK (public.eval_can_lead(campaign_id));


--
-- Name: eval_pay; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_pay ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_pay eval_pay_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_pay_all ON public.eval_pay TO authenticated USING (public.eval_is_finance()) WITH CHECK (public.eval_is_finance());


--
-- Name: eval_scores; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_scores ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_scores eval_scores_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_scores_delete ON public.eval_scores FOR DELETE TO authenticated USING ((((ext_id IS NULL) AND (member_id = public.get_my_staff_id()) AND public.eval_can_score(participant_id)) OR ((member_id IS NULL) AND (ext_id IS NOT NULL) AND public.eval_can_enter_ext(participant_id))));


--
-- Name: eval_scores eval_scores_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_scores_insert ON public.eval_scores FOR INSERT TO authenticated WITH CHECK ((((ext_id IS NULL) AND (member_id = public.get_my_staff_id()) AND public.eval_can_score(participant_id)) OR ((member_id IS NULL) AND (ext_id IS NOT NULL) AND public.eval_can_enter_ext(participant_id))));


--
-- Name: eval_scores eval_scores_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_scores_read ON public.eval_scores FOR SELECT TO authenticated USING ((((member_id IS NOT NULL) AND (member_id = public.get_my_staff_id())) OR public.eval_can_lead(public.eval_campaign_of(participant_id)) OR public.eval_is_secretary(public.eval_campaign_of(participant_id)) OR public.eval_submitted_mine(participant_id)));


--
-- Name: eval_scores eval_scores_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_scores_update ON public.eval_scores FOR UPDATE TO authenticated USING ((((ext_id IS NULL) AND (member_id = public.get_my_staff_id()) AND public.eval_can_score(participant_id)) OR ((member_id IS NULL) AND (ext_id IS NOT NULL) AND public.eval_can_enter_ext(participant_id)))) WITH CHECK ((((ext_id IS NULL) AND (member_id = public.get_my_staff_id()) AND public.eval_can_score(participant_id)) OR ((member_id IS NULL) AND (ext_id IS NOT NULL) AND public.eval_can_enter_ext(participant_id))));


--
-- Name: eval_support; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_support ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_support eval_support_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_support_read ON public.eval_support FOR SELECT TO authenticated USING ((public.eval_can_see_campaign(public.eval_campaign_of(participant_id)) OR public.eval_is_mine(participant_id) OR (mentor_id = public.get_my_staff_id())));


--
-- Name: eval_support eval_support_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_support_write ON public.eval_support TO authenticated USING (public.eval_can_lead(public.eval_campaign_of(participant_id))) WITH CHECK (public.eval_can_lead(public.eval_campaign_of(participant_id)));


--
-- Name: eval_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.eval_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: eval_templates eval_templates_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_templates_read ON public.eval_templates FOR SELECT TO authenticated USING (true);


--
-- Name: eval_templates eval_templates_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eval_templates_write ON public.eval_templates TO authenticated USING (public.eval_is_manager()) WITH CHECK (public.eval_is_manager());


--
-- Name: site_events events_editor_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY events_editor_all ON public.site_events USING (public.is_site_editor()) WITH CHECK (public.is_site_editor());


--
-- Name: site_events events_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY events_public_read ON public.site_events FOR SELECT USING (true);


--
-- Name: eplr_external_members ext_members_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ext_members_read ON public.eplr_external_members FOR SELECT TO authenticated USING (true);


--
-- Name: eplr_external_members ext_members_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ext_members_write ON public.eplr_external_members TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'class_teacher'::public.user_role])) OR (staff_profiles.is_coordinator = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'class_teacher'::public.user_role])) OR (staff_profiles.is_coordinator = true))))));


--
-- Name: facility_issue_events facility_events_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY facility_events_read ON public.facility_issue_events FOR SELECT TO authenticated USING (true);


--
-- Name: facility_issue_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.facility_issue_events ENABLE ROW LEVEL SECURITY;

--
-- Name: facility_issues; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.facility_issues ENABLE ROW LEVEL SECURITY;

--
-- Name: facility_issues facility_issues_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY facility_issues_delete ON public.facility_issues FOR DELETE TO authenticated USING ((((reporter_id = public.get_my_staff_id()) AND (status = 'new'::text)) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text]))));


--
-- Name: facility_issues facility_issues_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY facility_issues_insert ON public.facility_issues FOR INSERT TO authenticated WITH CHECK ((reporter_id = public.get_my_staff_id()));


--
-- Name: facility_issues facility_issues_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY facility_issues_read ON public.facility_issues FOR SELECT TO authenticated USING (true);


--
-- Name: facility_issues facility_issues_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY facility_issues_update ON public.facility_issues FOR UPDATE TO authenticated USING ((((reporter_id = public.get_my_staff_id()) AND (status = 'new'::text)) OR public.facility_is_handler())) WITH CHECK ((((reporter_id = public.get_my_staff_id()) AND (status = 'new'::text)) OR public.facility_is_handler()));


--
-- Name: gallery_albums; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gallery_albums ENABLE ROW LEVEL SECURITY;

--
-- Name: gallery_photos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gallery_photos ENABLE ROW LEVEL SECURITY;

--
-- Name: student_guardians guardians_edit_dossier; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY guardians_edit_dossier ON public.student_guardians TO authenticated USING (public.can_edit_student_guardians(student_id)) WITH CHECK (public.can_edit_student_guardians(student_id));


--
-- Name: student_guardians guardians_insert_intake; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY guardians_insert_intake ON public.student_guardians FOR INSERT WITH CHECK ((public.get_my_role() = 'secretary'::public.user_role));


--
-- Name: student_guardians guardians_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY guardians_read ON public.student_guardians FOR SELECT TO authenticated USING (true);


--
-- Name: student_guardians guardians_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY guardians_write ON public.student_guardians TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'class_teacher'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'class_teacher'::public.user_role]))))));


--
-- Name: impersonation_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.impersonation_log ENABLE ROW LEVEL SECURITY;

--
-- Name: impersonation_log impersonation_log admin read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "impersonation_log admin read" ON public.impersonation_log FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = 'admin'::public.user_role)))));


--
-- Name: incident_cases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.incident_cases ENABLE ROW LEVEL SECURITY;

--
-- Name: incident_cases incident_cases_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_cases_delete ON public.incident_cases FOR DELETE TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: incident_cases incident_cases_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_cases_insert ON public.incident_cases FOR INSERT TO authenticated WITH CHECK (((public.incident_is_council() OR public.incident_is_class_teacher()) AND (reported_by = public.get_my_staff_id())));


--
-- Name: incident_cases incident_cases_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_cases_read ON public.incident_cases FOR SELECT TO authenticated USING (((reported_by = public.get_my_staff_id()) OR public.incident_can_see(id)));


--
-- Name: incident_cases incident_cases_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_cases_update ON public.incident_cases FOR UPDATE TO authenticated USING ((public.incident_is_council() OR ((reported_by = public.get_my_staff_id()) AND (status = 'new'::text)))) WITH CHECK ((public.incident_is_council() OR ((reported_by = public.get_my_staff_id()) AND (status = 'new'::text))));


--
-- Name: incident_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.incident_events ENABLE ROW LEVEL SECURITY;

--
-- Name: incident_events incident_events_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_events_delete ON public.incident_events FOR DELETE TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: incident_events incident_events_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_events_insert ON public.incident_events FOR INSERT TO authenticated WITH CHECK (((staff_id = public.get_my_staff_id()) AND public.incident_can_see(case_id) AND (public.incident_is_council() OR (kind = ANY (ARRAY['note'::text, 'measure'::text, 'parent'::text])))));


--
-- Name: incident_events incident_events_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_events_read ON public.incident_events FOR SELECT TO authenticated USING (public.incident_can_see(case_id));


--
-- Name: incident_participants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.incident_participants ENABLE ROW LEVEL SECURITY;

--
-- Name: incident_participants incident_participants_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_participants_read ON public.incident_participants FOR SELECT TO authenticated USING (public.incident_can_see(case_id));


--
-- Name: incident_participants incident_participants_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incident_participants_write ON public.incident_participants TO authenticated USING ((public.incident_is_council() OR (EXISTS ( SELECT 1
   FROM public.incident_cases c
  WHERE ((c.id = incident_participants.case_id) AND (c.reported_by = public.get_my_staff_id()) AND (c.status = 'new'::text)))))) WITH CHECK ((public.incident_is_council() OR (EXISTS ( SELECT 1
   FROM public.incident_cases c
  WHERE ((c.id = incident_participants.case_id) AND (c.reported_by = public.get_my_staff_id()) AND (c.status = 'new'::text))))));


--
-- Name: job_subscribers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_subscribers ENABLE ROW LEVEL SECURITY;

--
-- Name: job_subscribers job_subscribers_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY job_subscribers_delete ON public.job_subscribers FOR DELETE USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: job_subscribers job_subscribers_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY job_subscribers_insert ON public.job_subscribers FOR INSERT WITH CHECK (true);


--
-- Name: job_subscribers job_subscribers_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY job_subscribers_read ON public.job_subscribers FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])));


--
-- Name: substitution_kt_parts kt_parts_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY kt_parts_read ON public.substitution_kt_parts FOR SELECT TO authenticated USING (true);


--
-- Name: substitution_kt_parts kt_parts_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY kt_parts_write ON public.substitution_kt_parts TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])));


--
-- Name: lecturer_declarations lecdecl_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecdecl_read ON public.lecturer_declarations FOR SELECT TO authenticated USING (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))));


--
-- Name: lecturer_declarations lecdecl_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecdecl_write ON public.lecturer_declarations TO authenticated USING (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))))) WITH CHECK (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))));


--
-- Name: lecturer_checks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lecturer_checks ENABLE ROW LEVEL SECURITY;

--
-- Name: lecturer_checks lecturer_checks read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "lecturer_checks read" ON public.lecturer_checks FOR SELECT USING (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))));


--
-- Name: lecturer_checks lecturer_checks write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "lecturer_checks write" ON public.lecturer_checks USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: lecturer_declarations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lecturer_declarations ENABLE ROW LEVEL SECURITY;

--
-- Name: lecturer_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lecturer_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: lecturer_orders lecturer_orders_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecturer_orders_read ON public.lecturer_orders FOR SELECT TO authenticated USING (true);


--
-- Name: lecturer_orders lecturer_orders_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecturer_orders_write ON public.lecturer_orders TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: lecturer_plans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lecturer_plans ENABLE ROW LEVEL SECURITY;

--
-- Name: lecturer_plans lecturer_plans_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecturer_plans_read ON public.lecturer_plans FOR SELECT TO authenticated USING ((((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])) OR (staff_id = public.get_my_staff_id())));


--
-- Name: lecturer_plans lecturer_plans_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecturer_plans_write ON public.lecturer_plans TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: lecturer_rates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lecturer_rates ENABLE ROW LEVEL SECURITY;

--
-- Name: lecturer_rates lecturer_rates_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecturer_rates_read ON public.lecturer_rates FOR SELECT TO authenticated USING (true);


--
-- Name: lecturer_rates lecturer_rates_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecturer_rates_write ON public.lecturer_rates TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])));


--
-- Name: lecturer_slots lecturer_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecturer_read ON public.lecturer_slots FOR SELECT TO authenticated USING (true);


--
-- Name: lecturer_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lecturer_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: lecturer_slots lecturer_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lecturer_write ON public.lecturer_slots TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))));


--
-- Name: lesson_bank_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lesson_bank_items ENABLE ROW LEVEL SECURITY;

--
-- Name: lesson_bank_items lesson_bank_items_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lesson_bank_items_delete ON public.lesson_bank_items FOR DELETE TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.lesson_bank_owners o
  WHERE ((o.item_id = lesson_bank_items.id) AND (o.staff_id = public.get_my_staff_id())))) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: lesson_bank_items lesson_bank_items_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lesson_bank_items_read ON public.lesson_bank_items FOR SELECT TO authenticated USING (public.lesson_bank_can_use());


--
-- Name: lesson_bank_items lesson_bank_items_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lesson_bank_items_update ON public.lesson_bank_items FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.lesson_bank_owners o
  WHERE ((o.item_id = lesson_bank_items.id) AND (o.staff_id = public.get_my_staff_id()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.lesson_bank_owners o
  WHERE ((o.item_id = lesson_bank_items.id) AND (o.staff_id = public.get_my_staff_id())))));


--
-- Name: lesson_bank_owners; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lesson_bank_owners ENABLE ROW LEVEL SECURITY;

--
-- Name: lesson_bank_owners lesson_bank_owners_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lesson_bank_owners_own ON public.lesson_bank_owners FOR SELECT TO authenticated USING ((staff_id = public.get_my_staff_id()));


--
-- Name: lesson_bank_uses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lesson_bank_uses ENABLE ROW LEVEL SECURITY;

--
-- Name: lesson_bank_uses lesson_bank_uses_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lesson_bank_uses_own ON public.lesson_bank_uses FOR SELECT TO authenticated USING ((staff_id = public.get_my_staff_id()));


--
-- Name: login_email_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.login_email_log ENABLE ROW LEVEL SECURITY;

--
-- Name: login_email_log login_email_log admin read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "login_email_log admin read" ON public.login_email_log FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role]))))));


--
-- Name: material_sources; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.material_sources ENABLE ROW LEVEL SECURITY;

--
-- Name: material_sources material_sources_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY material_sources_read ON public.material_sources FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: material_sources material_sources_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY material_sources_write ON public.material_sources TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: materials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;

--
-- Name: materials materials_change; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY materials_change ON public.materials FOR UPDATE TO authenticated USING (((uploaded_by = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))) WITH CHECK (((uploaded_by = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: materials materials_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY materials_delete ON public.materials FOR DELETE TO authenticated USING (((uploaded_by = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: materials materials_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY materials_insert ON public.materials FOR INSERT TO authenticated WITH CHECK (((uploaded_by = public.get_my_staff_id()) AND ((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text]))));


--
-- Name: materials materials_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY materials_read ON public.materials FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: monthly_absences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.monthly_absences ENABLE ROW LEVEL SECURITY;

--
-- Name: motor_goals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.motor_goals ENABLE ROW LEVEL SECURITY;

--
-- Name: motor_goals motor_goals_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY motor_goals_read ON public.motor_goals FOR SELECT TO authenticated USING (public.dev_can_see_student(student_id));


--
-- Name: motor_goals motor_goals_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY motor_goals_write ON public.motor_goals TO authenticated USING (public.dev_can_see_student(student_id)) WITH CHECK (public.dev_can_see_student(student_id));


--
-- Name: motor_results; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.motor_results ENABLE ROW LEVEL SECURITY;

--
-- Name: motor_results motor_results_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY motor_results_read ON public.motor_results FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.motor_sessions s
  WHERE (s.id = motor_results.session_id))));


--
-- Name: motor_results motor_results_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY motor_results_write ON public.motor_results TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.motor_sessions s
  WHERE ((s.id = motor_results.session_id) AND ((s.assessor_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.motor_sessions s
  WHERE ((s.id = motor_results.session_id) AND ((s.assessor_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))))));


--
-- Name: motor_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.motor_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: motor_sessions motor_sessions_change; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY motor_sessions_change ON public.motor_sessions FOR UPDATE TO authenticated USING (((assessor_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: motor_sessions motor_sessions_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY motor_sessions_delete ON public.motor_sessions FOR DELETE TO authenticated USING (((assessor_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: motor_sessions motor_sessions_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY motor_sessions_insert ON public.motor_sessions FOR INSERT TO authenticated WITH CHECK (((assessor_id = public.get_my_staff_id()) AND public.dev_can_see_student(student_id)));


--
-- Name: motor_sessions motor_sessions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY motor_sessions_read ON public.motor_sessions FOR SELECT TO authenticated USING (public.dev_can_see_student(student_id));


--
-- Name: mtg_attendance; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mtg_attendance ENABLE ROW LEVEL SECURITY;

--
-- Name: mtg_attendance mtg_attendance_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_attendance_read ON public.mtg_attendance FOR SELECT TO authenticated USING (public.mtg_can_read(meeting_id));


--
-- Name: mtg_attendance mtg_attendance_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_attendance_write ON public.mtg_attendance TO authenticated USING (public.mtg_can_edit(meeting_id)) WITH CHECK (public.mtg_can_edit(meeting_id));


--
-- Name: mtg_decisions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mtg_decisions ENABLE ROW LEVEL SECURITY;

--
-- Name: mtg_decisions mtg_decisions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_decisions_read ON public.mtg_decisions FOR SELECT TO authenticated USING (public.mtg_can_read(meeting_id));


--
-- Name: mtg_decisions mtg_decisions_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_decisions_write ON public.mtg_decisions TO authenticated USING (public.mtg_can_edit(meeting_id)) WITH CHECK (public.mtg_can_edit(meeting_id));


--
-- Name: mtg_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mtg_items ENABLE ROW LEVEL SECURITY;

--
-- Name: mtg_items mtg_items_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_items_read ON public.mtg_items FOR SELECT TO authenticated USING (public.mtg_can_read_agenda(meeting_id));


--
-- Name: mtg_items mtg_items_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_items_write ON public.mtg_items TO authenticated USING (public.mtg_can_edit(meeting_id)) WITH CHECK (public.mtg_can_edit(meeting_id));


--
-- Name: mtg_meetings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mtg_meetings ENABLE ROW LEVEL SECURITY;

--
-- Name: mtg_meetings mtg_meetings_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_meetings_delete ON public.mtg_meetings FOR DELETE TO authenticated USING ((public.mtg_is_manager() AND (status <> 'final'::text)));


--
-- Name: mtg_meetings mtg_meetings_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_meetings_insert ON public.mtg_meetings FOR INSERT TO authenticated WITH CHECK (public.mtg_is_manager());


--
-- Name: mtg_meetings mtg_meetings_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_meetings_read ON public.mtg_meetings FOR SELECT TO authenticated USING (((status <> 'held'::text) OR public.mtg_is_manager() OR (created_by = public.get_my_staff_id()) OR (chair_id = public.get_my_staff_id()) OR (secretary_id = public.get_my_staff_id())));


--
-- Name: mtg_meetings mtg_meetings_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mtg_meetings_update ON public.mtg_meetings FOR UPDATE TO authenticated USING ((public.mtg_is_manager() OR (chair_id = public.get_my_staff_id()) OR (secretary_id = public.get_my_staff_id()))) WITH CHECK ((public.mtg_is_manager() OR (chair_id = public.get_my_staff_id()) OR (secretary_id = public.get_my_staff_id())));


--
-- Name: site_news news_editor_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY news_editor_all ON public.site_news USING (public.is_site_editor()) WITH CHECK (public.is_site_editor());


--
-- Name: site_news news_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY news_public_read ON public.site_news FOR SELECT USING (((status = 'published'::text) OR public.is_site_editor()));


--
-- Name: substitution_no_cover no_cover_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY no_cover_read ON public.substitution_no_cover FOR SELECT USING (true);


--
-- Name: substitution_no_cover no_cover_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY no_cover_write ON public.substitution_no_cover USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])));


--
-- Name: nomenclature_items nom_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY nom_read ON public.nomenclature_items FOR SELECT TO authenticated USING (true);


--
-- Name: nomenclature_items nom_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY nom_write ON public.nomenclature_items TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: nomenclature_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.nomenclature_items ENABLE ROW LEVEL SECURITY;

--
-- Name: online_room_posts online_room_hide; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY online_room_hide ON public.online_room_posts FOR UPDATE TO authenticated USING (((author_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))) WITH CHECK (((author_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))));


--
-- Name: online_room_posts online_room_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY online_room_insert ON public.online_room_posts FOR INSERT TO authenticated WITH CHECK (((author_id = public.get_my_staff_id()) AND ((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text]))));


--
-- Name: online_room_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.online_room_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: online_room_messages online_room_msg_mark; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY online_room_msg_mark ON public.online_room_messages FOR UPDATE TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text]))) WITH CHECK (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: online_room_messages online_room_msg_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY online_room_msg_read ON public.online_room_messages FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: online_room_messages online_room_msg_reply; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY online_room_msg_reply ON public.online_room_messages FOR INSERT TO authenticated WITH CHECK (((from_parent = false) AND (author_id = public.get_my_staff_id()) AND ((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text]))));


--
-- Name: online_room_posts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.online_room_posts ENABLE ROW LEVEL SECURITY;

--
-- Name: online_room_posts online_room_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY online_room_read ON public.online_room_posts FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: online_room_visits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.online_room_visits ENABLE ROW LEVEL SECURITY;

--
-- Name: online_room_visits online_room_visits_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY online_room_visits_read ON public.online_room_visits FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: order_drafts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_drafts ENABLE ROW LEVEL SECURITY;

--
-- Name: order_drafts order_drafts_rw; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY order_drafts_rw ON public.order_drafts TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'director'::text, 'zdud'::text, 'zdasd'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'director'::text, 'zdud'::text, 'zdasd'::text, 'secretary'::text])));


--
-- Name: orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

--
-- Name: orders orders_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_read ON public.orders FOR SELECT TO authenticated USING (true);


--
-- Name: orders orders_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_write ON public.orders TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: student_ores ores_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ores_read ON public.student_ores FOR SELECT TO authenticated USING (true);


--
-- Name: student_ores ores_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ores_write ON public.student_ores TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'class_teacher'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'class_teacher'::public.user_role]))))));


--
-- Name: staff_files own delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own delete" ON public.staff_files FOR DELETE USING ((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))));


--
-- Name: staff_folders own folders all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own folders all" ON public.staff_folders USING ((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid())))) WITH CHECK ((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))));


--
-- Name: staff_files own insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own insert" ON public.staff_files FOR INSERT WITH CHECK ((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))));


--
-- Name: staff_files own or shared select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own or shared select" ON public.staff_files FOR SELECT USING (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR (is_shared = true)));


--
-- Name: staff_files own update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own update" ON public.staff_files FOR UPDATE USING ((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))));


--
-- Name: parent_workshop_leaders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.parent_workshop_leaders ENABLE ROW LEVEL SECURITY;

--
-- Name: parent_workshop_setup; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.parent_workshop_setup ENABLE ROW LEVEL SECURITY;

--
-- Name: parent_workshops; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.parent_workshops ENABLE ROW LEVEL SECURITY;

--
-- Name: student_passports passports_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY passports_delete ON public.student_passports FOR DELETE TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: student_passports passports_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY passports_insert ON public.student_passports FOR INSERT TO authenticated WITH CHECK (public.passport_can_edit(student_id));


--
-- Name: student_passports passports_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY passports_read ON public.student_passports FOR SELECT TO authenticated USING (((public.get_my_role())::text <> ALL (ARRAY['secretary'::text, 'support'::text])));


--
-- Name: student_passports passports_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY passports_update ON public.student_passports FOR UPDATE TO authenticated USING (public.passport_can_edit(student_id)) WITH CHECK (public.passport_can_edit(student_id));


--
-- Name: pecs_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pecs_items ENABLE ROW LEVEL SECURITY;

--
-- Name: pecs_items pecs_items_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_items_delete ON public.pecs_items FOR DELETE TO authenticated USING (public.works_with_student(student_id));


--
-- Name: pecs_items pecs_items_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_items_insert ON public.pecs_items FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_items pecs_items_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_items_read ON public.pecs_items FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: pecs_items pecs_items_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_items_update ON public.pecs_items FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_phase_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pecs_phase_log ENABLE ROW LEVEL SECURITY;

--
-- Name: pecs_phase_log pecs_phase_log_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_phase_log_insert ON public.pecs_phase_log FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_phase_log pecs_phase_log_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_phase_log_read ON public.pecs_phase_log FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: pecs_phase_log pecs_phase_log_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_phase_log_update ON public.pecs_phase_log FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_preferences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pecs_preferences ENABLE ROW LEVEL SECURITY;

--
-- Name: pecs_preferences pecs_preferences_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_preferences_delete ON public.pecs_preferences FOR DELETE TO authenticated USING (public.works_with_student(student_id));


--
-- Name: pecs_preferences pecs_preferences_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_preferences_insert ON public.pecs_preferences FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_preferences pecs_preferences_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_preferences_read ON public.pecs_preferences FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: pecs_preferences pecs_preferences_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_preferences_update ON public.pecs_preferences FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pecs_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: pecs_profiles pecs_profiles_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_profiles_delete ON public.pecs_profiles FOR DELETE TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: pecs_profiles pecs_profiles_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_profiles_insert ON public.pecs_profiles FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_profiles pecs_profiles_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_profiles_read ON public.pecs_profiles FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: pecs_profiles pecs_profiles_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_profiles_update ON public.pecs_profiles FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pecs_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: pecs_sessions pecs_sessions_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_sessions_delete ON public.pecs_sessions FOR DELETE TO authenticated USING ((public.works_with_student(student_id) AND ((staff_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))));


--
-- Name: pecs_sessions pecs_sessions_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_sessions_insert ON public.pecs_sessions FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_sessions pecs_sessions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_sessions_read ON public.pecs_sessions FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: pecs_sessions pecs_sessions_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_sessions_update ON public.pecs_sessions FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_trials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pecs_trials ENABLE ROW LEVEL SECURITY;

--
-- Name: pecs_trials pecs_trials_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_trials_delete ON public.pecs_trials FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.pecs_sessions s
  WHERE ((s.id = pecs_trials.session_id) AND ((s.staff_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))))));


--
-- Name: pecs_trials pecs_trials_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_trials_insert ON public.pecs_trials FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: pecs_trials pecs_trials_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_trials_read ON public.pecs_trials FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: pecs_trials pecs_trials_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pecs_trials_update ON public.pecs_trials FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: gallery_photos photos_editor_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY photos_editor_all ON public.gallery_photos USING (public.is_site_editor()) WITH CHECK (public.is_site_editor());


--
-- Name: gallery_photos photos_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY photos_public_read ON public.gallery_photos FOR SELECT USING (true);


--
-- Name: portfolio_post_classes portfolio_classes_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_classes_read ON public.portfolio_post_classes FOR SELECT TO authenticated USING (true);


--
-- Name: portfolio_post_classes portfolio_classes_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_classes_write ON public.portfolio_post_classes TO authenticated USING (public.portfolio_can_edit(post_id)) WITH CHECK (public.portfolio_can_edit(post_id));


--
-- Name: portfolio_dates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolio_dates ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolio_dates portfolio_dates_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_dates_read ON public.portfolio_dates FOR SELECT TO authenticated USING (public.portfolio_can_see(post_id));


--
-- Name: portfolio_dates portfolio_dates_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_dates_write ON public.portfolio_dates TO authenticated USING (public.portfolio_can_edit(post_id)) WITH CHECK (public.portfolio_can_edit(post_id));


--
-- Name: portfolio_post_groups portfolio_groups_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_groups_read ON public.portfolio_post_groups FOR SELECT TO authenticated USING (true);


--
-- Name: portfolio_post_groups portfolio_groups_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_groups_write ON public.portfolio_post_groups TO authenticated USING (public.portfolio_can_edit(post_id)) WITH CHECK (public.portfolio_can_edit(post_id));


--
-- Name: portfolio_media; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolio_media ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolio_media portfolio_media_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_media_read ON public.portfolio_media FOR SELECT TO authenticated USING (true);


--
-- Name: portfolio_media portfolio_media_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_media_write ON public.portfolio_media TO authenticated USING (public.portfolio_can_edit(post_id)) WITH CHECK (public.portfolio_can_edit(post_id));


--
-- Name: portfolio_post_classes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolio_post_classes ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolio_post_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolio_post_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolio_post_staff; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolio_post_staff ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolio_posts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolio_posts ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolio_posts portfolio_posts_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_posts_delete ON public.portfolio_posts FOR DELETE TO authenticated USING (((author_id = public.get_my_staff_id()) OR (public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))));


--
-- Name: portfolio_posts portfolio_posts_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_posts_insert ON public.portfolio_posts FOR INSERT TO authenticated WITH CHECK ((author_id = public.get_my_staff_id()));


--
-- Name: portfolio_posts portfolio_posts_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_posts_read ON public.portfolio_posts FOR SELECT TO authenticated USING (true);


--
-- Name: portfolio_posts portfolio_posts_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_posts_update ON public.portfolio_posts FOR UPDATE TO authenticated USING (public.portfolio_can_edit(id)) WITH CHECK (true);


--
-- Name: portfolio_post_staff portfolio_staff_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_staff_read ON public.portfolio_post_staff FOR SELECT TO authenticated USING (true);


--
-- Name: portfolio_post_staff portfolio_staff_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY portfolio_staff_write ON public.portfolio_post_staff TO authenticated USING (public.portfolio_can_edit(post_id)) WITH CHECK (public.portfolio_can_edit(post_id));


--
-- Name: pp_eval_links; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pp_eval_links ENABLE ROW LEVEL SECURITY;

--
-- Name: pp_eval_links pp_eval_links_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_eval_links_delete ON public.pp_eval_links FOR DELETE TO authenticated USING ((public.eval_is_mine(participant_id) AND public.eval_can_upload(participant_id)));


--
-- Name: pp_eval_links pp_eval_links_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_eval_links_insert ON public.pp_eval_links FOR INSERT TO authenticated WITH CHECK ((public.eval_is_mine(participant_id) AND public.eval_can_upload(participant_id) AND (EXISTS ( SELECT 1
   FROM public.pp_items i
  WHERE ((i.id = pp_eval_links.item_id) AND (i.staff_id = public.get_my_staff_id()))))));


--
-- Name: pp_eval_links pp_eval_links_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_eval_links_read ON public.pp_eval_links FOR SELECT TO authenticated USING ((public.eval_is_mine(participant_id) OR public.pp_eval_viewer(public.eval_campaign_of(participant_id))));


--
-- Name: pp_eval_links pp_eval_links_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_eval_links_update ON public.pp_eval_links FOR UPDATE TO authenticated USING ((public.eval_is_mine(participant_id) AND public.eval_can_upload(participant_id))) WITH CHECK ((public.eval_is_mine(participant_id) AND public.eval_can_upload(participant_id)));


--
-- Name: pp_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pp_files ENABLE ROW LEVEL SECURITY;

--
-- Name: pp_files pp_files_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_files_delete ON public.pp_files FOR DELETE TO authenticated USING (public.pp_owns_item(item_id));


--
-- Name: pp_files pp_files_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_files_insert ON public.pp_files FOR INSERT TO authenticated WITH CHECK (public.pp_owns_item(item_id));


--
-- Name: pp_files pp_files_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_files_read ON public.pp_files FOR SELECT TO authenticated USING (((staff_id = public.get_my_staff_id()) OR public.pp_can_see_item(item_id)));


--
-- Name: pp_goals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pp_goals ENABLE ROW LEVEL SECURITY;

--
-- Name: pp_goals pp_goals_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_goals_read ON public.pp_goals FOR SELECT TO authenticated USING (((staff_id = public.get_my_staff_id()) OR public.pp_is_manager() OR public.pp_commission_sees(staff_id)));


--
-- Name: pp_goals pp_goals_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_goals_write ON public.pp_goals TO authenticated USING ((staff_id = public.get_my_staff_id())) WITH CHECK ((staff_id = public.get_my_staff_id()));


--
-- Name: pp_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pp_items ENABLE ROW LEVEL SECURITY;

--
-- Name: pp_items pp_items_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_items_delete ON public.pp_items FOR DELETE TO authenticated USING (((staff_id = public.get_my_staff_id()) OR public.pp_is_manager()));


--
-- Name: pp_items pp_items_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_items_insert ON public.pp_items FOR INSERT TO authenticated WITH CHECK (((created_by = public.get_my_staff_id()) AND ((staff_id = public.get_my_staff_id()) OR public.pp_is_manager())));


--
-- Name: pp_items pp_items_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_items_read ON public.pp_items FOR SELECT TO authenticated USING (((staff_id = public.get_my_staff_id()) OR (created_by = public.get_my_staff_id()) OR public.pp_can_see_item(id)));


--
-- Name: pp_items pp_items_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_items_update ON public.pp_items FOR UPDATE TO authenticated USING (((staff_id = public.get_my_staff_id()) OR public.pp_is_manager())) WITH CHECK (((staff_id = public.get_my_staff_id()) OR public.pp_is_manager()));


--
-- Name: pp_profile; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pp_profile ENABLE ROW LEVEL SECURITY;

--
-- Name: pp_profile pp_profile_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_profile_read ON public.pp_profile FOR SELECT TO authenticated USING (((staff_id = public.get_my_staff_id()) OR (visibility = 'colleagues'::text) OR ((visibility = 'managers'::text) AND public.pp_is_manager()) OR public.pp_commission_sees(staff_id)));


--
-- Name: pp_profile pp_profile_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_profile_write ON public.pp_profile TO authenticated USING (((staff_id = public.get_my_staff_id()) OR public.pp_is_manager())) WITH CHECK (((staff_id = public.get_my_staff_id()) OR public.pp_is_manager()));


--
-- Name: pp_trainings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pp_trainings ENABLE ROW LEVEL SECURITY;

--
-- Name: pp_trainings pp_trainings_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_trainings_read ON public.pp_trainings FOR SELECT TO authenticated USING (true);


--
-- Name: pp_trainings pp_trainings_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pp_trainings_write ON public.pp_trainings TO authenticated USING (public.pp_is_manager()) WITH CHECK (public.pp_is_manager());


--
-- Name: procurement_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.procurement_files ENABLE ROW LEVEL SECURITY;

--
-- Name: procurement_files procurement_files_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY procurement_files_read ON public.procurement_files FOR SELECT TO authenticated USING (true);


--
-- Name: procurement_files procurement_files_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY procurement_files_write ON public.procurement_files TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: procurements; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.procurements ENABLE ROW LEVEL SECURITY;

--
-- Name: procurements procurements_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY procurements_read ON public.procurements FOR SELECT TO authenticated USING (true);


--
-- Name: procurements procurements_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY procurements_write ON public.procurements TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: parent_workshop_leaders pw_leaders_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pw_leaders_read ON public.parent_workshop_leaders FOR SELECT TO authenticated USING (true);


--
-- Name: parent_workshop_leaders pw_leaders_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pw_leaders_write ON public.parent_workshop_leaders TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])));


--
-- Name: parent_workshops pw_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pw_read ON public.parent_workshops FOR SELECT TO authenticated USING (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))));


--
-- Name: parent_workshop_setup pw_setup_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pw_setup_read ON public.parent_workshop_setup FOR SELECT TO authenticated USING (true);


--
-- Name: parent_workshop_setup pw_setup_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pw_setup_write ON public.parent_workshop_setup TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])));


--
-- Name: parent_workshops pw_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pw_write ON public.parent_workshops TO authenticated USING (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])))) WITH CHECK (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))));


--
-- Name: announcement_reads reads_delete_mgmt; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reads_delete_mgmt ON public.announcement_reads FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles p
  WHERE ((p.user_id = auth.uid()) AND (p.role = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: announcement_reads reads_insert_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reads_insert_own ON public.announcement_reads FOR INSERT TO authenticated WITH CHECK ((user_id = auth.uid()));


--
-- Name: announcement_reads reads_select_own_or_mgmt; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reads_select_own_or_mgmt ON public.announcement_reads FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles p
  WHERE ((p.user_id = auth.uid()) AND (p.role = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role])))))));


--
-- Name: recurring_task_completions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.recurring_task_completions ENABLE ROW LEVEL SECURITY;

--
-- Name: recurring_tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.recurring_tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: remelka_assessments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.remelka_assessments ENABLE ROW LEVEL SECURITY;

--
-- Name: remelka_assessments remelka_assessments_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_assessments_delete ON public.remelka_assessments FOR DELETE TO authenticated USING ((public.works_with_student(student_id) AND ((staff_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))));


--
-- Name: remelka_assessments remelka_assessments_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_assessments_insert ON public.remelka_assessments FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_assessments remelka_assessments_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_assessments_read ON public.remelka_assessments FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_assessments remelka_assessments_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_assessments_update ON public.remelka_assessments FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_goals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.remelka_goals ENABLE ROW LEVEL SECURITY;

--
-- Name: remelka_goals remelka_goals_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_goals_delete ON public.remelka_goals FOR DELETE TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_goals remelka_goals_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_goals_insert ON public.remelka_goals FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_goals remelka_goals_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_goals_read ON public.remelka_goals FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_goals remelka_goals_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_goals_update ON public.remelka_goals FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.remelka_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: remelka_profiles remelka_profiles_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_profiles_delete ON public.remelka_profiles FOR DELETE TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: remelka_profiles remelka_profiles_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_profiles_insert ON public.remelka_profiles FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_profiles remelka_profiles_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_profiles_read ON public.remelka_profiles FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_profiles remelka_profiles_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_profiles_update ON public.remelka_profiles FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_results; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.remelka_results ENABLE ROW LEVEL SECURITY;

--
-- Name: remelka_results remelka_results_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_results_delete ON public.remelka_results FOR DELETE TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_results remelka_results_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_results_insert ON public.remelka_results FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_results remelka_results_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_results_read ON public.remelka_results FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_results remelka_results_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_results_update ON public.remelka_results FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_session_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.remelka_session_items ENABLE ROW LEVEL SECURITY;

--
-- Name: remelka_session_items remelka_session_items_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_session_items_delete ON public.remelka_session_items FOR DELETE TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_session_items remelka_session_items_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_session_items_insert ON public.remelka_session_items FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_session_items remelka_session_items_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_session_items_read ON public.remelka_session_items FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_session_items remelka_session_items_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_session_items_update ON public.remelka_session_items FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.remelka_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: remelka_sessions remelka_sessions_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_sessions_delete ON public.remelka_sessions FOR DELETE TO authenticated USING ((public.works_with_student(student_id) AND ((staff_id = public.get_my_staff_id()) OR ((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])))));


--
-- Name: remelka_sessions remelka_sessions_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_sessions_insert ON public.remelka_sessions FOR INSERT TO authenticated WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_sessions remelka_sessions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_sessions_read ON public.remelka_sessions FOR SELECT TO authenticated USING (public.works_with_student(student_id));


--
-- Name: remelka_sessions remelka_sessions_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_sessions_update ON public.remelka_sessions FOR UPDATE TO authenticated USING (public.works_with_student(student_id)) WITH CHECK (public.works_with_student(student_id));


--
-- Name: remelka_skills; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.remelka_skills ENABLE ROW LEVEL SECURITY;

--
-- Name: remelka_skills remelka_skills_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_skills_read ON public.remelka_skills FOR SELECT TO authenticated USING (true);


--
-- Name: remelka_skills remelka_skills_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY remelka_skills_write ON public.remelka_skills TO authenticated USING ((((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.id = public.get_my_staff_id()) AND staff_profiles.is_coordinator))))) WITH CHECK ((((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.id = public.get_my_staff_id()) AND staff_profiles.is_coordinator)))));


--
-- Name: recurring_tasks rt_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rt_read ON public.recurring_tasks FOR SELECT USING (true);


--
-- Name: recurring_tasks rt_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rt_write ON public.recurring_tasks USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role])));


--
-- Name: recurring_task_completions rtc_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rtc_read ON public.recurring_task_completions FOR SELECT USING (true);


--
-- Name: recurring_task_completions rtc_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rtc_write ON public.recurring_task_completions USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role])));


--
-- Name: ruo_change_details; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ruo_change_details ENABLE ROW LEVEL SECURITY;

--
-- Name: ruo_change_details ruo_change_details_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ruo_change_details_all ON public.ruo_change_details TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: ruo_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ruo_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: ruo_snapshots ruo_snapshots_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ruo_snapshots_all ON public.ruo_snapshots TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: class_schedules sched_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sched_read ON public.class_schedules FOR SELECT TO authenticated USING (true);


--
-- Name: eplr_schedules sched_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sched_read ON public.eplr_schedules FOR SELECT TO authenticated USING (true);


--
-- Name: class_schedules sched_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sched_write ON public.class_schedules TO authenticated USING (true) WITH CHECK (true);


--
-- Name: eplr_schedules sched_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sched_write ON public.eplr_schedules TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (staff_profiles.is_coordinator = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (staff_profiles.is_coordinator = true))))));


--
-- Name: schedule_locks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_locks ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_locks schedule_locks_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY schedule_locks_read ON public.schedule_locks FOR SELECT TO authenticated USING (true);


--
-- Name: schedule_locks schedule_locks_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY schedule_locks_write ON public.schedule_locks TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: schedule_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: school_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.school_files ENABLE ROW LEVEL SECURITY;

--
-- Name: school_files school_files_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY school_files_read ON public.school_files FOR SELECT TO authenticated USING (true);


--
-- Name: school_files school_files_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY school_files_write ON public.school_files TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: school_year_ends; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.school_year_ends ENABLE ROW LEVEL SECURITY;

--
-- Name: school_year_ends school_year_ends_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY school_year_ends_read ON public.school_year_ends FOR SELECT TO authenticated USING (true);


--
-- Name: school_year_ends school_year_ends_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY school_year_ends_write ON public.school_year_ends TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: sending_schools; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sending_schools ENABLE ROW LEVEL SECURITY;

--
-- Name: sending_schools sending_schools_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sending_schools_read ON public.sending_schools FOR SELECT TO authenticated USING (true);


--
-- Name: sending_schools sending_schools_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sending_schools_write ON public.sending_schools TO authenticated USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role])));


--
-- Name: site_settings settings_editor_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY settings_editor_all ON public.site_settings USING (public.is_site_editor()) WITH CHECK (public.is_site_editor());


--
-- Name: site_settings settings_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY settings_public_read ON public.site_settings FOR SELECT USING (true);


--
-- Name: site_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: site_audit site_audit_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY site_audit_read ON public.site_audit FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: site_documents site_docs_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY site_docs_read ON public.site_documents FOR SELECT USING (true);


--
-- Name: site_documents site_docs_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY site_docs_write ON public.site_documents TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: site_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: site_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_events ENABLE ROW LEVEL SECURITY;

--
-- Name: site_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: site_jobs site_jobs_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY site_jobs_read ON public.site_jobs FOR SELECT USING (true);


--
-- Name: site_jobs site_jobs_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY site_jobs_write ON public.site_jobs USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])));


--
-- Name: site_news; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_news ENABLE ROW LEVEL SECURITY;

--
-- Name: site_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: site_team; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.site_team ENABLE ROW LEVEL SECURITY;

--
-- Name: site_team site_team_edit; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY site_team_edit ON public.site_team USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role])));


--
-- Name: site_team site_team_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY site_team_read ON public.site_team FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: eplr_schedule_slots slots_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY slots_read ON public.eplr_schedule_slots FOR SELECT TO authenticated USING (true);


--
-- Name: schedule_slots slots_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY slots_read ON public.schedule_slots FOR SELECT TO authenticated USING (true);


--
-- Name: eplr_schedule_slots slots_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY slots_write ON public.eplr_schedule_slots TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (staff_profiles.is_coordinator = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND ((staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (staff_profiles.is_coordinator = true))))));


--
-- Name: schedule_slots slots_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY slots_write ON public.schedule_slots USING (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role]))))))) WITH CHECK (((staff_id IN ( SELECT staff_profiles.id
   FROM public.staff_profiles
  WHERE (staff_profiles.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])))))));


--
-- Name: staff_profiles staff_admin_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY staff_admin_all ON public.staff_profiles USING ((public.get_my_role() = 'admin'::public.user_role));


--
-- Name: staff_birthdays; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_birthdays ENABLE ROW LEVEL SECURITY;

--
-- Name: staff_birthdays staff_birthdays_mgmt; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY staff_birthdays_mgmt ON public.staff_birthdays TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])));


--
-- Name: staff_profiles staff_coordinator; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY staff_coordinator ON public.staff_profiles FOR SELECT TO authenticated USING (public.is_coordinator());


--
-- Name: staff_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_files ENABLE ROW LEVEL SECURITY;

--
-- Name: staff_folders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_folders ENABLE ROW LEVEL SECURITY;

--
-- Name: staff_namedays; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_namedays ENABLE ROW LEVEL SECURITY;

--
-- Name: staff_namedays staff_namedays_mgmt; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY staff_namedays_mgmt ON public.staff_namedays TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])));


--
-- Name: staff_profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: staff_profiles staff_read_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY staff_read_all ON public.staff_profiles FOR SELECT USING (true);


--
-- Name: staff_profiles staff_self_link; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY staff_self_link ON public.staff_profiles FOR UPDATE USING (true) WITH CHECK (true);


--
-- Name: staff_profiles staff_self_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY staff_self_update ON public.staff_profiles FOR UPDATE USING ((user_id = auth.uid()));


--
-- Name: student_absences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_absences ENABLE ROW LEVEL SECURITY;

--
-- Name: student_absences student_absences_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY student_absences_read ON public.student_absences FOR SELECT TO authenticated USING ((public.works_with_student(student_id) OR public.can_mark_student_absence(student_id)));


--
-- Name: student_absences student_absences_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY student_absences_write ON public.student_absences TO authenticated USING (public.can_mark_student_absence(student_id)) WITH CHECK (public.can_mark_student_absence(student_id));


--
-- Name: student_attachments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_attachments ENABLE ROW LEVEL SECURITY;

--
-- Name: student_class_moves; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_class_moves ENABLE ROW LEVEL SECURITY;

--
-- Name: student_declarations student_decl_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY student_decl_read ON public.student_declarations FOR SELECT TO authenticated USING (true);


--
-- Name: student_declarations student_decl_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY student_decl_write ON public.student_declarations TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role, 'class_teacher'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role, 'class_teacher'::public.user_role]))))));


--
-- Name: student_declarations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_declarations ENABLE ROW LEVEL SECURITY;

--
-- Name: student_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: student_documents student_documents_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY student_documents_read ON public.student_documents FOR SELECT TO authenticated USING (true);


--
-- Name: student_documents student_documents_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY student_documents_write ON public.student_documents TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM ((public.student_enrollments se
     JOIN public.class_teacher_assignments cta ON (((cta.class_id = se.class_id) AND (cta.academic_year_id = se.academic_year_id))))
     JOIN public.staff_profiles sp ON ((sp.id = cta.staff_id)))
  WHERE ((se.student_id = student_documents.student_id) AND (sp.user_id = auth.uid())))))) WITH CHECK (((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM ((public.student_enrollments se
     JOIN public.class_teacher_assignments cta ON (((cta.class_id = se.class_id) AND (cta.academic_year_id = se.academic_year_id))))
     JOIN public.staff_profiles sp ON ((sp.id = cta.staff_id)))
  WHERE ((se.student_id = student_documents.student_id) AND (sp.user_id = auth.uid()))))));


--
-- Name: student_drive_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_drive_files ENABLE ROW LEVEL SECURITY;

--
-- Name: student_enrollments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_enrollments ENABLE ROW LEVEL SECURITY;

--
-- Name: student_guardians; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_guardians ENABLE ROW LEVEL SECURITY;

--
-- Name: student_ores; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_ores ENABLE ROW LEVEL SECURITY;

--
-- Name: student_ores student_ores_close; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY student_ores_close ON public.student_ores FOR UPDATE TO authenticated USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: student_passports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_passports ENABLE ROW LEVEL SECURITY;

--
-- Name: student_surveys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.student_surveys ENABLE ROW LEVEL SECURITY;

--
-- Name: students; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;

--
-- Name: students students_admin_director_zdud; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_admin_director_zdud ON public.students FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'director'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: students students_class_teacher; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_class_teacher ON public.students FOR SELECT USING (((public.get_my_role() = 'class_teacher'::public.user_role) AND (EXISTS ( SELECT 1
   FROM ((public.student_enrollments se
     JOIN public.classes c ON ((c.id = se.class_id)))
     JOIN public.eplr_teams et ON ((et.student_id = students.id)))
  WHERE ((et.class_teacher_id = public.get_my_staff_id()) AND (se.student_id = students.id))))));


--
-- Name: students students_coordinator; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_coordinator ON public.students FOR SELECT TO authenticated USING (public.is_coordinator());


--
-- Name: students students_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_insert ON public.students FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: students students_insert_intake; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_insert_intake ON public.students FOR INSERT WITH CHECK ((public.get_my_role() = ANY (ARRAY['secretary'::public.user_role, 'director'::public.user_role])));


--
-- Name: students students_psychologist; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_psychologist ON public.students FOR SELECT USING (((public.get_my_role() = 'psychologist'::public.user_role) AND (EXISTS ( SELECT 1
   FROM public.eplr_teams
  WHERE ((eplr_teams.student_id = students.id) AND (eplr_teams.psychologist_id = public.get_my_staff_id()))))));


--
-- Name: students students_read_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_read_all ON public.students FOR SELECT TO authenticated USING (true);


--
-- Name: students students_rehabilitator; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_rehabilitator ON public.students FOR SELECT USING (((public.get_my_role() = 'rehabilitator'::public.user_role) AND (EXISTS ( SELECT 1
   FROM public.eplr_teams
  WHERE ((eplr_teams.student_id = students.id) AND (eplr_teams.rehabilitator_id = public.get_my_staff_id()))))));


--
-- Name: students students_speech_therapist; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_speech_therapist ON public.students FOR SELECT USING (((public.get_my_role() = 'speech_therapist'::public.user_role) AND (EXISTS ( SELECT 1
   FROM public.eplr_teams
  WHERE ((eplr_teams.student_id = students.id) AND (eplr_teams.speech_therapist_id = public.get_my_staff_id()))))));


--
-- Name: students students_therapist_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_therapist_update ON public.students FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role]))))));


--
-- Name: students students_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY students_write ON public.students USING ((public.get_my_role() = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])));


--
-- Name: subjects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;

--
-- Name: subjects subjects_admin_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subjects_admin_all ON public.subjects TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))));


--
-- Name: subjects subjects_insert_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subjects_insert_own ON public.subjects FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['class_teacher'::public.user_role, 'psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role, 'educator'::public.user_role]))))));


--
-- Name: subjects subjects_insert_teacher; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subjects_insert_teacher ON public.subjects FOR INSERT WITH CHECK ((public.get_my_role() = 'teacher'::public.user_role));


--
-- Name: subjects subjects_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subjects_read ON public.subjects FOR SELECT TO authenticated USING (true);


--
-- Name: substitution_assignments subst_assign_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subst_assign_read ON public.substitution_assignments FOR SELECT TO authenticated USING (true);


--
-- Name: substitution_assignments subst_assign_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subst_assign_write ON public.substitution_assignments TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: substitutions subst_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subst_read ON public.substitutions FOR SELECT TO authenticated USING (true);


--
-- Name: substitutions subst_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subst_write ON public.substitutions TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role, 'secretary'::public.user_role]))))));


--
-- Name: substitution_assignments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.substitution_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: substitution_kt_parts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.substitution_kt_parts ENABLE ROW LEVEL SECURITY;

--
-- Name: substitution_no_cover; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.substitution_no_cover ENABLE ROW LEVEL SECURITY;

--
-- Name: substitutions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.substitutions ENABLE ROW LEVEL SECURITY;

--
-- Name: student_surveys survey_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY survey_read ON public.student_surveys FOR SELECT TO authenticated USING (true);


--
-- Name: student_surveys survey_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY survey_write ON public.student_surveys TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles p
  WHERE ((p.user_id = auth.uid()) AND ((p.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])) OR (p.is_coordinator = true) OR (p.role = ANY (ARRAY['psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role]))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles p
  WHERE ((p.user_id = auth.uid()) AND ((p.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role])) OR (p.is_coordinator = true) OR (p.role = ANY (ARRAY['psychologist'::public.user_role, 'speech_therapist'::public.user_role, 'rehabilitator'::public.user_role])))))));


--
-- Name: teacher_ifo_slots teacher_ifo_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY teacher_ifo_read ON public.teacher_ifo_slots FOR SELECT TO authenticated USING (true);


--
-- Name: teacher_ifo_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.teacher_ifo_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: teacher_ifo_slots teacher_ifo_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY teacher_ifo_write ON public.teacher_ifo_slots USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND ((sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (sp.id = teacher_ifo_slots.teacher_id)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles sp
  WHERE ((sp.user_id = auth.uid()) AND ((sp.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'director'::public.user_role])) OR (sp.id = teacher_ifo_slots.teacher_id))))));


--
-- Name: template_collections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.template_collections ENABLE ROW LEVEL SECURITY;

--
-- Name: template_collections template_collections_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY template_collections_read ON public.template_collections FOR SELECT TO authenticated USING (true);


--
-- Name: template_collections template_collections_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY template_collections_write ON public.template_collections TO authenticated USING ((((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles s
  WHERE ((s.id = public.get_my_staff_id()) AND s.is_coordinator))))) WITH CHECK ((((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text, 'secretary'::text])) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles s
  WHERE ((s.id = public.get_my_staff_id()) AND s.is_coordinator)))));


--
-- Name: template_favorites; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.template_favorites ENABLE ROW LEVEL SECURITY;

--
-- Name: template_favorites template_favorites_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY template_favorites_own ON public.template_favorites TO authenticated USING ((staff_id = public.get_my_staff_id())) WITH CHECK ((staff_id = public.get_my_staff_id()));


--
-- Name: document_templates templates_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY templates_read ON public.document_templates FOR SELECT TO authenticated USING (true);


--
-- Name: document_templates templates_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY templates_write ON public.document_templates TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.staff_profiles p
  WHERE ((p.user_id = auth.uid()) AND ((p.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role])) OR (p.is_coordinator = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.staff_profiles p
  WHERE ((p.user_id = auth.uid()) AND ((p.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role, 'secretary'::public.user_role])) OR (p.is_coordinator = true))))));


--
-- Name: therapist_schedules ther_sched_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ther_sched_read ON public.therapist_schedules FOR SELECT TO authenticated USING (true);


--
-- Name: therapist_schedules ther_sched_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ther_sched_write ON public.therapist_schedules TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.id = therapist_schedules.staff_id)))))) WITH CHECK (((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.id = therapist_schedules.staff_id))))));


--
-- Name: therapist_slots ther_slots_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ther_slots_read ON public.therapist_slots FOR SELECT TO authenticated USING (true);


--
-- Name: therapist_slots ther_slots_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ther_slots_write ON public.therapist_slots TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.therapist_schedules ts
     JOIN public.staff_profiles sp ON ((sp.id = ts.staff_id)))
  WHERE ((ts.id = therapist_slots.schedule_id) AND (sp.user_id = auth.uid())))))) WITH CHECK (((EXISTS ( SELECT 1
   FROM public.staff_profiles
  WHERE ((staff_profiles.user_id = auth.uid()) AND (staff_profiles.role = ANY (ARRAY['admin'::public.user_role, 'zdud'::public.user_role]))))) OR (EXISTS ( SELECT 1
   FROM (public.therapist_schedules ts
     JOIN public.staff_profiles sp ON ((sp.id = ts.staff_id)))
  WHERE ((ts.id = therapist_slots.schedule_id) AND (sp.user_id = auth.uid()))))));


--
-- Name: therapist_changes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.therapist_changes ENABLE ROW LEVEL SECURITY;

--
-- Name: therapist_changes therapist_changes_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY therapist_changes_read ON public.therapist_changes FOR SELECT USING (true);


--
-- Name: therapist_schedules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.therapist_schedules ENABLE ROW LEVEL SECURITY;

--
-- Name: therapist_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.therapist_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: user_favorites; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_favorites ENABLE ROW LEVEL SECURITY;

--
-- Name: user_favorites user_favorites_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_favorites_own ON public.user_favorites TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));


--
-- Name: visit_bookings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visit_bookings ENABLE ROW LEVEL SECURITY;

--
-- Name: visit_bookings visit_bookings_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY visit_bookings_read ON public.visit_bookings FOR SELECT TO authenticated USING ((public.visit_is_mgmt() OR (staff_id = public.get_my_staff_id())));


--
-- Name: visit_bookings visit_bookings_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY visit_bookings_write ON public.visit_bookings TO authenticated USING ((public.visit_is_mgmt() OR ((staff_id = public.get_my_staff_id()) AND (EXISTS ( SELECT 1
   FROM public.visit_campaigns c
  WHERE ((c.id = visit_bookings.campaign_id) AND c.is_open AND ((public.get_my_role())::text = ANY (c.roles)) AND (NOT (public.get_my_staff_id() = ANY (c.excluded_staff))))))))) WITH CHECK ((public.visit_is_mgmt() OR ((staff_id = public.get_my_staff_id()) AND (EXISTS ( SELECT 1
   FROM public.visit_campaigns c
  WHERE ((c.id = visit_bookings.campaign_id) AND c.is_open AND ((public.get_my_role())::text = ANY (c.roles)) AND (NOT (public.get_my_staff_id() = ANY (c.excluded_staff)))))))));


--
-- Name: visit_campaigns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visit_campaigns ENABLE ROW LEVEL SECURITY;

--
-- Name: visit_campaigns visit_campaigns_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY visit_campaigns_read ON public.visit_campaigns FOR SELECT TO authenticated USING (true);


--
-- Name: visit_campaigns visit_campaigns_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY visit_campaigns_write ON public.visit_campaigns TO authenticated USING (public.visit_is_mgmt()) WITH CHECK (public.visit_is_mgmt());


--
-- Name: visual_schedule_pictos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visual_schedule_pictos ENABLE ROW LEVEL SECURITY;

--
-- Name: visual_schedule_pictos vs_pictos_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY vs_pictos_read ON public.visual_schedule_pictos FOR SELECT TO authenticated USING (true);


--
-- Name: visual_schedule_pictos vs_pictos_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY vs_pictos_write ON public.visual_schedule_pictos TO authenticated USING (public.visual_schedule_can_edit(class_id)) WITH CHECK ((public.visual_schedule_can_edit(class_id) AND (updated_by = public.get_my_staff_id())));


--
-- Name: warning_acks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warning_acks ENABLE ROW LEVEL SECURITY;

--
-- Name: warning_acks warning_acks_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY warning_acks_manage ON public.warning_acks USING (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text]))) WITH CHECK (((public.get_my_role())::text = ANY (ARRAY['admin'::text, 'zdud'::text, 'director'::text])));


--
-- Name: warning_acks warning_acks_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY warning_acks_read ON public.warning_acks FOR SELECT USING ((auth.uid() IS NOT NULL));


--
-- PostgreSQL database dump complete
--

\unrestrict wpk2u27M20zqDYMI5HwNY6YhTCxNxFhYrzHP0K7SIkBAWH0hi5aaEkcfcvBq10J

