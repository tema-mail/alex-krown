#!/bin/bash
# Добавление боевого домена alex-krown.com (без ЛК) рядом со стендом crown.deford.ru.
# Стенд НЕ трогаем – он остаётся как есть, с паролем и кабинетом.
# Запускать на сервере (ssh firstvds-msk). Перед запуском:
# 1. DNS alex-krown.com + www.alex-krown.com + admin.alex-krown.com → 168.113.179.49
# 2. Подождать распространение DNS (dig alex-krown.com @8.8.8.8 → 168.113.179.49)
# 3. Положить боевую сборку (с HIDE_LK) в /opt/shop-alexkrown/dist-prod/ (сделано 07.12.2026)
# 4. Проверить что /opt/caddy/caddy-alex-krown.com.txt на месте
#
# Боевой экземпляр магазина (своя база, API с APP_ENV=prod, админка) уже поднят 07.12.2026 –
# prod-instance.sh и prod-settings.sh. Этот скрипт только открывает домен снаружи.

set -euo pipefail

CADDYFILE="/opt/caddy/Caddyfile"
BACKUP="/opt/deploy-backups/alexkrown/Caddyfile-before-prod-$(date +%Y%m%d-%H%M%S)"
TEMPLATE="/opt/caddy/caddy-alex-krown.com.txt"
DIST_PROD="/opt/shop-alexkrown/dist-prod"
COMPOSE="/opt/shop-alexkrown/compose.yml"

echo "=== Добавление боевого домена alex-krown.com ==="

# 1. Проверки
if ! dig +short alex-krown.com @8.8.8.8 | grep -q '168.113.179.49'; then
  echo "СТОП: DNS alex-krown.com не указывает на 168.113.179.49"
  echo "Текущий ответ: $(dig +short alex-krown.com @8.8.8.8)"
  exit 1
fi

if [ ! -f "$TEMPLATE" ]; then
  echo "СТОП: нет файла $TEMPLATE"
  exit 1
fi

if [ ! -d "$DIST_PROD" ] || [ ! -f "$DIST_PROD/index.html" ]; then
  echo "СТОП: нет боевой сборки в $DIST_PROD"
  exit 1
fi

# боевой экземпляр магазина: без него заказ с домена отправить некуда
for c in shop-ak-prod-api shop-ak-prod-db; do
  docker ps --filter "name=^${c}$" --format '{{.Names}}' | grep -q "$c" || { echo "СТОП: не запущен $c – сначала prod-instance.sh"; exit 1; }
done

# админка на своём поддомене: нет записи DNS – сайт всё равно откроем, но предупредим
dig +short admin.alex-krown.com @8.8.8.8 | grep -q '168.113.179.49' || echo "ПРЕДУПРЕЖДЕНИЕ: admin.alex-krown.com не указывает на сервер – боевая админка не откроется, пока владелец не добавит запись"

# 2. Бэкап Caddyfile
cp "$CADDYFILE" "$BACKUP"
echo "Бэкап: $BACKUP"

# 3. Добавить контейнер shop-ak-prod в compose.yml (если ещё нет)
if ! grep -q 'shop-ak-prod:' "$COMPOSE"; then
  # Вставить перед блоком networks:
  python3 - "$COMPOSE" <<'PYEOF'
import sys
path = sys.argv[1]
with open(path) as f:
    content = f.read()

prod_service = """
  # боевой сайт alex-krown.com (без ЛК, отдельный dist-prod)
  shop-ak-prod:
    image: nginxinc/nginx-unprivileged:1.27-alpine
    container_name: shop-ak-prod
    logging: *logging
    restart: unless-stopped
    volumes:
      - ./dist-prod:/usr/share/nginx/html:ro
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    mem_limit: 64m
    networks:
      - proxy
"""
# Вставить перед секцией networks:
content = content.replace('\nnetworks:', prod_service + '\nnetworks:')
with open(path, 'w') as f:
    f.write(content)
print("compose.yml: добавлен контейнер shop-ak-prod")
PYEOF
else
  echo "compose.yml: shop-ak-prod уже есть"
fi

# 4. Добавить блоки Caddy для alex-krown.com (не трогая crown.deford.ru)
python3 - "$CADDYFILE" "$TEMPLATE" <<'PYEOF'
import sys, re

caddyfile_path = sys.argv[1]
template_path = sys.argv[2]

with open(caddyfile_path) as f:
    caddyfile = f.read()

with open(template_path) as f:
    template = f.read()

# Проверить что блок сайта ещё не добавлен. Искать именно маркер блока: слова «alex-krown.com»
# встречаются и в комментариях (например про admin.alex-krown.com), от них проверка срабатывала впустую.
if re.search(r'(?m)^# >>> shop-ak-prod:', caddyfile):
    print("Caddy: блок shop-ak-prod уже есть в конфиге, пропускаю")
    sys.exit(0)

# Извлечь ak-urls блок из текущего crown.deford.ru
ak_match = re.search(r'(\t# >>> ak-urls.*?# <<< ak-urls)', caddyfile, re.DOTALL)
if not ak_match:
    print("ОШИБКА: блок ak-urls не найден в Caddyfile")
    sys.exit(1)

ak_urls = ak_match.group(1)
print(f"Блок ak-urls: {len(ak_urls.splitlines())} строк")

# Вставить ak-urls в шаблон вместо заглушки
new_blocks = re.sub(
    r'\t# >>> ak-urls:.*?# <<< ak-urls',
    ak_urls,
    template,
    flags=re.DOTALL
)

# Добавить в конец – стенд НЕ трогаем
caddyfile = caddyfile.rstrip() + '\n\n' + new_blocks.strip() + '\n'

with open(caddyfile_path, 'w') as f:
    f.write(caddyfile)

print("Caddy: добавлены блоки alex-krown.com и www.alex-krown.com")
PYEOF

# 5. Поднять контейнер боевого сайта
cd /opt/shop-alexkrown
docker compose up -d shop-ak-prod shop-ak-prod-admin shop-ak-prod-api
echo "Контейнеры боевого экземпляра запущены"

# 6. Перезагрузить Caddy
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
echo "Caddy перезагружен"

# 5. http → https в nginx: порт 80 держит nginx ispmanager, и без своего блока домен попадает
# в чужой server по умолчанию – посетитель уезжает на другой сайт (так и было 08.12.2026).
NGINX_CONF=/etc/nginx/conf.d/shop-ak-prod.conf
if [ -f "$NGINX_CONF" ]; then
  echo "nginx: $NGINX_CONF уже есть, пропускаю"
else
  cat > "$NGINX_CONF" <<'NGX'
# ALEX KROWN (бой): http → https кодом 301. Порт 80 держит nginx ispmanager, 443 – Caddy.
# Без этих блоков домен попадал в чужой server по умолчанию и уводил посетителя на другой сайт.
server { listen 80; listen [::]:80; server_name alex-krown.com www.alex-krown.com; location /.well-known/acme-challenge/ { return 404; } location / { return 301 https://alex-krown.com$request_uri; } }
server { listen 80; listen [::]:80; server_name admin.alex-krown.com; location /.well-known/acme-challenge/ { return 404; } location / { return 301 https://admin.alex-krown.com$request_uri; } }
NGX
  nginx -t && systemctl reload nginx && echo "nginx: http → https включён"
fi

# 7. Проверка
sleep 3
echo ""
echo "=== Проверка ==="
echo "curl -sI https://alex-krown.com | head -5:"
curl -sI https://alex-krown.com | head -5
echo ""
echo "curl -sI https://www.alex-krown.com | head -5:"
curl -sI https://www.alex-krown.com | head -5
echo ""
echo "Стенд (должен работать как раньше):"
echo "curl -sI https://crown.deford.ru | head -3:"
curl -sI https://crown.deford.ru | head -3
echo ""
echo "=== Готово ==="
echo "Бой:   https://alex-krown.com"
echo "Стенд: https://crown.deford.ru (без изменений)"
