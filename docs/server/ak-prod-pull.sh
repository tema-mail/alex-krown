#!/bin/sh
# Забор боевой сборки alex-krown.com с GitHub. Раз в 15 секунд смотрит метку коммита в релизе
# «boevaya-posledniaya» (публичный файл, ключи не нужны); новая – скачивает папку сайта и
# отдаёт её приёмнику ak-deploy.sh. Так правки из админки сайта попадают на бой сами.
set -eu

REL=https://github.com/tema-mail/alex-krown/releases/download/boevaya-posledniaya
DIR=/opt/ak-prod-deploy
STATE=$DIR/state.json
LOCK=$DIR/pull.lock
LOG=$DIR/deploy.log

exec 9>"$LOCK"
flock -n 9 || exit 0

# -fsL без -S: пока релиза нет, 404 не сорит в журнал каждую минуту
# ?t=… – мимо кэша GitHub: без него новая метка видна только через ~1 минуту (13.12.2026)
now=$(date +%s)
sha=$(curl -fsL --max-time 30 "$REL/sha.txt?t=$now" | tr -d ' \t\r\n') || exit 0
case "$sha" in [0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]*) : ;; *) exit 0 ;; esac

have=$(sed -n 's/.*"sha":"\([0-9a-f]*\)".*/\1/p' "$STATE" 2>/dev/null || true)
[ "$sha" = "$have" ] && exit 0

echo "$(date -u +%FT%TZ) забираю сборку $sha" >> "$LOG"
tmp=$DIR/dist-prod.tar.gz
# --http1.1 и повторы: 13.12.2026 GitHub 4 минуты рвал HTTP/2 (curl 92 PROTOCOL_ERROR), сборка ждала
# --speed-limit/--speed-time: 13.12.2026 закачка встала на 47 из 171 МБ и 15 минут ждала --max-time – теперь медленнее
# 200 КБ/с дольше 15 с = обрыв и сразу новая попытка (обычно архив качается за 15–25 с)
curl -fsSL --http1.1 --retry 4 --retry-all-errors --retry-delay 3 --speed-limit 200000 --speed-time 15 --max-time 240 -o "$tmp" "$REL/dist-prod.tar.gz?t=$now" || { echo "$(date -u +%FT%TZ) скачать не удалось" >> "$LOG"; exit 1; }
# архив должен быть той же сборки, что и метка (13.12.2026: сразу после замены GitHub отдал старый архив);
# старые архивы без build-sha.txt пропускаем, чужой – ждём следующей минуты
got=$(tar -xzOf "$tmp" ./build-sha.txt 2>/dev/null | tr -d ' \t\r\n')
if [ -n "$got" ] && [ "$got" != "$sha" ]; then echo "$(date -u +%FT%TZ) архив $got, а метка $sha – ждём" >> "$LOG"; exit 1; fi
if ! /usr/local/sbin/ak-deploy.sh install "$sha" < "$tmp"; then
  /usr/local/sbin/ak-deploy.sh fail "$sha" || true
  rm -f "$tmp"
  exit 1
fi
rm -f "$tmp"
