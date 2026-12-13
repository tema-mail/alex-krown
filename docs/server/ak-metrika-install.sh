#!/bin/sh
# Установка службы Метрики ALEX KROWN на сервер боя (firstvds-msk). Запуск от root из папки, куда скопированы:
#   ak-metrika.py, ev/ (модули EV: gsc lead_handler metrika metrika_periods metrika_report metrika_view
#   metrika_view_ind own_counter rsa_sign ywm), ak-metrika.{service,timer,path}, ak-save.py + ak_crm.py, ak-save.service (+ запись в /opt/ak-metrika/refresh),
#   secrets/metrika.env (YANDEX_METRIKA_TOKEN, только чтение), secrets/gsc.json (ключ Search Console).
# Копия прежнего ak-save.py – в /opt/deploy-backups/alexkrown/. Caddy и контейнеры не трогает.
set -eu
SRC=$(cd "$(dirname "$0")" && pwd)
STAMP=$(date +%Y%m%d-%H%M%S)
id akmetrika >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /opt/ak-metrika --shell /usr/sbin/nologin akmetrika
install -d -o root -g root -m 755 /opt/ak-metrika /opt/ak-metrika/ev
install -d -o akmetrika -g akmetrika -m 755 /opt/ak-metrika/out
install -d -o akmetrika -g akmetrika -m 700 /opt/ak-metrika/secrets
install -d -o aksave -g akmetrika -m 2770 /opt/ak-metrika/refresh
install -m 644 "$SRC/ak-save.service" /etc/systemd/system/ak-save.service
install -o root -g root -m 644 "$SRC/ak-metrika.py" /opt/ak-metrika/ak-metrika.py
for m in gsc lead_handler metrika metrika_periods metrika_report metrika_view metrika_view_ind own_counter rsa_sign ywm; do
  install -o root -g root -m 644 "$SRC/ev/$m.py" /opt/ak-metrika/ev/$m.py
done
install -o akmetrika -g akmetrika -m 600 "$SRC/secrets/metrika.env" /opt/ak-metrika/secrets/metrika.env
install -o akmetrika -g akmetrika -m 600 "$SRC/secrets/gsc.json" /opt/ak-metrika/secrets/gsc.json
install -m 644 "$SRC/ak-metrika.service" "$SRC/ak-metrika.timer" "$SRC/ak-metrika.path" /etc/systemd/system/
mkdir -p /opt/deploy-backups/alexkrown
cp -p /usr/local/sbin/ak-save.py "/opt/deploy-backups/alexkrown/ak-save.py.$STAMP"
install -o root -g root -m 755 "$SRC/ak-save.py" /usr/local/sbin/ak-save.py
# ak_crm.py – этапы заявок, статусы продаж, комментарии (11.12.2026); ak-save.py без него не стартует
install -o root -g root -m 644 "$SRC/ak_crm.py" /usr/local/sbin/ak_crm.py
# ak_shop.py – «Отправлен/Доставлен» из карточки продажи в магазин (13.12.2026); ak-save.py без него не стартует
install -o root -g root -m 644 "$SRC/ak_shop.py" /usr/local/sbin/ak_shop.py
systemctl daemon-reload
systemctl enable --now ak-metrika.timer ak-metrika.path
systemctl restart ak-save
echo "готово; копия ak-save: /opt/deploy-backups/alexkrown/ak-save.py.$STAMP"
