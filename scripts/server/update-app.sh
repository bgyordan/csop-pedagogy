#!/usr/bin/env bash
# Обновяване на Next.js приложение на сървъра БЕЗ да спира, докато се компилира.
#
# Досега: git pull → next build в работещата папка → докато трае компилацията (1–2 мин.)
# работещият ЕИС чете полуподменени файлове и дава грешки („React Client Manifest“).
# Сега: компилира в отделно копие; работещото приложение не се пипа. Накрая подменя
# готовата компилация и рестартира — прекъсването е около секунда.
#
# Употреба:
#   ~/csop-pedagogy/scripts/server/update-app.sh              # ЕИС (папка ~/csop-pedagogy, PM2 csop)
#   APP_DIR=~/csop-web PM2_NAME=csop-web ~/csop-pedagogy/scripts/server/update-app.sh   # сайтът
#
# Дневник: ~/logs/update-<име>.log
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/csop-pedagogy}"
PM2_NAME="${PM2_NAME:-csop}"
BUILD_DIR="${BUILD_DIR:-$HOME/.build-$PM2_NAME}"
PREV_DIR="$HOME/.prev-$PM2_NAME"   # предишната версия (за връщане), извън папката на кода
LOG_DIR="$HOME/logs"
mkdir -p "$LOG_DIR"
# Изходът минава през tee (за дневника) и програмите мислят, че не пишат в терминал → махат цветовете.
# Затова цветовете се включват изрично, когато скриптът е пуснат от терминал; в дневника отиват без цветови кодове.
if [ -t 1 ]; then export FORCE_COLOR=1 npm_config_color=always; fi
exec > >(tee >(sed -u 's/\x1b\[[0-9;]*[A-Za-z]//g' >> "$LOG_DIR/update-$PM2_NAME.log")) 2>&1

say() { echo "[$(date '+%F %T')] $*"; }
say "=== Обновяване на $PM2_NAME ($APP_DIR)"

cd "$APP_DIR"
git pull --ff-only
NEW_REV="$(git rev-parse --short HEAD)"
say "Код: $NEW_REV"

# 1) Копие за компилиране — всичко без .next и node_modules (вкл. .env.local)
say "Копие за компилиране в $BUILD_DIR"
rm -rf "$BUILD_DIR"; mkdir -p "$BUILD_DIR"
tar -C "$APP_DIR" --exclude=./.next --exclude=./.next-prev --exclude=./node_modules --exclude=./node_modules-prev --exclude=./.git -cf - . \
  | tar -C "$BUILD_DIR" -xf -

# 2) Зависимости в копието (работещото приложение не се пипа)
cd "$BUILD_DIR"
if { [ -f bun.lock ] || [ -f bun.lockb ]; } && command -v bun >/dev/null; then
  RUN="bun run"; bun install --frozen-lockfile
elif [ -f package-lock.json ]; then
  RUN="npm run"
  if ! npm ci --no-audit --no-fund; then
    # локален package-lock.json (не е в git), останал от стара версия → нов
    say "package-lock.json не съвпада с package.json — npm install"
    npm install --no-audit --no-fund
  fi
else
  RUN="npm run"; npm install --no-audit --no-fund
fi

# 3) Компилация в копието
say "Компилация..."
NEXT_TELEMETRY_DISABLED=1 $RUN build
say "Компилацията е готова"

# 4) Подмяна: нова компилация + нейните node_modules, после рестарт
cd "$APP_DIR"
rm -rf "$PREV_DIR" .next-prev node_modules-prev; mkdir -p "$PREV_DIR"
[ -d .next ] && mv .next "$PREV_DIR/.next"
mv "$BUILD_DIR/.next" .next
# node_modules винаги идват от копието — точно тези, с които е компилирано
# (иначе нова компилация + стари библиотеки = срив, напр. „ensureInstrumentation is not a function“)
[ -d node_modules ] && mv node_modules "$PREV_DIR/node_modules"
mv "$BUILD_DIR/node_modules" node_modules
# ако package-lock.json не е в git (локален), пазим обновения, за да съвпада следващия път
if [ -f "$BUILD_DIR/package-lock.json" ] && ! git ls-files --error-unmatch package-lock.json >/dev/null 2>&1; then
  cp "$BUILD_DIR/package-lock.json" package-lock.json
fi
ERRLOG="$(pm2 jlist | python3 -c "import json,sys;a=[p for p in json.load(sys.stdin) if p['name']=='$PM2_NAME'];print(a[0]['pm2_env'].get('pm_err_log_path','') if a else '')" 2>/dev/null || true)"
ERR_BEFORE=0; [ -n "$ERRLOG" ] && [ -f "$ERRLOG" ] && ERR_BEFORE="$(wc -l < "$ERRLOG")"
pm2 restart "$PM2_NAME" --update-env --time
say "Рестартиран $PM2_NAME → $NEW_REV"

# 5) Проверка след рестарт; при неуспех — връщане към предишната версия
PORT="$(pm2 jlist | python3 -c "import json,sys;a=[p for p in json.load(sys.stdin) if p['name']=='$PM2_NAME'];print((a[0]['pm2_env'].get('env',{}) or {}).get('PORT','') if a else '')" 2>/dev/null || true)"
[ -z "$PORT" ] && { [ "$PM2_NAME" = "csop-web" ] && PORT=3001 || PORT=3000; }
# Истинска страница, не само пренасочване: ЕИС → /auth/login (без вход), сайт → /
if [ -z "${CHECK_PATH:-}" ]; then
  if [ "$PM2_NAME" = "csop" ]; then CHECK_PATH="/auth/login"; else CHECK_PATH="/"; fi
fi
ok=0
for i in $(seq 1 20); do
  sleep 2
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT$CHECK_PATH" || true)"
  [ "$code" = "200" ] && { ok=1; break; }
done
# и няма НОВИ грешки в лога на PM2 (само редовете след рестарта)
if [ "$ok" = 1 ]; then
  sleep 2
  if [ -n "$ERRLOG" ] && [ -f "$ERRLOG" ] && \
     tail -n +"$((ERR_BEFORE + 1))" "$ERRLOG" | grep -qE "is not a function|Cannot find module|React Client Manifest"; then
    ok=0; code="нова грешка в лога"
  fi
fi
if [ "$ok" = 1 ]; then
  say "ОК — $CHECK_PATH на порт $PORT отговаря (HTTP $code)"
else
  say "ГРЕШКА — $CHECK_PATH на порт $PORT: $code. Връщам предишната версия."
  if [ -d "$PREV_DIR/.next" ]; then rm -rf .next && mv "$PREV_DIR/.next" .next; fi
  if [ -d "$PREV_DIR/node_modules" ]; then rm -rf node_modules && mv "$PREV_DIR/node_modules" node_modules; fi
  pm2 restart "$PM2_NAME" --update-env --time
  exit 1
fi
