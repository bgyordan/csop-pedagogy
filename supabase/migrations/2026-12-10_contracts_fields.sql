-- Договори: полетата, които трябват в практиката (вид, анекси, стойност, основание, отговорник,
-- видове срок, подновяване, предизвестие, предсрочно прекратяване, напомняне).
-- Съществуващите договори остават както са: срокът им се води „до дата“ (end_date).

alter table public.contracts
  add column if not exists kind text,                                   -- supply | service | works | lease | civil | partnership | donation | other
  add column if not exists parent_id uuid references public.contracts(id) on delete set null,   -- анекс към
  add column if not exists value_net numeric(14,2),                     -- стойност без ДДС, €
  add column if not exists value_gross numeric(14,2),                   -- стойност с ДДС, €
  add column if not exists basis text,                                  -- zop_procedure | zop_offers | direct | none
  add column if not exists counterparty_eik text,
  add column if not exists responsible_id uuid references public.staff_profiles(id) on delete set null,
  add column if not exists term_type text not null default 'until_date', -- until_date | months | days | indefinite | until_done | until_amount
  add column if not exists term_value integer,                          -- брой месеци / дни
  add column if not exists auto_renew boolean not null default false,
  add column if not exists notice_days integer,                         -- предизвестие за прекратяване / неподновяване
  add column if not exists remind_days integer not null default 30,     -- напомняне N дни преди края / предизвестието
  add column if not exists terminated_on date,
  add column if not exists termination_reason text,
  add column if not exists updated_at timestamptz default now();

create index if not exists contracts_parent_idx on public.contracts (parent_id);
create index if not exists contracts_end_idx on public.contracts (end_date);
create index if not exists contracts_responsible_idx on public.contracts (responsible_id);
