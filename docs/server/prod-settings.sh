#!/bin/bash
# Настройки боевого экземпляра ALEX KROWN (после prod-instance.sh). Запускать на сервере.
#
# 1. Секреты (боевой ключ ЮKassa, токен бота заявок) переносятся из базы стенда строкой как есть –
#    зашифрованными. Ключ шифрования у экземпляров общий (prod-instance.sh), значения никому не
#    показываются и в файлы не попадают.
# 2. Настройки: заказы, уровни и бонусы – как на стенде; уведомления – только Telegram (писем у
#    боевого экземпляра нет); оплата – боевая ЮKassa с чеками 54-ФЗ.
set -euo pipefail
cd /opt/shop-alexkrown

cli() { docker exec -i shop-ak-prod-api node apps/api/src/shop-cli.ts "$@"; }

echo "=== 1. Секреты из базы стенда ==="
NAMES="'payments.yookassa.secret_key','notifications.telegram.bot_token'"
# строка как есть: имя, зашифрованное значение, iv, тег и номер ключа в base64 (значений не видно)
docker exec shop-ak-db sh -lc "psql -U \$POSTGRES_USER -d \$POSTGRES_DB -At -c \"COPY (SELECT name, encode(ciphertext,'base64'), encode(iv,'base64'), encode(tag,'base64'), key_id FROM kernel.secrets WHERE name IN ($NAMES)) TO STDOUT WITH (FORMAT csv)\"" > /tmp/ak-secrets.csv
test -s /tmp/ak-secrets.csv
sed -E "s/^([^,]+),([^,]+),([^,]+),([^,]+),([^,]+)\r?$/INSERT INTO kernel.secrets (name, ciphertext, iv, tag, key_id) VALUES ('\1', decode('\2','base64'), decode('\3','base64'), decode('\4','base64'), '\5') ON CONFLICT (name) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, iv = EXCLUDED.iv, tag = EXCLUDED.tag, key_id = EXCLUDED.key_id, updated_at = now();/" /tmp/ak-secrets.csv > /tmp/ak-secrets.sql
grep -c "INSERT INTO kernel.secrets" /tmp/ak-secrets.sql
docker cp /tmp/ak-secrets.sql shop-ak-prod-db:/tmp/ak-secrets.sql >/dev/null
docker exec shop-ak-prod-db sh -lc "psql -U \$POSTGRES_USER -d \$POSTGRES_DB -q -f /tmp/ak-secrets.sql && rm -f /tmp/ak-secrets.sql"
rm -f /tmp/ak-secrets.sql /tmp/ak-secrets.csv
cli secrets list

echo "=== 2. Настройки: заказы, уровни, бонусы ==="
echo '{"returnDays": 1, "baseCashbackBp": "500", "paymentMinutes": 10080, "paymentConfirmation": "shop"}' | cli settings set orders
echo '{"levels": [{"id": "silver", "title": "Silver", "minSpend": "0", "cashbackBp": "500"}, {"id": "gold", "title": "Gold", "minSpend": "5000000", "cashbackBp": "700"}, {"id": "black", "title": "Black", "minSpend": "15000000", "cashbackBp": "1000"}], "period": {"kind": "all"}}' | cli settings set tiers
echo '{"pointValue": "100", "maxRedeemBp": "3000", "signupBonus": "500", "subscribeBonus": "0", "expireAfterDays": null}' | cli settings set bonus

echo "=== 3. Уведомления: только Telegram (писем у боевого экземпляра нет) ==="
echo '{"email": {"to": ["alexkrowncom@yandex.ru"], "events": ["order.placed"], "enabled": false}, "telegram": {"events": ["order.placed", "order.paid", "order.cancelled", "order.attention"], "apiBase": "https://api.telegram.org:8443", "chatIds": ["-5427535878"], "enabled": true}}' | cli settings set notifications

echo "=== 4. Оплата: боевая ЮKassa с чеками 54-ФЗ ==="
echo '{"active": "yookassa", "returnPath": "/checkout-paid/", "receipts": {"enabled": true, "vatCode": 1, "paymentSubject": "commodity", "deliverySubject": "service"}, "gateways": [{"provider": "yookassa", "mode": "live", "shopId": "372989"}]}' | cli settings set payments

echo "=== 5. Проверки (денег не трогают) ==="
cli payments check || echo "ВНИМАНИЕ: ключи ЮKassa не приняты"
cli telegram test || echo "ВНИМАНИЕ: Telegram не ответил"
echo "=== Готово. Дальше: каталог товаров и владелец админки ==="
