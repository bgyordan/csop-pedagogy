-- ОРЕС — ПЛАН И НАСРОЧВАНЕ в стаите на паралелките и ЦОУД групите.
--  • publish_at: от кога родителят вижда публикацията (null = веднага, както досега).
--  • topic: тема на урока — кратко, вижда се най-отгоре и влиза в хронологията.
--  • batch_id: публикациите от едно „Публикувай/Насрочи“ (указания + няколко файла) — редактират се и се местят заедно.
--  • Режим на деня при ОРЕС (стаята): начало на първия час, продължителност на часа, междучасие.
--    Празно = обичайното разписание. Часовете (1.–7.) се преизчисляват по режима навсякъде в стаята и при родителя.
--  • Защита: излязлата публикация (родителят вече я вижда) не се променя по съдържание — само се скрива.
--    Насрочената (още не е излязла) авторът поправя, мести или изтрива.
-- Безопасно за повторно пускане. Нищо не се трие.

alter table public.class_room_posts add column if not exists publish_at timestamptz;
alter table public.class_room_posts add column if not exists topic text;
alter table public.class_room_posts add column if not exists batch_id uuid;
create index if not exists class_room_posts_publish_idx on public.class_room_posts (room_id, publish_at);

alter table public.class_rooms add column if not exists day_start time;
alter table public.class_rooms add column if not exists lesson_min smallint;
alter table public.class_rooms add column if not exists break_min smallint;
alter table public.class_rooms drop constraint if exists class_rooms_regime_ok;
alter table public.class_rooms add constraint class_rooms_regime_ok check (
  (lesson_min is null or lesson_min between 10 and 60) and (break_min is null or break_min between 0 and 30)
);

-- Излязлото не се пипа по съдържание (доказателството за проведеното обучение); скриването е позволено
create or replace function public.class_room_posts_guard() returns trigger
  language plpgsql as $$
begin
  if coalesce(old.publish_at, old.created_at) <= now() and (
       new.body is distinct from old.body or new.topic is distinct from old.topic or new.subject is distinct from old.subject
    or new.link_url is distinct from old.link_url or new.file_path is distinct from old.file_path
    or new.live_url is distinct from old.live_url or new.student_id is distinct from old.student_id
    or new.lesson_date is distinct from old.lesson_date or new.period is distinct from old.period
    or new.publish_at is distinct from old.publish_at
  ) then
    raise exception 'Публикацията вече е видяна от родителите — може само да се скрие';
  end if;
  return new;
end $$;
drop trigger if exists class_room_posts_guard on public.class_room_posts;
create trigger class_room_posts_guard before update on public.class_room_posts
  for each row execute function public.class_room_posts_guard();

-- Насрочена, още неизлязла публикация авторът може и да изтрие (родителят никога не я е виждал)
drop policy if exists "class_room_posts_delete_scheduled" on public.class_room_posts;
create policy "class_room_posts_delete_scheduled" on public.class_room_posts for delete to authenticated
  using (author_id = get_my_staff_id() and publish_at is not null and publish_at > now());

-- Режимът на деня го задава ръководството (при отваряне на стаите или после в стаята) — през обикновения update на стаята
