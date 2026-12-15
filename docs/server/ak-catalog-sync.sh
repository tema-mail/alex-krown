#!/bin/sh
# Каталог и правила бонусов боевого магазина = как на сайте (09.12.2026, правила – 15.12.2026).
#
# Правка цены в админке сайта уезжает на бой автовыкладкой (ak-prod-pull → ak-deploy.sh), но заказ
# и оплату считает сервер магазина по своему каталогу, а он до этой службы обновлялся только полной
# выкладкой с рабочей машины. Из-за этого товар, которому владелец поставила 1 ₽, ушёл в заказ
# по старой цене 3 790 ₽.
#
# Служба раз в минуту смотрит файл каталога в выложенной папке сайта и, когда он изменился,
# отдаёт его боевому API командой `catalog import` (позиция «товар:размер», цена размера;
# убранные с сайта снимаются с продажи). Запускается на сервере от root – нужен docker.
set -eu

DIR=/opt/shop-alexkrown
FILE=$DIR/dist-prod/server-catalog.json
STATE=/opt/ak-prod-deploy/catalog-hash
LOG=/opt/ak-prod-deploy/deploy.log
LOCK=/opt/ak-prod-deploy/catalog.lock
MIN=500 # позиций в каталоге сейчас ~880; меньше этого – сборка неполная, не трогаем сервер

say() { echo "$*"; echo "$(date -u +%FT%TZ) каталог: $*" >> "$LOG"; }
die() { say "ОШИБКА: $*"; exit 1; }

exec 9>"$LOCK"
flock -n 9 || exit 0

# Правила бонусной программы (15.12.2026, владелец: «в бонусах настройку системы лояльности – названия статусов,
# процент начисления и порог перехода»): вкладка «Бонусы» пишет src/data/v1/loyalty.json, сборка делает из него
# server-loyalty.json (src/pages/v1/server-loyalty.json.ts), здесь – три настройки боевому API, когда файл изменился.
# Сервер сам проверяет правила (строгие схемы shop-modules): неверные не запишутся. Сбой правил каталог не держит.
LFILE=$DIR/dist-prod/server-loyalty.json
LSTATE=/opt/ak-prod-deploy/loyalty-hash
loyalty() {
  [ -s "$LFILE" ] || return 0
  lhash=$(sha256sum "$LFILE" | cut -c1-16)
  [ "$lhash" = "$(cat "$LSTATE" 2>/dev/null || true)" ] && return 0
  # сервер эти правила уже отклонял – не повторяем раз в минуту (каждая запись – новая версия настроек), ждём правки
  [ "$lhash" = "$(cat "$LSTATE.failed" 2>/dev/null || true)" ] && return 0
  for m in tiers bonus orders; do
    python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1], encoding="utf-8")); print(json.dumps(d[sys.argv[2]], ensure_ascii=False))' "$LFILE" "$m" \
      | (cd "$DIR" && docker compose run --rm -T --no-deps shop-ak-prod-api node apps/api/src/shop-cli.ts settings set "$m") >/dev/null \
      || { echo "$lhash" > "$LSTATE.failed"; echo "$(date -u +%FT%TZ) правила: ОШИБКА – сервер не принял «$m» ($lhash), до новой правки не повторяю" >> "$LOG"; return 0; }
  done
  echo "$lhash" > "$LSTATE"
  echo "$(date -u +%FT%TZ) правила: статусы, баллы и заказы обновлены на сервере ($lhash)" >> "$LOG"
}
loyalty

[ -s "$FILE" ] || exit 0 # сборки с этим файлом ещё нет – ждём следующей

count=$(python3 -I - "$FILE" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding='utf-8'))
assert isinstance(d, list) and d, 'каталог не список'
for x in d:
    assert isinstance(x.get('id'), str) and ':' in x['id'], 'позиция без id'
    assert isinstance(x.get('title'), str) and x['title'], 'позиция без названия'
    assert isinstance(x.get('priceRub'), int) and x['priceRub'] > 0, 'позиция без цены'
print(len(d))
PY
) || die "файл каталога не разобран"
[ "$count" -ge "$MIN" ] || die "позиций всего $count – сборка неполная"

hash=$(sha256sum "$FILE" | cut -c1-16)
[ "$hash" = "$(cat "$STATE" 2>/dev/null || true)" ] && exit 0

cd "$DIR"
docker compose run --rm -T --no-deps shop-ak-prod-api node apps/api/src/shop-cli.ts catalog import < "$FILE" \
  || die "сервер магазина каталог не принял ($hash)"
echo "$hash" > "$STATE"
say "сервер магазина обновлён: $count позиций ($hash)"
