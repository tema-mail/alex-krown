#!/bin/sh
# Заявки и заказы боевого магазина – в файл /opt/ak-prod-deploy/zayavki.json, откуда их отдаёт служба
# ak-save (вкладки «Заявки» и «Продажи» админки сайта). Запрос лежит в ak-zayavki.sql, он только читает.
# Запускается таймером ak-zayavki раз в минуту от root: сама служба ak-save ни базы, ни docker не касается.
set -eu
OUT=/opt/ak-prod-deploy/zayavki.json
TMP=$OUT.tmp
docker exec shop-ak-prod-db psql -U postgres -d shop -At -c "$(cat /usr/local/share/ak-zayavki.sql)" > "$TMP"
head -c1 "$TMP" | grep -q '\[' || { rm -f "$TMP"; echo 'ответ базы не похож на список заявок'; exit 1; }
chmod 644 "$TMP"
mv "$TMP" "$OUT"
