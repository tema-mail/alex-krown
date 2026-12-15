#!/bin/bash
# Боевой экземпляр магазина ALEX KROWN рядом со стендом (решение владельца 07.12.2026).
# Стенд crown.deford.ru не трогаем: у боевого своя база, свой API с APP_ENV=prod, своя админка
# и свой код в app-prod (там чеки 54-ФЗ). Запускать на сервере: ssh firstvds-msk, bash prod-instance.sh
#
# Что делает: секреты боевого экземпляра (ключ шифрования – тот же, что у стенда, чтобы перенести
# боевой ключ ЮKassa и токен бота, не раскрывая их), контейнеры shop-ak-prod-{db,api,admin},
# миграции, pg-boss. Настройки и наполнение – следующими шагами (prod-settings.sh).
#
# Писем у боевого экземпляра нет совсем: MAIL_SINK не задан (в боевом магазине перехватчик писем
# запрещён, а домена отправителя у бренда пока нет). Кабинет на бою скрыт, коды входа не нужны,
# уведомления о заказах идут в Telegram.
set -euo pipefail

DIR=/opt/shop-alexkrown
cd "$DIR"

echo "=== 1. Бэкап compose.yml ==="
mkdir -p /opt/deploy-backups/alexkrown
cp compose.yml "/opt/deploy-backups/alexkrown/compose-before-prod-$(date +%Y%m%d-%H%M%S).yml"

echo "=== 2. Секреты боевого экземпляра ==="
umask 077
mkdir -p secrets-prod/db secrets-prod/api secrets-prod/migrate pgdata-prod
for f in db_super_password db_owner_password db_app_password; do
  [ -s "secrets-prod/db/$f" ] || openssl rand -hex 24 > "secrets-prod/db/$f"
done
printf 'postgres://shop_app:%s@shop-ak-prod-db:5432/shop' "$(cat secrets-prod/db/db_app_password)" > secrets-prod/api/db_app_url
printf 'postgres://shop_owner:%s@shop-ak-prod-db:5432/shop' "$(cat secrets-prod/db/db_owner_password)" > secrets-prod/migrate/db_owner_url
# ключ шифрования секретов – общий со стендом: иначе боевой ключ ЮKassa и токен бота пришлось бы
# расшифровывать и вводить заново (сейчас они переносятся строкой базы, не показываясь никому)
cp -n secrets/api/secrets_key secrets-prod/api/secrets_key
for f in email_hmac_key login_code_key staff_totp_key staff_recovery_key; do
  [ -s "secrets-prod/api/$f" ] || openssl rand -hex 32 > "secrets-prod/api/$f"
done
chown 70:70 secrets-prod/db/* pgdata-prod && chmod 400 secrets-prod/db/*
chown 1000:1000 secrets-prod/api/* secrets-prod/migrate/* && chmod 400 secrets-prod/api/* secrets-prod/migrate/*
chmod 700 secrets-prod && chmod 755 secrets-prod/db secrets-prod/api secrets-prod/migrate

echo "=== 3. Контейнеры боевого экземпляра в compose.yml ==="
python3 -I - "$DIR/compose.yml" <<'PYEOF'
import sys

path = sys.argv[1]
content = open(path, encoding="utf-8").read()
if "shop-ak-prod-api:" in content:
    print("compose.yml: боевой экземпляр уже описан")
    raise SystemExit(0)

prod = """
  # ---------- боевой экземпляр alex-krown.com (решение владельца 07.12.2026) ----------
  # Своя база и свой API с APP_ENV=prod: боевой режим банка разрешён только в нём. Стенд остаётся
  # как есть. Код – ./app-prod (там чеки 54-ФЗ и патч гостевого заказа), писем нет (MAIL_SINK не задан).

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

  shop-ak-prod-admin:
    image: nginxinc/nginx-unprivileged:1.27-alpine
    container_name: shop-ak-prod-admin
    logging: *logging
    restart: unless-stopped
    volumes:
      - ./admin-dist-prod:/usr/share/nginx/html:ro
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    mem_limit: 32m
    networks:
      - proxy

  shop-ak-prod-db:
    image: postgres:18-alpine
    container_name: shop-ak-prod-db
    logging: *logging
    restart: unless-stopped
    environment:
      POSTGRES_DB: shop
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD_FILE: /run/secrets/db_super_password
    command: ["postgres", "-c", "shared_buffers=64MB", "-c", "max_connections=20", "-c", "log_min_duration_statement=1000"]
    volumes:
      - ./pgdata-prod:/var/lib/postgresql
      - ./db-init.sh:/docker-entrypoint-initdb.d/10-roles.sh:ro
      - ./db-init.sql:/opt/db-init/db-init.sql:ro
      - ./secrets-prod/db:/run/secrets:ro
    security_opt:
      - no-new-privileges:true
    mem_limit: 256m
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres -d shop"]
      interval: 5s
      timeout: 5s
      retries: 20
    networks:
      - internal

  shop-ak-prod-api:
    build:
      context: ./app-prod
      dockerfile: ../api.Dockerfile
    container_name: shop-ak-prod-api
    logging: *logging
    restart: unless-stopped
    environment:
      APP_ENV: prod
      SHOP_ID: alexkrown
      APP_VERSION: ${APP_VERSION_PROD:-prod}
      PORT: "3000"
      DATABASE_URL_FILE: /run/secrets/db_app_url
      SECRETS_KEY_FILE: /run/secrets/secrets_key
      EMAIL_HMAC_KEY_FILE: /run/secrets/email_hmac_key
      LOGIN_CODE_KEY_FILE: /run/secrets/login_code_key
      STAFF_TOTP_KEY_FILE: /run/secrets/staff_totp_key
      STAFF_RECOVERY_KEY_FILE: /run/secrets/staff_recovery_key
      PUBLIC_ORIGIN: https://alex-krown.com
      PUBLIC_ADMIN_ORIGIN: https://admin.alex-krown.com
      # писем нет: в боевом магазине перехватчик запрещён, домена отправителя у бренда пока нет.
      # Кабинет на бою скрыт, коды входа не нужны; о заказах уведомляет Telegram.
    volumes:
      - ./secrets-prod/api:/run/secrets:ro
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    mem_limit: 256m
    depends_on:
      shop-ak-prod-db:
        condition: service_healthy
    networks:
      - proxy
      - internal
"""
content = content.replace("\nnetworks:", prod + "\nnetworks:")
open(path, "w", encoding="utf-8").write(content)
print("compose.yml: боевой экземпляр добавлен (shop-ak-prod, -admin, -db, -api)")
PYEOF

echo "=== 4. База, миграции, pg-boss ==="
docker compose up -d --wait shop-ak-prod-db >/dev/null
docker compose build shop-ak-prod-api >/dev/null
docker compose run --rm --no-deps -v "$DIR/secrets-prod/migrate:/run/migrate:ro" -e DATABASE_URL_FILE=/run/migrate/db_owner_url shop-ak-prod-api node apps/api/src/migrate.ts
docker compose run --rm --no-deps -v "$DIR/secrets-prod/migrate:/run/migrate:ro" -e DATABASE_URL_FILE=/run/migrate/db_owner_url shop-ak-prod-api node apps/api/src/pgboss-install.ts

echo "=== 5. API, админка, сайт ==="
mkdir -p dist-prod && chmod -R a+rX dist-prod admin-dist admin-dist-prod
docker compose up -d shop-ak-prod-api shop-ak-prod-admin >/dev/null
docker ps --filter name=shop-ak-prod --format '{{.Names}} {{.Status}}'
echo "=== Готово. Дальше: prod-settings.sh (настройки, каталог, секреты, владелец админки) ==="
