-- „Непокрито от дата“: потвърждение „Знам“ за ред от жълтата карта (напр. дълго отсъствие без заместник,
-- което е съзнателно така). Ключът е на случая (правило + запис/служител) — ново отсъствие дава нов ключ
-- и предупреждението се появява отново; удължаване на същия запис не го връща.
create table if not exists public.coverage_acks (
  key text primary key,
  note text,
  acked_by uuid references public.staff_profiles(id) on delete set null,
  acked_at timestamptz not null default now()
);
alter table public.coverage_acks enable row level security;
drop policy if exists coverage_acks_mgmt on public.coverage_acks;
create policy coverage_acks_mgmt on public.coverage_acks to authenticated
  using (public.get_my_role()::text in ('admin', 'zdud', 'director'))
  with check (public.get_my_role()::text in ('admin', 'zdud', 'director'));
grant select, insert, update, delete on public.coverage_acks to authenticated;
