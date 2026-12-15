-- ⚠ ЗАМЕНЕНО от 2026-12-15_delo_povtoren_nomer.sql (изтрит последен номер се дава отново). НЕ пускай този файл повторно.
-- Деловодни номера — пазене в базата (12.12.2026). Безопасно за повторно пускане.
-- 1) Двама записват в един и същи миг → вече не получават еднакъв номер: базата подрежда записите един след друг.
-- 2) Изтрит последен документ → номерът му НЕ се дава отново (на хартия може вече да е написан) — остава дупка.
-- 3) Смяна на датата на документ → датата в номера се сменя с нея (номерът остава същият).
-- Номерата, които приложението предлага, остават същите във всички нормални случаи; базата се намесва само при сблъсък.

create table if not exists public.delo_counters (
  tbl text not null,
  direction text not null default '',
  delo_year int not null,
  last_seq int not null default 0,
  primary key (tbl, direction, delo_year)
);
alter table public.delo_counters enable row level security;   -- само тригерът (security definer) пише и чете

create or replace function public.delo_year_of(d date) returns int language sql immutable as $$
  select case when extract(month from d) > 9 or (extract(month from d) = 9 and extract(day from d) >= 15)
              then extract(year from d)::int else extract(year from d)::int - 1 end
$$;

create or replace function public.delo_number_guard() returns trigger
  language plpgsql security definer set search_path to 'public' as $$
declare
  dir text := '';
  y int;
  ys date; ye date;
  mx int;
  hwm int;
  dtxt text;
begin
  if new.date is null then return new; end if;
  if tg_table_name = 'correspondence' then dir := coalesce(to_jsonb(new) ->> 'direction', ''); end if;
  y := delo_year_of(new.date);
  ys := make_date(y, 9, 15); ye := make_date(y + 1, 9, 14);

  if tg_op = 'UPDATE' then
    -- смяна на датата: номерът запазва поредния си номер, датата в него се сменя
    if new.date is distinct from old.date and new.number is not distinct from old.number and new.number ~ '^\d+/' then
      if delo_year_of(new.date) <> delo_year_of(old.date) then
        raise exception 'Новата дата е в друга деловодна година (от 15.09). Регистрирайте документа отново с новата дата.' using errcode = '23514';
      end if;
      dtxt := to_char(new.date, 'DD.MM.YYYY');
      new.number := split_part(new.number, '/', 1) || '/' || dtxt || 'г.';
    end if;
    return new;
  end if;

  -- INSERT: един по един за регистъра и годината (заключване до края на транзакцията)
  if new.seq is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('delo|' || tg_table_name || '|' || dir || '|' || y));
  if tg_table_name = 'correspondence' then
    select coalesce(max(seq), 0) into mx from correspondence where direction = dir and date between ys and ye;
  else
    select coalesce(max(seq), 0) into mx from orders where date between ys and ye;
  end if;
  select last_seq into hwm from delo_counters where tbl = tg_table_name and direction = dir and delo_year = y;
  hwm := greatest(coalesce(hwm, 0), mx);
  -- номерът вече е зает (сблъсък) или е бил даден и изтрит → следващият свободен
  if new.seq <= hwm then
    new.seq := hwm + 1;
    if new.number ~ '^\d+/' then
      new.number := lpad(new.seq::text, 3, '0') || '/' || split_part(new.number, '/', 2);
    end if;
  end if;
  insert into delo_counters (tbl, direction, delo_year, last_seq) values (tg_table_name, dir, y, new.seq)
    on conflict (tbl, direction, delo_year) do update set last_seq = greatest(delo_counters.last_seq, excluded.last_seq);
  return new;
end $$;

drop trigger if exists delo_number_guard on public.orders;
create trigger delo_number_guard before insert or update of date on public.orders
  for each row execute function public.delo_number_guard();
drop trigger if exists delo_number_guard on public.correspondence;
create trigger delo_number_guard before insert or update of date on public.correspondence
  for each row execute function public.delo_number_guard();
