-- Камбанката: „видяно“ се пази в базата (на човек), а не само в браузъра —
-- прегледаното на компютъра не светва пак на телефона.
create table if not exists public.notification_seen (
  staff_id uuid primary key references public.staff_profiles(id) on delete cascade,
  keys text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.notification_seen enable row level security;
drop policy if exists "notification_seen_own" on public.notification_seen;
create policy "notification_seen_own" on public.notification_seen for all
  using (staff_id = get_my_staff_id()) with check (staff_id = get_my_staff_id());
