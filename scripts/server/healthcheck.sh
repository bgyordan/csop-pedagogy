#!/usr/bin/env bash
# Дневник за достъпност на ЕИС, сайта и базата — пуска се всяка минута от cron.
# Записва САМО промени (кога нещо е спряло и кога е тръгнало, колко е продължило)
# плюс по един ред „всичко е наред“ на ден. Дневник: ~/logs/health.log
#
# Инсталиране (веднъж):
#   chmod +x ~/csop-pedagogy/scripts/server/healthcheck.sh
#   (crontab -l 2>/dev/null; echo '* * * * * $HOME/csop-pedagogy/scripts/server/healthcheck.sh') | crontab -
# Преглед:
#   tail -50 ~/logs/health.log
set -u

LOG_DIR="$HOME/logs"; STATE_DIR="$LOG_DIR/.health"
mkdir -p "$STATE_DIR"
LOG="$LOG_DIR/health.log"
now() { date '+%F %T'; }

# име | URL | допълнителни curl параметри
CHECKS=(
  "ЕИС (приложение)|http://127.0.0.1:3000/manifest.webmanifest|"
  "Сайт (приложение)|http://127.0.0.1:3001/|"
  "База (Supabase API)|http://127.0.0.1:8000/rest/v1/|"
  "ЕИС през Caddy (в сградата)|https://is.csop-varna.bg/manifest.webmanifest|--resolve is.csop-varna.bg:443:127.0.0.1"
  "ЕИС отвън (през Cloudflare)|https://is.csop-varna.bg/manifest.webmanifest|"
  "Сайт отвън (през Cloudflare)|https://csop-varna.bg/|"
)

for c in "${CHECKS[@]}"; do
  IFS='|' read -r name url extra <<<"$c"
  key="$(echo "$name" | md5sum | cut -c1-10)"
  # shellcheck disable=SC2086
  res="$(curl -s -o /dev/null -m 10 -w '%{http_code} %{time_total}' $extra "$url" 2>/dev/null || echo '000 0')"
  code="${res%% *}"; t="${res##* }"
  # 401 = базата отговаря, но иска ключ — значи е жива
  if [ "$code" = "000" ] || [ "$code" -ge 500 ]; then st=DOWN; else st=UP; fi
  prev="$(cat "$STATE_DIR/$key" 2>/dev/null || echo 'UP 0')"
  pst="${prev%% *}"; since="${prev##* }"
  if [ "$st" != "$pst" ]; then
    if [ "$st" = DOWN ]; then
      echo "$(now)  ✗ СПРЯ      $name  (HTTP $code)" >> "$LOG"
      echo "DOWN $(date +%s)" > "$STATE_DIR/$key"
    else
      dur=$(( $(date +%s) - since ))
      echo "$(now)  ✓ ТРЪГНА    $name  (не работи $((dur/60)) мин. $((dur%60)) сек.; отговор ${t}s)" >> "$LOG"
      echo "UP $(date +%s)" > "$STATE_DIR/$key"
    fi
  fi
done

# по един ред на ден, за да се вижда, че проверката изобщо работи
day="$(date +%F)"
if [ "$(cat "$STATE_DIR/heartbeat" 2>/dev/null)" != "$day" ]; then
  echo "$(now)  · проверката работи (ежедневен ред)" >> "$LOG"
  echo "$day" > "$STATE_DIR/heartbeat"
fi
