-- Заместване „по споразумение“: колега/новоназначен замества отсъстващия до завръщането му по допълнително
-- споразумение (трудов договор), а не с лекторски часове. Заповед за заместване не се прави (документът е
-- споразумението, а в НЕИСПУО — образецът); не влиза в декларациите, „Отчитане“, файла за МОН и застъпванията.
-- cover_type: null — обикновено заместване (лекторски / вътрешно); 'contract' — по споразумение.
-- note — № / дата на споразумението (по желание).
alter table public.substitutions add column if not exists cover_type text;
alter table public.substitutions drop constraint if exists substitutions_cover_type_check;
alter table public.substitutions add constraint substitutions_cover_type_check check (cover_type is null or cover_type in ('contract'));
