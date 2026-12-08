#!/bin/sh
# Забор боевой сборки alex-krown.com с GitHub. Раз в минуту смотрит метку коммита в релизе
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
sha=$(curl -fsL --max-time 30 "$REL/sha.txt" | tr -d ' \t\r\n') || exit 0
case "$sha" in [0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]*) : ;; *) exit 0 ;; esac

have=$(sed -n 's/.*"sha":"\([0-9a-f]*\)".*/\1/p' "$STATE" 2>/dev/null || true)
[ "$sha" = "$have" ] && exit 0

echo "$(date -u +%FT%TZ) забираю сборку $sha" >> "$LOG"
tmp=$DIR/dist-prod.tar.gz
curl -fsSL --max-time 900 -o "$tmp" "$REL/dist-prod.tar.gz" || { echo "$(date -u +%FT%TZ) скачать не удалось" >> "$LOG"; exit 1; }
if ! /usr/local/sbin/ak-deploy.sh install "$sha" < "$tmp"; then
  /usr/local/sbin/ak-deploy.sh fail "$sha" || true
  rm -f "$tmp"
  exit 1
fi
rm -f "$tmp"
