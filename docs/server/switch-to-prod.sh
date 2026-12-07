#!/bin/bash
# Переключение ALEX KROWN со стенда crown.deford.ru на боевой домен alex-krown.com.
# Запускать на сервере (ssh firstvds-msk). Перед запуском:
# 1. DNS alex-krown.com + www.alex-krown.com + admin.alex-krown.com → 168.113.179.49
# 2. Подождать распространение DNS (dig alex-krown.com @8.8.8.8 → 168.113.179.49)
# 3. Положить боевую сборку сайта в /opt/shop-alexkrown/dist/
# 4. Проверить что /opt/caddy/caddy-alex-krown.com.txt на месте

set -euo pipefail

CADDYFILE="/opt/caddy/Caddyfile"
BACKUP="/opt/deploy-backups/alexkrown/Caddyfile-before-prod-$(date +%Y%m%d-%H%M%S)"
TEMPLATE="/opt/caddy/caddy-alex-krown.com.txt"

echo "=== Переключение ALEX KROWN на боевой домен ==="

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

# 2. Бэкап
cp "$CADDYFILE" "$BACKUP"
echo "Бэкап: $BACKUP"

# 3. Обновить .env shop-alexkrown
sed -i 's/^AK_DOMAIN=.*/AK_DOMAIN=alex-krown.com/' /opt/shop-alexkrown/.env
echo "AK_DOMAIN=alex-krown.com в .env"

# 4. Заменить блоки Caddy: crown.deford.ru → alex-krown.com
# Извлечь блок ak-urls из текущего Caddyfile и вставить в шаблон, затем заменить в Caddyfile
python3 - "$CADDYFILE" "$TEMPLATE" <<'PYEOF'
import sys, re

caddyfile_path = sys.argv[1]
template_path = sys.argv[2]

with open(caddyfile_path) as f:
    caddyfile = f.read()

with open(template_path) as f:
    template = f.read()

# Извлечь ak-urls блок из текущего конфига (map + редиректы)
ak_match = re.search(r'(\t# >>> ak-urls.*?# <<< ak-urls)', caddyfile, re.DOTALL)
if not ak_match:
    print("ОШИБКА: блок ak-urls не найден в Caddyfile")
    sys.exit(1)

ak_urls = ak_match.group(1)
print(f"Блок ak-urls: {len(ak_urls.splitlines())} строк")

# Вставить в шаблон вместо заглушки
new_blocks = re.sub(
    r'\t# >>> ak-urls:.*?# <<< ak-urls',
    ak_urls,
    template,
    flags=re.DOTALL
)

# Удалить старые блоки из Caddyfile
caddyfile = re.sub(r'# >>> shop-ak-site:.*?# <<< shop-ak-site\n?', '', caddyfile, flags=re.DOTALL)
caddyfile = re.sub(r'# >>> shop-ak-admin:.*?# <<< shop-ak-admin\n?', '', caddyfile, flags=re.DOTALL)

# Добавить новые в конец
caddyfile = caddyfile.rstrip() + '\n\n' + new_blocks.strip() + '\n'

with open(caddyfile_path, 'w') as f:
    f.write(caddyfile)

print("Caddy: блоки crown.deford.ru заменены на alex-krown.com")
PYEOF

# 5. Перезапустить API (новый PUBLIC_ORIGIN)
cd /opt/shop-alexkrown
docker compose up -d shop-ak-api
echo "API перезапущен с PUBLIC_ORIGIN=https://alex-krown.com"

# 6. Перезагрузить Caddy
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
echo "Caddy перезагружен"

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
echo "curl -sI https://admin.alex-krown.com | head -5:"
curl -sI https://admin.alex-krown.com | head -5
echo ""
echo "=== Готово. Проверь сайт в браузере: https://alex-krown.com ==="
