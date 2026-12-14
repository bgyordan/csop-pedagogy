-- Линковете за родителите — предварително, без отворена стая.
--  • „Изпратен“: класният отмята ръчно (линкът може да е пратен по Viber, на хартия с QR кода, лично…).
--  • „Отворен“: записва се сам, когато родителят отвори линка — и без отворена стая.
--  • „Нов линк“ нулира и двете (новият линк още не е пратен и не е отварян).
-- Безопасно за повторно пускане. Нищо не се трие.

alter table public.student_links add column if not exists sent_at timestamptz;
alter table public.student_links add column if not exists sent_by uuid references public.staff_profiles(id) on delete set null;
alter table public.student_links add column if not exists first_opened_at timestamptz;
alter table public.student_links add column if not exists last_opened_at timestamptz;
alter table public.student_links add column if not exists open_count integer not null default 0;

-- Досегашните отваряния (от стаите на паралелките) — за линковете, които не са сменяни
update public.student_links l
set first_opened_at = x.f, last_opened_at = x.l, open_count = x.c
from (
  select student_id, min(first_visit_at) as f, max(last_visit_at) as l, coalesce(sum(visit_count), 0)::int as c
  from public.class_room_members where first_visit_at is not null group by student_id
) x
where x.student_id = l.student_id and l.first_opened_at is null and l.renewed_at is null;

-- „Изпратен“ / „Не е изпратен“ — класният на паралелката или ръководството
create or replace function public.student_link_mark_sent(p_student uuid, p_sent boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not student_link_can_manage(p_student) then raise exception 'Само класният ръководител или ръководството'; end if;
  insert into student_links (student_id) values (p_student) on conflict do nothing;
  update student_links
    set sent_at = case when p_sent then now() else null end,
        sent_by = case when p_sent then get_my_staff_id() else null end
  where student_id = p_student;
end $$;
grant execute on function public.student_link_mark_sent(uuid, boolean) to authenticated;

-- „Спри линка“ / „Пусни отново“ / „Нов линк“ — същото като в 2026-12-13_ores_v2.sql,
-- но „Нов линк“ нулира и „изпратен“ / „отворен“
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
    update student_links set token = gen_random_uuid(), revoked_at = null, legacy_off = true, renewed_at = now(),
      sent_at = null, sent_by = null, first_opened_at = null, last_opened_at = null, open_count = 0
    where student_id = p_student;
  else
    raise exception 'Невалидно действие';
  end if;
  select token into t from student_links where student_id = p_student;
  return t;
end $$;
grant execute on function public.student_link_set(uuid, text) to authenticated;
