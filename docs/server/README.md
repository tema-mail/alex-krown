# Заказ без входа (стенд, 25.11.2026)
- API: ПЕРЕНЕСЕНО в shop-modules 08.12.2026 – `apps/api/src/routes/guest-orders.ts`, регистрация в server.ts, `GUEST_COOKIE` в payments.ts. Копия `guest-orders.ts.txt` здесь – история (как было на сервере до переноса); править надо shop-modules и выкладывать API оттуда.
- Сайт: ПЕРЕНЕСЕНО в исходники 02.12.2026 – `src/v1/islands/Order.tsx` и `OrderPaid.tsx`. Серверный путь включает `API_MODE` (`PUBLIC_LOYALTY=api`): вошедший – через движок кабинета, гость – POST `/api/guest-orders`; экран «Спасибо за заказ!», текст менеджеру и кнопки «Отправить в Telegram» остались только демо-сборке Pages. Ключ попытки (`attempt` в Order.tsx) держит номер заказа и хвост ключа, пока покупатель не изменил состав, получателя или баллы – повтор после сбоя возвращает тот же заказ; 4xx кроме 429 сбрасывает попытку.
- `scripts/stand-guest-checkout.py` – правка собранных бандлов на стенде (akfix2), нужна была до переноса. После выкладки из исходников она больше не нужна: бандлы Order/OrderPaid собираются уже с этим кодом.

# Две службы боевой выкладки (08.12.2026)
- `ak-save` – сохранение из админки сайта: проверяет вход по зашифрованной странице админки,
  кладёт правку коммитом в репозиторий. Клон – `/opt/ak-save/repo`, ключ пуша – `/opt/ak-save/repo-key`.
  Этапы заявок, статусы продаж и комментарии – `POST /ak-save/crm`, модуль `/usr/local/sbin/ak_crm.py`
  (ставить вместе с ak-save.py, без него служба не стартует), данные – `/opt/ak-save/crm.json` (600, битый файл откладывается в `.broken-*`).
  «Отправлен» и «Доставлен» служба тут же отмечает в магазине – модуль `/usr/local/sbin/ak_shop.py` (тоже обязателен),
  служебный вход робота-сотрудника магазина – `/opt/ak-save/shop-robot` (почта и пароль двумя строками, 600, aksave).
- `ak-prod-pull` (таймер, раз в 15 секунд) + `ak-deploy.sh` – забирают готовую боевую папку из файла
  релиза `boevaya-posledniaya` и выкладывают её в `/opt/shop-alexkrown/dist-prod`.
  Прошлая папка – `/opt/ak-prod-deploy/prev`, откат – `ak-deploy.sh rollback`.
- Ключ выкладки `akdeploy` (forced command в authorized_keys) нужен только для ручной отправки
  папки со стороны; обычный путь – таймер. Подробности – docs/БОЕВАЯ-ВЫКЛАДКА.md.

# Метрика для админки – служба ak-metrika (11.12.2026)
- Сбор – `scripts/ak-metrika.py` кодом EV (модули в `/opt/ak-metrika/ev`), итог `/opt/ak-metrika/out/metrika.json`,
  отдаёт ak-save: `GET /ak-save/metrika`, кнопка «Обновить» – `POST /ak-save/metrika/refresh` (флаг `/opt/ak-metrika/refresh/flag`).
- Запуск: `ak-metrika.timer` (каждый день 05:30 МСК) и `ak-metrika.path` (флаг кнопки), пользователь akmetrika, MemoryMax=300M.
- Секреты: `/opt/ak-metrika/secrets/metrika.env` (токен Метрики только на чтение), `gsc.json` (Search Console), 600.
- «Заявки – все» – заказы магазина из `/opt/ak-prod-deploy/zayavki.json` (таймер ak-zayavki), не цель Метрики.
- Установка/обновление – `ak-metrika-install.sh` (от root из папки с файлами), вручную – `systemctl start ak-metrika`, журнал – `journalctl -u ak-metrika`.
