-- Дневник на промените в ЕИС: кой, кога и какво е променил в ключовите таблици
-- (деловодство, замествания, ученици, служители, лекторски, ИУП). Само за четене от ръководството.
-- Пише се от тригер (не може да се заобиколи от приложението); пази само променените полета.

create table if not exists public.eis_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  staff_id uuid,
  staff_name text,
  tbl text not null,
  op text not null,              -- insert | update | delete
  ref_id text,
  title text,
  changes jsonb                  -- при update: { поле: [старо, ново] }; при insert/delete: null
);
create index if not exists eis_audit_at_idx on public.eis_audit (at desc);
create index if not exists eis_audit_tbl_idx on public.eis_audit (tbl, at desc);
create index if not exists eis_audit_ref_idx on public.eis_audit (ref_id);

alter table public.eis_audit enable row level security;
drop policy if exists "eis_audit_read" on public.eis_audit;
create policy "eis_audit_read" on public.eis_audit for select
  using (get_my_role()::text in ('admin', 'zdud', 'director'));
-- писане — само от тригера (security definer); никой не може да трие или поправя записи

create or replace function public.eis_audit_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; o jsonb; who uuid; sid uuid; sname text; t text; diff jsonb := '{}'::jsonb; k text;
  skip text[] := array['updated_at', 'created_at', 'sort_order', 'search_text', 'last_seen_at'];   -- last_seen_at: при всяко отваряне на страница
begin
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    for k in select jsonb_object_keys(r) loop
      if not (k = any(skip)) and (r->k) is distinct from (o->k) then
        diff := diff || jsonb_build_object(k, jsonb_build_array(
          case when length((o->k)::text) > 300 then to_jsonb(left((o->>k), 300) || '…') else o->k end,
          case when length((r->k)::text) > 300 then to_jsonb(left((r->>k), 300) || '…') else r->k end));
      end if;
    end loop;
    if diff = '{}'::jsonb then return null; end if;   -- само служебни полета — не се пише
  end if;

  begin who := auth.uid(); exception when others then who := null; end;
  if who is not null then
    select id, first_name || ' ' || last_name into sid, sname from staff_profiles where user_id = who limit 1;
  end if;

  t := case tg_table_name
    when 'correspondence' then concat_ws(' ', r->>'number', r->>'subject')
    when 'orders' then concat_ws(' ', r->>'number', r->>'title')
    when 'contracts' then concat_ws(' ', r->>'number', r->>'subject')
    when 'students' then concat_ws(' ', r->>'first_name', r->>'last_name')
    when 'staff_profiles' then concat_ws(' ', r->>'first_name', r->>'last_name')
    when 'substitutions' then (select concat_ws(' ', s.first_name, s.last_name) from staff_profiles s where s.id = (r->>'absent_staff_id')::uuid)
                              || ' ' || coalesce(r->>'date_from', '') || '–' || coalesce(r->>'date_to', '')
    else coalesce(r->>'title', r->>'name', '')
  end;

  insert into eis_audit (staff_id, staff_name, tbl, op, ref_id, title, changes)
  values (sid, coalesce(sname, 'система'), tg_table_name, lower(tg_op), r->>'id', left(coalesce(t, ''), 200),
          case when tg_op = 'UPDATE' then diff else null end);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['correspondence', 'orders', 'contracts', 'substitutions', 'substitution_assignments',
                           'students', 'student_enrollments', 'staff_profiles', 'lecturer_declarations', 'monthly_absences']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists eis_audit_trg on public.%I', t);
      execute format('create trigger eis_audit_trg after insert or update or delete on public.%I for each row execute function public.eis_audit_log()', t);
    end if;
  end loop;
end $$;
