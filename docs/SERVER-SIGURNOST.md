# Сървър raidserver — поддръжка и сигурност (декември 2026)

Кратък наръчник. Командите са за потребител `yordan` по SSH. Където пише `sudo`, иска парола.

---

## 1. Веднъж: нови скриптове от този PR

```bash
cd ~/csop-pedagogy && git pull
chmod +x scripts/server/*.sh

# Дата и час в дневниците на PM2 (досега ги нямаше)
pm2 restart all --time && pm2 save

# Дневник за достъпност — проверка всяка минута
(crontab -l 2>/dev/null; echo '* * * * * $HOME/csop-pedagogy/scripts/server/healthcheck.sh') | crontab -
```

Преглед на дневника: `tail -50 ~/logs/health.log` — записва само кога нещо е спряло/тръгнало и колко е продължило.

**Обновяване отсега** (вместо стария update скрипт):

```bash
~/csop-pedagogy/scripts/server/update-app.sh                                   # ЕИС
APP_DIR=~/csop-web PM2_NAME=csop-web ~/csop-pedagogy/scripts/server/update-app.sh  # сайтът
```

Компилира в отделно копие, докато ЕИС работи; прекъсването е около секунда. Ако след рестарта не отговаря — сам връща предишната версия. Дневник: `~/logs/update-csop.log`.

> Първото обновяване след този PR ще е по-бавно (сменят се зависимостите — Next.js 16.5).

---

## 2. Обновления на системата (Ubuntu)

```bash
sudo apt update && sudo apt full-upgrade -y && sudo apt autoremove -y
[ -f /var/run/reboot-required ] && echo "НУЖЕН Е РЕСТАРТ"
```

Рестарт — вечер (ЕИС спира за 1–2 мин.): `sudo reboot`. Преди това проверете, че всичко тръгва само:

```bash
pm2 startup     # ако изпише команда — изпълнете я веднъж
pm2 save
```

**Автоматични обновления за сигурност** (веднъж):

```bash
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades   # отговор: Yes
```

Версии за проверка:

```bash
node -v              # трябва 22.x или 24.x (LTS)
cloudflared --version
sudo apt install --only-upgrade cloudflared   # ако е инсталиран от хранилището на Cloudflare
```

---

## 3. Supabase (базата) — нужно обновяване

Контейнерите работят 5 седмици без обновяване. През 2026 г. има поправки за сигурност в:

| Компонент | Минимална версия |
|---|---|
| Auth (`supabase/gotrue` / `supabase/auth`) | 2.185.0 |
| Realtime (`supabase/realtime`) | 2.111.2 |

Проверка на текущите версии:

```bash
docker ps --format '{{.Image}}' | grep -E 'auth|gotrue|realtime'
```

Обновяването на Supabase **да се прави заедно, стъпка по стъпка**, след свеж бекъп (сменя се `docker-compose.yml`).

**Supabase Studio** (таблото на базата) се отваря през `api.csop-varna.bg` с потребител и парола. Проверете, че `DASHBOARD_PASSWORD` в `~/supabase/docker/.env` е дълга и уникална. По-добре — да се скрие зад Cloudflare Access (вход само с код по имейл до вас).

---

## 4. SSH (ssh.csop-varna.bg през тунела)

- В Cloudflare → Zero Trust → Access: приложение за `ssh.csop-varna.bg` с правило „само имейл yordan.yordanov@csop-varna.bg“. Така никой друг не стига до SSH дори да знае адреса.
- На сървъра, ако влизате с ключ: в `/etc/ssh/sshd_config` → `PasswordAuthentication no`, после `sudo systemctl reload ssh`.
- `sudo apt install -y fail2ban` — блокира опити за налучкване на парола.

---

## 5. MikroTik — СПЕШНО

През септември–октомври 2026 г. в RouterOS има **активно използвани** уязвимости (превземане без парола през SSH; изпълнение на код чрез уеб управлението — CVE-2026-67276, CVE-2026-86060, CVE-2026-67277, CVE-2026-84411).

1. Версия: **System → Packages** (или `/system package print`). Трябва поне **7.24.3** (stable) или **7.23.8** (long-term). Обновяване: **System → Packages → Check For Updates → Download&Install**, после **System → RouterBOARD → Upgrade** и рестарт.
2. Управлението само от вътрешната мрежа:
   ```
   /ip service print
   /ip service disable telnet,ftp,api,api-ssl,www
   /ip service set winbox address=192.168.88.0/23
   /ip service set ssh address=192.168.88.0/23
   /ip service set www-ssl address=192.168.88.0/23
   /tool bandwidth-server set enabled=no
   ```
3. След обновяването — проверка за следи от проникване (по препоръка на CERT Polska):
   ```
   /user print
   /system scheduler print
   /system script print
   /log print where topics~"critical"
   ```
   Непознати потребители, планирани задачи или скриптове → да се изтрият, после смяна на паролата на admin.
4. Към сървъра **не трябва** да има пренасочени портове (тунелът на Cloudflare не изисква отворени портове): `/ip firewall nat print`.

---

## 6. Какво е направено в кода (този PR)

- **Next.js 16.2.6 → 16.5.0** — поправя критични уязвимости, вкл. заобикаляне на middleware (проверката за вход), отдалечено изпълнение на код през оптимизацията на изображения и `use cache`, SSRF, отказ от услуга.
- Обновени зависимости с известни уязвимости: DOMPurify, PostCSS, sharp, nanoid, source-map-js.
- **xlsx 0.18.5** остава засега — новата версия не е в npm (само на cdn.sheetjs.com). Рискът е само при отваряне на чужди Excel файлове; импорт правят само администратори. Обновяване на сървъра: `npm i https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` (да се направи заедно, за да се запише и в lock файла).
- Страницата „няма връзка“ разграничава липса на интернет от неотговарящ сървър и опитва отново сама на всеки 10 сек.
- Очакваните откази на Drive за адреси без Google профил не пълнят дневника.
- Скриптове: обновяване без прекъсване и дневник за достъпност.
