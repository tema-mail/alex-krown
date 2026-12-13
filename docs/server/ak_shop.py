"""Статус доставки из админки сайта – в магазин (13.12.2026, владелец: «делай» на «статусы доставки не проставляются»).

Менеджер ставит в карточке продажи «Отправлен» или «Доставлен» (ak_crm.py, crm.json). Баллы покупателю магазин
начисляет по своему статусу заказа (delivered), поэтому служба ak-save тем же ходом отмечает заказ в магазине
штатными действиями его админки: POST /api/admin/orders/<id>/ship и …/deliver. Ходит под служебным входом
сотрудника-робота (роль владельца, без приложения 2FA): почта и пароль – в файле AK_SHOP_ROBOT (две строки, 600,
владелец aksave), в журнал и ответы не попадают.

Возвраты и отмены сюда не идут – это деньги, они делаются в админке магазина.
Ошибка магазина правку в crm.json не отменяет: админка показывает, что магазин ответил.
"""
import json
import os
import threading
import urllib.error
import urllib.request

API = os.environ.get('AK_SHOP_API', 'https://admin.alex-krown.com')
ROBOT = os.environ.get('AK_SHOP_ROBOT', '/opt/ak-save/shop-robot')
COOKIE = '__Host-staff'
PAID = {'paid', 'shipped', 'delivered', 'settled'}

_lock = threading.Lock()
_session = {'cookie': ''}


class ShopError(Exception):
    """Ответ магазина, понятный человеку."""


def _call(path: str, body: dict, cookie: str = '') -> tuple[int, dict, str]:
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), method='POST', headers={
        'Content-Type': 'application/json', 'Origin': API, **({'Cookie': f'{COOKIE}={cookie}'} if cookie else {}),
    })
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            code, raw, headers = r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        code, raw, headers = e.code, e.read(), e.headers
    try:
        out = json.loads(raw or b'{}')
    except ValueError:
        out = {}
    got = ''
    for h in headers.get_all('Set-Cookie') or []:
        if h.startswith(COOKIE + '='):
            got = h.split(';', 1)[0].split('=', 1)[1]
    return code, out if isinstance(out, dict) else {}, got


def _login() -> str:
    try:
        email, password = [x.strip() for x in open(ROBOT, encoding='utf-8').read().splitlines()[:2]]
    except (OSError, ValueError):
        raise ShopError('служебный вход в магазин не настроен')
    code, out, cookie = _call('/api/admin/login', {'email': email, 'password': password, 'remember': True})
    if code != 200 or out.get('next') != 'done' or not cookie:
        raise ShopError('магазин не пустил служебный вход')
    return cookie


def _act(order_id: str, action: str) -> None:
    """Одно действие с повторным входом, если сессия истекла."""
    with _lock:
        for attempt in (1, 2):
            if not _session['cookie']:
                _session['cookie'] = _login()
            code, out, _ = _call(f'/api/admin/orders/{order_id}/{action}', {}, _session['cookie'])
            if code == 401 and attempt == 1:
                _session['cookie'] = ''
                continue
            if code == 200:
                return
            raise ShopError(str(out.get('message') or f'ответ {code}'))


def steps(status: str, value: str) -> list[str]:
    """Какие действия магазина нужны, чтобы заказ со статусом status стал «отправлен» / «доставлен»."""
    if status not in PAID:
        return []
    if value == 'sent':
        return ['ship'] if status == 'paid' else []
    if value == 'delivered':
        return {'paid': ['ship', 'deliver'], 'shipped': ['deliver']}.get(status, [])
    return []


def sync(order: dict, value: str) -> dict | None:
    """Отметить заказ в магазине. None – магазину делать нечего; иначе {ok, message} для админки."""
    todo = steps(str(order.get('status') or ''), value)
    # нет файла входа робота – связка не включена: статус живёт только в админке сайта, как до 13.12.2026
    if not todo or not order.get('id') or not os.path.exists(ROBOT):
        return None
    try:
        for i, action in enumerate(todo):
            try:
                _act(str(order['id']), action)
            except ShopError:
                # статус в zayavki.json отстаёт до минуты: заказ мог уже уйти в доставку – тогда «ship» откажет,
                # а «deliver» пройдёт; в остальных случаях ошибка магазина – ответ админке
                if action == 'ship' and todo[i + 1:] == ['deliver']:
                    continue
                raise
    except ShopError as e:
        return {'ok': False, 'message': f'Магазин не отметил заказ: {e}'}
    except Exception as e:  # сеть, разбор ответа (http.client.HTTPException) – статус в админке уже сохранён
        print(f'магазин недоступен: {type(e).__name__}', flush=True)
        return {'ok': False, 'message': 'Магазин не ответил – статус в админке сохранён, отметку в магазине повторите позже'}
    return {'ok': True, 'message': 'В магазине заказ отмечен: ' + ('доставлен' if value == 'delivered' else 'отправлен')}
