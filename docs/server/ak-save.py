#!/usr/bin/env python3
"""Сохранение из админки сайта ALEX KROWN без ключа GitHub.

Админка (страница /admin/ боевого сайта) присылает сюда товары, каталоги, бонусы и фото, а также
читает отсюда заявки и заказы магазина (`GET /ak-save/zayavki`, фиксированный запрос только на чтение)
и раздел «Метрика» (`GET /ak-save/metrika` – итог службы ak-metrika, `POST /ak-save/metrika/refresh` – кнопка «Обновить»).
Этапы заявок, статусы продаж и комментарии к заказам – `POST /ak-save/crm` (модуль ak_crm.py, с 11.12.2026);
«Отправлен» и «Доставлен» служба тут же отмечает и в магазине (модуль ak_shop.py, с 13.12.2026).
Промокоды раздела «Бонусы» – `GET /ak-save/promo` и `POST /ak-save/promo` (с 15.12.2026): живут в базе магазина,
служба только передаёт их в API админки магазина под входом робота (ak_shop.py), в репозиторий их не пишет.
Служба проверяет логин и пароль входа в админку, кладёт правку коммитом в tema-mail/alex-krown
(ветка main) – дальше Actions собирают боевую папку, а таймер ak-prod-pull выкладывает её на сайт.

Логин и пароль проверяются по самой странице админки: она зашифрована связкой ключей (lock-admin.mjs),
и если пара открывает коробку – вход настоящий. Поэтому паролей служба не хранит, а новые входы
(СВЕРХ, супер админ) начинают работать сами после пересборки сайта.

Запуск – systemd (ak-save.service), слушает 127.0.0.1:8793, наружу отдаёт Caddy на /ak-save/*.
"""
import base64
import hashlib
import json
import os
import re
import subprocess
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

import ak_crm
import ak_shop

REPO_DIR = os.environ.get('AK_REPO', '/opt/ak-save/repo')
BRANCH = 'main'
ADMIN_HTML = os.environ.get('AK_ADMIN_HTML', '/opt/shop-alexkrown/dist-prod/admin/index.html')
STATE = os.environ.get('AK_STATE', '/opt/ak-prod-deploy/state.json')
# заявки и заказы магазина: файл обновляет таймер ak-zayavki (root), служба только читает
ZAYAVKI = os.environ.get('AK_ZAYAVKI', '/opt/ak-prod-deploy/zayavki.json')
# Метрика: итог собирает служба ak-metrika (таймер раз в сутки); «Обновить» кладёт флаг, его ждёт ak-metrika.path
METRIKA = os.environ.get('AK_METRIKA', '/opt/ak-metrika/out/metrika.json')
METRIKA_FLAG = os.environ.get('AK_METRIKA_FLAG', '/opt/ak-metrika/refresh/flag')
METRIKA_PAUSE = 180  # кнопку – не чаще раза в 3 минуты: сбор идёт ~1,5 минуты, квота Метрики общая
METRIKA_FLAG_TTL = 15 * 60  # флаг старше 15 минут – служба его не забрала (не установлена, упала): не «идёт»
PORT = int(os.environ.get('AK_PORT', '8793'))
# адрес шлюза сети docker: служба видна Caddy и самому серверу, из интернета – нет
BIND = os.environ.get('AK_BIND', '172.18.0.1')

# что админке разрешено менять (всё остальное – только через разработчика)
ALLOW_FILES = {'src/data/v1/products.json', 'src/data/v1/sections.json', 'src/data/v1/loyalty.json'}
ALLOW_DIRS = ('public/v1/img/', 'public/v1/og/', 'public/v1/video/p/')  # видео товаров – с 11.12.2026
MAX_BODY = 40 * 1024 * 1024
MAX_FILES = 80

_ok_creds: dict[str, float] = {}      # отпечаток пары → до какого времени считать её проверенной
_bad: dict[str, list[float]] = {}     # неудачные попытки по адресу
_git_lock = threading.Lock()
_head: dict[str, float | str] = {'sha': '', 'at': 0.0}   # свежесть ветки смотрим не чаще раза в 15 секунд


# ── вход: пара логин+пароль открывает зашифрованную страницу админки ────────────────────────────
def _boxes() -> list[dict]:
    html = open(ADMIN_HTML, encoding='utf-8').read()
    out = []
    for m in re.finditer(r'<script type="application/json" id="lock-data">(.*?)</script>', html, re.S):
        try:
            out.append(json.loads(m.group(1)))
        except ValueError:
            pass
    return out


def _opens(box: dict, login: str, password: str) -> bool:
    secret = f'{login}\n{password}'.encode()
    iters = int(box.get('iter', 310000))
    data = base64.b64decode(box['data'])
    for k in box.get('keys', []):
        try:
            kek = hashlib.pbkdf2_hmac('sha256', secret, base64.b64decode(k['salt']), iters, 32)
            key = AESGCM(kek).decrypt(base64.b64decode(k['iv']), base64.b64decode(k['key']), None)
            AESGCM(key).decrypt(base64.b64decode(box['iv']), data, None)
            return True
        except Exception:
            continue
    if 'salt' in box:  # старая коробка v2 – один вход
        try:
            key = hashlib.pbkdf2_hmac('sha256', secret, base64.b64decode(box['salt']), iters, 32)
            AESGCM(key).decrypt(base64.b64decode(box['iv']), data, None)
            return True
        except Exception:
            return False
    return False


def check_login(login: str, password: str) -> bool:
    if not login or not password:
        return False
    mark = hashlib.sha256(f'{login}\n{password}'.encode()).hexdigest()
    if _ok_creds.get(mark, 0) > time.time():
        return True
    for box in _boxes():
        if _opens(box, login, password):
            _ok_creds[mark] = time.time() + 1800
            return True
    return False


def too_many(ip: str) -> bool:
    now = time.time()
    tries = [t for t in _bad.get(ip, []) if now - t < 300]
    _bad[ip] = tries
    return len(tries) >= 10


def note_bad(ip: str) -> None:
    _bad.setdefault(ip, []).append(time.time())


# ── репозиторий ─────────────────────────────────────────────────────────────────────────────────
def git(*args: str, data: bytes | None = None) -> str:
    r = subprocess.run(['git', '-C', REPO_DIR, *args], input=data, capture_output=True, timeout=300)
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).decode('utf-8', 'replace')[:400])
    return r.stdout.decode('utf-8', 'replace')


def refresh() -> None:
    git('fetch', '--quiet', 'origin', BRANCH)
    git('reset', '--quiet', '--hard', f'origin/{BRANCH}')
    git('clean', '-qfd')


def allowed(path: str) -> bool:
    if path.startswith('/') or '..' in path.split('/') or not re.fullmatch(r'[\w./-]+', path):
        return False
    return path in ALLOW_FILES or path.startswith(ALLOW_DIRS)


def save(files: list[dict], message: str, login: str) -> str:
    with _git_lock:
        for attempt in (1, 2):
            refresh()
            for f in files:
                p = os.path.join(REPO_DIR, f['path'])
                os.makedirs(os.path.dirname(p), exist_ok=True)
                if 'base64' in f:
                    open(p, 'wb').write(base64.b64decode(f['base64']))
                else:
                    text = f.get('text', '')
                    if f['path'].endswith('.json'):
                        json.loads(text)  # битый JSON на сайт не уедет
                    open(p, 'w', encoding='utf-8').write(text)
                # --sparse: фото лежат вне «разреженной» выборки клона (в рабочей папке только данные каталога)
                git('add', '--sparse', '--', f['path'])
            if not git('status', '--porcelain').strip():
                return git('rev-parse', 'HEAD').strip()
            git('-c', f'user.name=Админка ALEX KROWN ({login})',
                '-c', 'user.email=admin@alex-krown.com',
                'commit', '--quiet', '-m', message)
            try:
                git('push', '--quiet', 'origin', f'HEAD:{BRANCH}')
                return git('rev-parse', 'HEAD').strip()
            except RuntimeError:
                if attempt == 2:
                    raise
    raise RuntimeError('не сохранилось')


def zayavki() -> dict:
    """Заявки и заказы магазина из файла таймера: список и время, когда его собрали."""
    data = json.load(open(ZAYAVKI, encoding='utf-8'))
    at = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(os.path.getmtime(ZAYAVKI)))
    return {'orders': ak_crm.merge(data), 'at': at}


def crm_change(body, login: str) -> tuple[int, dict]:
    """Правка заказа из админки: номер должен быть в текущем списке заказов."""
    orders = json.load(open(ZAYAVKI, encoding='utf-8'))
    known = {str(o.get('num')) for o in orders}
    code, out = ak_crm.apply(body, login, known)
    # «Отправлен» / «Доставлен» – и в магазин: по его статусу начисляются баллы (ak_shop.py, 13.12.2026)
    if code == 200 and isinstance(body, dict) and body.get('kind') == 'status':
        order = next((o for o in orders if str(o.get('num')) == out['num']), None)
        shop = ak_shop.sync(order, str(body.get('value'))) if order else None
        if shop:
            out['shop'] = shop
    return code, out


PROMO_MAX_BODY = 20_000


# Правила бренда для любого промокода (владелец 15.12.2026): «2 раза промокод нельзя вводить на один аккаунт» –
# один раз на покупателя (по телефону, shop-modules routes/orders.ts и guest-orders.ts); «нельзя, чтобы промокод
# ввести и баллы списать» – без оплаты баллами. Ставятся здесь, а не только в админке: запрос мимо формы их не снимет.
PROMO_RULES = {'perCustomerLimit': 1, 'combineWithBonuses': False}


def promo_change(body, login: str) -> tuple[int, dict]:
    """Промокод из админки: {id?, promo} – создать или изменить, {delete: id} – удалить. Параметры проверяет магазин."""
    if not isinstance(body, dict):
        return 400, {'error': 'не разобрать запрос'}
    try:
        if 'delete' in body:
            ak_shop.promo_delete(str(body['delete']))
            print(f'промокод {body["delete"]} удалён – {login}', flush=True)
            return 200, {'deleted': str(body['delete'])}
        promo, promo_id = body.get('promo'), body.get('id')
        if not isinstance(promo, dict) or (promo_id is not None and not isinstance(promo_id, str)):
            return 400, {'error': 'не разобрать запрос'}
        saved = ak_shop.promo_save(promo_id, {**promo, **PROMO_RULES})
        print(f'промокод {saved} {"изменён" if promo_id else "создан"} – {login}', flush=True)
        return 200, {'id': saved}
    except ak_shop.ShopError as e:
        return 400, {'error': str(e)}


def metrika(since: str = '') -> dict:
    """Итог сбора Метрики и идёт ли сейчас обновление (флаг кнопки ещё не снят службой или сбор занят).
    since – время итога, который уже есть у админки: не изменился – короткий ответ same без вкладок
    (страница показывает Метрику сразу из своего кэша и только сверяется с сервером, 11.12.2026)."""
    try:
        data = json.load(open(METRIKA, encoding='utf-8'))
        if not isinstance(data, dict):
            raise ValueError('не объект')
    except FileNotFoundError:
        data = {'views': {}, 'fetched_at': None}
    except ValueError:
        data = {'views': {}, 'fetched_at': None, 'last_error': 'итог сбора повреждён – нажмите «Обновить»'}
    data['running'] = _flag_fresh() or _metrika_busy()
    if since and data.get('fetched_at') and since == data['fetched_at']:
        return {'same': True, 'fetched_at': data['fetched_at'], 'running': data['running'], 'last_error': data.get('last_error')}
    return data


def _flag_fresh(now: float | None = None) -> bool:
    """Флаг кнопки есть и не старше METRIKA_FLAG_TTL."""
    try:
        age = (time.time() if now is None else now) - os.path.getmtime(METRIKA_FLAG)
    except OSError:
        return False
    return age < METRIKA_FLAG_TTL


def _metrika_busy() -> bool:
    """Сбор держит замок .ak-metrika.lock рядом с итогом – если его не взять, сбор идёт."""
    import fcntl
    try:
        with open(os.path.join(os.path.dirname(METRIKA), '.ak-metrika.lock')) as f:
            try:
                fcntl.flock(f, fcntl.LOCK_SH | fcntl.LOCK_NB)
                return False
            except BlockingIOError:
                return True
    except OSError:
        return False


def metrika_refresh(now: float | None = None) -> tuple[int, dict]:
    """Кнопка «Обновить»: флаг для ak-metrika.path. Не чаще раза в METRIKA_PAUSE секунд."""
    now = time.time() if now is None else now
    try:
        last = os.path.getmtime(METRIKA_FLAG + '.last')
    except OSError:
        last = 0.0
    if _flag_fresh(now) or _metrika_busy():
        return 202, {'ok': True, 'running': True, 'note': 'обновление уже идёт'}
    if now - last < METRIKA_PAUSE:
        wait = int(METRIKA_PAUSE - (now - last)) + 1
        return 429, {'error': f'Метрику только что обновляли – повторить можно через {wait} с'}
    for f in (METRIKA_FLAG + '.last', METRIKA_FLAG):
        with open(f, 'w') as fh:
            fh.write(str(int(now)))
    return 202, {'ok': True, 'running': True}


def state(sha: str = '') -> dict:
    out = {'head': '', 'deployed': '', 'at': '', 'done': False, 'failed': False}
    try:
        if time.time() - float(_head['at']) > 15:
            with _git_lock:
                git('fetch', '--quiet', 'origin', BRANCH)
                _head['sha'] = git('rev-parse', f'origin/{BRANCH}').strip()
                _head['at'] = time.time()
        out['head'] = str(_head['sha'])
    except Exception:
        pass
    last_sha, last_ok = '', True
    try:
        s = json.load(open(STATE, encoding='utf-8'))
        last_sha, last_ok = s.get('sha', ''), bool(s.get('ok', True))
        out['at'] = s.get('at', '')
    except Exception:
        pass
    out['deployed'] = last_sha if last_ok else ''
    out['failed'] = bool(sha) and not last_ok and sha == last_sha
    # правка уже на сайте, если выложен её коммит или любой следующий за ним
    if sha and out['deployed']:
        if sha == out['deployed']:
            out['done'] = True
        else:
            try:
                with _git_lock:
                    subprocess.run(['git', '-C', REPO_DIR, 'merge-base', '--is-ancestor', sha, out['deployed']],
                                   check=True, capture_output=True, timeout=60)
                out['done'] = True
            except Exception:
                out['done'] = False
    return out


# ── сервер ──────────────────────────────────────────────────────────────────────────────────────
class Handler(BaseHTTPRequestHandler):
    server_version = 'ak-save'
    sys_version = ''
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *a):  # в журнал – без тел запросов и без паролей
        print(f'{self.address_string()} {fmt % a}', flush=True)

    def send_json(self, code: int, body: dict) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode()
        if code >= 400:
            self.close_connection = True  # тело запроса могли не дочитать – соединение не переиспользуем
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(raw)

    def who(self) -> str | None:
        head = self.headers.get('Authorization', '')
        if not head.startswith('Basic '):
            return None
        try:
            login, _, password = base64.b64decode(head[6:]).decode('utf-8').partition(':')
        except Exception:
            return None
        ip = self.headers.get('X-Forwarded-For', self.client_address[0]).split(',')[0].strip()
        if too_many(ip):
            return None
        if check_login(login.strip(), password):
            return login.strip()
        note_bad(ip)
        return None

    def path_only(self) -> tuple[str, dict]:
        path, _, query = self.path.partition('?')
        path = re.sub(r'^/ak-save', '', path).rstrip('/') or '/'
        args = {}
        for part in query.split('&'):
            if '=' in part:
                k, v = part.split('=', 1)
                args[k] = urllib.parse.unquote(v)
        return path, args

    def do_GET(self) -> None:
        path, args = self.path_only()
        if path == '/zhiv':
            return self.send_json(200, {'ok': True})
        login = self.who()
        if not login:
            return self.send_json(401, {'error': 'Нужен вход в админку'})
        if path == '/state':
            return self.send_json(200, state(args.get('sha', '')))
        if path == '/zayavki':
            try:
                return self.send_json(200, zayavki())
            except Exception as e:
                print(f'заявки не прочитались: {e}', flush=True)
                return self.send_json(500, {'error': 'не удалось прочитать заявки – попробуйте обновить'})
        if path == '/metrika':
            try:
                return self.send_json(200, metrika(args.get('since', '')))
            except Exception as e:
                print(f'метрика не прочиталась: {e}', flush=True)
                return self.send_json(500, {'error': 'не удалось прочитать Метрику – попробуйте обновить'})
        if path == '/promo':
            try:
                return self.send_json(200, {'promotions': ak_shop.promo_list()})
            except ak_shop.ShopError as e:
                return self.send_json(502, {'error': f'Магазин не отдал промокоды: {e}'})
            except Exception as e:  # сеть, разбор ответа
                print(f'промокоды не прочитались: {type(e).__name__}', flush=True)
                return self.send_json(502, {'error': 'Магазин не ответил – попробуйте обновить'})
        if path == '/file':
            p = args.get('path', '')
            if not allowed(p):
                return self.send_json(400, {'error': 'нельзя читать этот файл'})
            try:
                with _git_lock:
                    git('fetch', '--quiet', 'origin', BRANCH)
                    text = git('show', f'origin/{BRANCH}:{p}')
                return self.send_json(200, {'path': p, 'text': text})
            except RuntimeError as e:
                return self.send_json(404, {'error': str(e)})
        self.send_json(404, {'error': 'нет такого адреса'})

    def do_POST(self) -> None:
        path, _ = self.path_only()
        login = self.who()
        if not login:
            return self.send_json(401, {'error': 'Нужен вход в админку'})
        if path == '/metrika/refresh':
            try:
                code, body = metrika_refresh()
            except OSError as e:
                print(f'флаг обновления Метрики не создан: {e}', flush=True)
                return self.send_json(500, {'error': 'не удалось запустить обновление'})
            return self.send_json(code, body)
        if path == '/crm':
            size = int(self.headers.get('Content-Length') or 0)
            if size <= 0 or size > ak_crm.MAX_BODY:
                return self.send_json(413, {'error': 'слишком большая правка'})
            try:
                body = json.loads(self.rfile.read(size))
            except ValueError:
                return self.send_json(400, {'error': 'не разобрать запрос'})
            try:
                code, out = crm_change(body, login)
            except Exception as e:
                print(f'правка заказа не сохранилась: {e}', flush=True)
                return self.send_json(500, {'error': 'не удалось сохранить – попробуйте ещё раз'})
            return self.send_json(code, out)
        if path == '/promo':
            size = int(self.headers.get('Content-Length') or 0)
            if size <= 0 or size > PROMO_MAX_BODY:
                return self.send_json(413, {'error': 'слишком большая правка'})
            try:
                body = json.loads(self.rfile.read(size))
            except ValueError:
                return self.send_json(400, {'error': 'не разобрать запрос'})
            try:
                code, out = promo_change(body, login)
            except Exception as e:  # сеть, разбор ответа – в магазине могло и сохраниться: список покажет
                print(f'промокод не сохранился: {type(e).__name__}', flush=True)
                return self.send_json(502, {'error': 'Магазин не ответил – обновите список и проверьте'})
            return self.send_json(code, out)
        if path != '/commit':
            return self.send_json(404, {'error': 'нет такого адреса'})
        size = int(self.headers.get('Content-Length') or 0)
        if size <= 0 or size > MAX_BODY:
            return self.send_json(413, {'error': 'слишком большая правка'})
        try:
            body = json.loads(self.rfile.read(size))
            files = body['files']
            message = str(body.get('message') or 'правка из админки')[:200]
        except Exception:
            return self.send_json(400, {'error': 'не разобрать запрос'})
        if not isinstance(files, list) or not files or len(files) > MAX_FILES:
            return self.send_json(400, {'error': 'нечего сохранять'})
        for f in files:
            if not isinstance(f, dict) or not allowed(str(f.get('path', ''))):
                return self.send_json(400, {'error': f'нельзя менять файл {f.get("path")!r}'})
            if str(f['path']).endswith('.json') and 'base64' not in f:
                try:
                    json.loads(f.get('text', ''))
                except ValueError:
                    return self.send_json(400, {'error': f'данные {f["path"]} испорчены – правка не сохранена'})
        try:
            sha = save(files, message, login)
        except Exception as e:
            print(f'сохранение не прошло: {e}', flush=True)
            return self.send_json(500, {'error': 'не удалось сохранить – попробуйте ещё раз'})
        return self.send_json(200, {'sha': sha})


if __name__ == '__main__':
    ThreadingHTTPServer((BIND, PORT), Handler).serve_forever()
