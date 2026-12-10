-- Координационен съвет: документите се пренасят в Drive (папка „Координационен съвет / година“).
-- Тук се пази връзката към копието в Drive, за да не се пренася два пъти и да се отваря оттам.
alter table public.bullying_documents
  add column if not exists drive_id text,
  add column if not exists drive_url text;
