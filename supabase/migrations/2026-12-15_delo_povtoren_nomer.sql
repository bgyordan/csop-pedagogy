-- Деловодни номера — изтрит ПОСЛЕДЕН номер се дава отново (15.12.2026). Безопасно за повторно пускане.
-- Заменя правило 2 от 2026-12-12_delo_nomera.sql („изтрит номер не се дава отново“):
-- Ванина трие сгрешен запис и прави нов — той трябва да получи същия номер.
-- Следващият номер = най-големият СЪЩЕСТВУВАЩ в регистъра за деловодната година + 1 (както показва формата).
-- Изтрит номер по средата остава дупка. Остава защитата от двоен номер и смяната на датата в номера.

create or replace function public.delo_number_guard() returns trigger
  language plpgsql security definer set search_path to 'public' as $$
declare
  dir text := '';
  y int;
  ys date; ye date;
  mx int;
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
  -- номерът вече е зает (сблъсък) → следващият свободен; изтрит последен номер се дава отново
  if new.seq <= mx then
    new.seq := mx + 1;
    if new.number ~ '^\d+/' then
      new.number := lpad(new.seq::text, 3, '0') || '/' || split_part(new.number, '/', 2);
    end if;
  end if;
  return new;
end $$;

-- броячът от 12.12 вече не се ползва
drop table if exists public.delo_counters;
