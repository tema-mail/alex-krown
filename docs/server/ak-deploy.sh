#!/bin/sh
# Приёмник боевой выкладки alex-krown.com. Запускается только как forced command ключа
# выкладки (authorized_keys пользователя akdeploy): снаружи ничего другого этим ключом не сделать.
# GitHub Actions («Боевая автовыкладка») присылает: ssh akdeploy@сервер "install <sha>" < dist.tar.gz
set -eu

ROOT=/opt/shop-alexkrown
LIVE=$ROOT/dist-prod
NEW=/opt/ak-prod-deploy/new
PREV=/opt/ak-prod-deploy/prev
STATE=/opt/ak-prod-deploy/state.json
LOG=/opt/ak-prod-deploy/deploy.log

say() { echo "$*"; echo "$(date -u +%FT%TZ) $*" >> "$LOG"; }
die() { say "ОШИБКА: $*"; exit 1; }

# по ssh команда приходит в SSH_ORIGINAL_COMMAND, на самом сервере (таймер) – обычными аргументами
if [ -n "${SSH_ORIGINAL_COMMAND:-}" ]; then set -- $SSH_ORIGINAL_COMMAND; fi
cmd=${1:-}
sha=${2:-}

case "$cmd" in
  install)
    case "$sha" in
      [0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]*) : ;;
      *) die "не похоже на коммит: $sha" ;;
    esac
    rm -rf "$NEW"
    mkdir -p "$NEW"
    tar -xzf - -C "$NEW" || die "архив не распаковался"

    # проверки: папка целая, админка под замком, индексация открыта
    [ -f "$NEW/index.html" ] || die "нет index.html"
    pages=$(find "$NEW" -name index.html | wc -l)
    [ "$pages" -ge 200 ] || die "страниц всего $pages – сборка неполная"
    size=$(du -sm "$NEW" | cut -f1)
    [ "$size" -ge 100 ] || die "папка $size МБ – сборка неполная"
    [ -f "$NEW/robots.txt" ] || die "нет robots.txt"
    if grep -q 'Disallow: /$' "$NEW/robots.txt"; then die "robots.txt закрывает весь сайт"; fi
    [ -f "$NEW/admin/index.html" ] || die "нет страницы админки"
    grep -q 'lock-data' "$NEW/admin/index.html" || die "админка не закрыта логином и паролем"
    if grep -rl 'crown.deford.ru' "$NEW" --include='*.html' --include='*.js' --include='*.xml' | head -1 | grep -q .; then die "в сборке адреса стенда"; fi

    rm -rf "$PREV"
    cp -al "$LIVE" "$PREV" 2>/dev/null || cp -a "$LIVE" "$PREV"
    rsync -a --delete "$NEW/" "$LIVE/"
    rm -rf "$NEW"
    printf '{"sha":"%s","at":"%s","pages":%s,"ok":true}\n' "$sha" "$(date -u +%FT%TZ)" "$pages" > "$STATE"
    say "выложено $sha, страниц $pages, $size МБ"
    ;;
  fail)
    printf '{"sha":"%s","at":"%s","ok":false}\n' "$sha" "$(date -u +%FT%TZ)" > "$STATE"
    say "сборка $sha упала"
    ;;
  state)
    cat "$STATE" 2>/dev/null || echo '{}'
    ;;
  rollback)
    [ -d "$PREV" ] || die "предыдущей сборки нет"
    rsync -a --delete "$PREV/" "$LIVE/"
    say "откат на предыдущую сборку"
    ;;
  *)
    die "неизвестная команда: ${cmd:-пусто} (install <sha> | fail <sha> | state | rollback)"
    ;;
esac
