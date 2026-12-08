-- Предупреждения, приети от ръководството („Приеми както е“).
-- Първо за Реализация на ИУП: kind = 'iup', ref = '<class_id>:<година>-<месец>'.
-- Таблицата е обща — после и за другите предупреждения (разписания, ЕПЛР и т.н.) с друг kind.
-- Безопасно за повторно пускане. Без таблицата системата работи както досега, само без бутона.
create table if not exists public.warning_acks (
  kind text not null,
  ref text not null,
  note text,
  acked_by uuid references public.staff_profiles(id) on delete set null,
  acked_at timestamptz not null default now(),
  primary key (kind, ref)
);

alter table public.warning_acks enable row level security;
drop policy if exists "warning_acks_read" on public.warning_acks;
create policy "warning_acks_read" on public.warning_acks for select using (auth.uid() is not null);
drop policy if exists "warning_acks_manage" on public.warning_acks;
create policy "warning_acks_manage" on public.warning_acks for all
  using (get_my_role()::text in ('admin', 'zdud', 'director'))
  with check (get_my_role()::text in ('admin', 'zdud', 'director'));
