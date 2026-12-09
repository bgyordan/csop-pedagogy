-- Служители (staff_profiles): затваряне на две дупки в правилата за достъп.
--
-- 1) staff_self_link (FOR UPDATE USING (true)) позволяваше на ВСЕКИ — дори без вход, само с публичния
--    ключ на приложението — да променя всеки служител: роля, имейл, активност. Беше нужно само за
--    свързване на акаунта при първо влизане. Заменя се с функция, която свързва САМО собствения
--    профил по имейла на влезлия (link_my_staff_profile).
-- 2) staff_self_update позволяваше на служителя да смени сам СВОЯТА роля (напр. на admin).
--    Тригерът по-долу пази ролята, достъпа и служебните полета — може да ги сменя само ръководството
--    (или сървърът със служебния ключ).
--
-- Ръководството (admin, ЗДУД, директор) продължава да редактира служители (Администрация → Служители,
-- Координиращ екип) — добавено е изрично правило за него.

drop policy if exists staff_self_link on public.staff_profiles;

drop policy if exists staff_mgmt_update on public.staff_profiles;
create policy staff_mgmt_update on public.staff_profiles for update to authenticated
  using (get_my_role()::text in ('admin', 'zdud', 'director'))
  with check (get_my_role()::text in ('admin', 'zdud', 'director'));

drop policy if exists staff_mgmt_insert on public.staff_profiles;
create policy staff_mgmt_insert on public.staff_profiles for insert to authenticated
  with check (get_my_role()::text in ('admin', 'zdud'));

-- свързване на акаунта с предварително създадения профил (по имейл) — само своя и само ако е свободен
create or replace function public.link_my_staff_profile() returns void
language sql security definer set search_path = public as $$
  update staff_profiles set user_id = auth.uid()
  where auth.uid() is not null and user_id is null
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''));
$$;
revoke all on function public.link_my_staff_profile() from public, anon;
grant execute on function public.link_my_staff_profile() to authenticated;

-- пази ролята и служебните полета от промяна от самия служител
create or replace function public.staff_profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;                           -- сървърът (служебен ключ), миграции
  if get_my_role()::text in ('admin', 'zdud', 'director') then return new; end if;
  if new.role is distinct from old.role
     or new.user_id is distinct from old.user_id
     or new.email is distinct from old.email
     or new.is_active is distinct from old.is_active
     or new.is_coordinator is distinct from old.is_coordinator
     or new.therapy_role is distinct from old.therapy_role
     or new.class_id is distinct from old.class_id
     or new.inactive_reason is distinct from old.inactive_reason
     or new.inactive_until is distinct from old.inactive_until
     or new.replaced_by is distinct from old.replaced_by
     or new.neispuo_id is distinct from old.neispuo_id then
    raise exception 'Ролята, достъпът и служебните данни се променят само от ръководството';
  end if;
  return new;
end $$;

drop trigger if exists staff_profiles_guard_trg on public.staff_profiles;
create trigger staff_profiles_guard_trg before update on public.staff_profiles
  for each row execute function public.staff_profiles_guard();
