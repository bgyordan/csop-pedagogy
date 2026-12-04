-- Заместник на заместника НЕ Е НУЖЕН: заместникът отсъства в дни, в които замества, но децата са поети
-- по съвместяване (напр. 1 дете в групата — колега го взема при себе си). Без нова заповед и без лекторски.
-- Записът пази следа кои дни от заместването са останали без заместник. Безопасно за повторно пускане.
create table if not exists public.substitution_no_cover (
  id uuid primary key default gen_random_uuid(),
  substitution_id uuid not null references public.substitutions(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(id) on delete cascade,   -- отсъстващият заместник
  date_from date not null,
  date_to date not null,
  created_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists substitution_no_cover_sub_idx on public.substitution_no_cover(substitution_id);

alter table public.substitution_no_cover enable row level security;
drop policy if exists "no_cover_read" on public.substitution_no_cover;
create policy "no_cover_read" on public.substitution_no_cover for select using (true);
drop policy if exists "no_cover_write" on public.substitution_no_cover;
create policy "no_cover_write" on public.substitution_no_cover for all
  using (get_my_role() in ('admin', 'zdud', 'director', 'secretary'))
  with check (get_my_role() in ('admin', 'zdud', 'director', 'secretary'));

notify pgrst, 'reload schema';
