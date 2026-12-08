-- Връзка отсъствие → входящата молба, от която е дошло (досега се търсеше по служител + датата на молбата,
-- което не е еднозначно, когато за един колега в един ден влязат два документа).
-- Безопасно за повторно пускане.

alter table public.substitutions
  add column if not exists correspondence_id uuid references public.correspondence(id) on delete set null;
create index if not exists substitutions_correspondence_idx on public.substitutions (correspondence_id);

-- Старите записи: само където съвпадението е ЕДНОЗНАЧНО — един-единствен входящ документ
-- от този служител на датата на молбата.
update public.substitutions s
set correspondence_id = c.id
from public.correspondence c
where s.correspondence_id is null
  and s.leave_order_date is not null
  and c.direction = 'incoming'
  and c.staff_id = s.absent_staff_id
  and c.date = s.leave_order_date
  and (select count(*) from public.correspondence c2
       where c2.direction = 'incoming' and c2.staff_id = s.absent_staff_id and c2.date = s.leave_order_date) = 1;

notify pgrst, 'reload schema';

-- Проверка: кои отсъствия от молби останаха без връзка (два документа в един ден) — свързват се на ръка
-- select s.id, s.absent_staff_id, s.date_from, s.date_to, s.leave_order_date
-- from public.substitutions s where s.leave_order_date is not null and s.correspondence_id is null;
