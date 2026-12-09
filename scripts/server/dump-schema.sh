#!/usr/bin/env bash
# Сваля СТРУКТУРАТА на базата (без данни): таблици, функции, тригери и правилата за достъп (RLS).
# Защо: част от правилата за достъп съществуват само в живата база — ако сървърът се смени или
# се наложи възстановяване, трябва да ги има и в кода. Няма лични данни (само схема).
#
# Пускане на сървъра:   bash ~/csop-pedagogy/scripts/server/dump-schema.sh
# Резултат:             ~/eis-schema-ГГГГ-ММ-ДД.sql  (+ кратък списък с правилата на екрана)
set -euo pipefail

OUT=~/eis-schema-$(date +%F).sql
DB=supabase-db

docker exec "$DB" pg_dump -U postgres -d postgres \
  --schema-only --schema=public --no-owner --no-privileges > "$OUT"

echo "Записано: $OUT ($(wc -l < "$OUT") реда)"
echo
echo "Таблици без RLS (всеки с вход може да чете/пише — ако има такива, проверете):"
docker exec "$DB" psql -U postgres -d postgres -At -c "
  select '  ' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1;" || true
echo
echo "Брой правила по таблица:"
docker exec "$DB" psql -U postgres -d postgres -At -F ' ' -c "
  select '  ' || tablename, count(*) from pg_policies where schemaname = 'public' group by tablename order by tablename;" | column -t || true
echo
echo "Изпратете файла $OUT в чата — ще го добавя в кода (supabase/schema/)."
