"""Работа с заказами из админки ALEX KROWN (с 11.12.2026): этап заявки на доске, статус продажи,
комментарии и история изменений.

Заказы живут в базе магазина, служба ak-save их только читает (файл таймера ak-zayavki). То, что
менеджер делает в админке – двигает карточку, ставит «Доставлен», пишет комментарий, – лежит
отдельно, в /opt/ak-save/crm.json, по номеру заказа. Админка получает это вместе с заказами
(поле crm) и сама решает этап по умолчанию: оплаченный заказ – «Выполнено» с отметкой «Оплачен»,
продажа – «Оплачен» (выигран).

Что можно записать – белый список ниже; номер заказа должен быть в текущем списке заказов.
"""
import json
import os
import threading
import time

CRM = os.environ.get('AK_CRM', '/opt/ak-save/crm.json')

STAGES = {'new': 'Новые', 'work': 'В работе', 'done': 'Выполнено', 'lost': 'Отказ'}
STATUSES = {'paid': 'Оплачен', 'sent': 'Отправлен', 'delivered': 'Доставлен', 'return': 'Возврат', 'cancelled': 'Отменён'}
MAX_TEXT = 2000
MAX_LIST = 200
MAX_BODY = 16 * 1024

_lock = threading.Lock()


def load(path: str | None = None, strict: bool = False) -> dict:
    """Записи по заказам. Файла нет – пусто. Файл битый или не читается: для показа – пусто (заказы
    должны открываться всегда), для записи (strict) – ошибка, чтобы apply отложил битый файл в сторону."""
    try:
        with open(path or CRM, encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        if strict:
            raise
        print(f'crm.json не прочитался, показываю заказы без правок: {e}', flush=True)
        return {}
    return data if isinstance(data, dict) else {}


def _write(data: dict, path: str) -> None:
    tmp = path + '.tmp'
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)  # внутри телефоны и комментарии – только службе
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def _load_for_write(path: str) -> dict:
    """Битый файл не мешает работать: откладываем его рядом (.broken-<время>) и начинаем заново."""
    try:
        return load(path, strict=True)
    except ValueError:
        aside = f'{path}.broken-{time.strftime("%Y%m%d-%H%M%S")}'
        os.replace(path, aside)
        print(f'crm.json был испорчен – отложен в {aside}', flush=True)
        return {}


def _push(entry: dict, key: str, item: dict) -> None:
    items = entry.setdefault(key, [])
    items.append(item)
    del items[:-MAX_LIST]


def apply(body, login: str, known: set[str], path: str | None = None, now: float | None = None) -> tuple[int, dict]:
    """Одна правка: {num, kind: stage|status|test|comment, value}. Ответ – код и запись заказа."""
    if not isinstance(body, dict):
        return 400, {'error': 'не разобрать запрос'}
    num = str(body.get('num', '')).strip()
    kind = body.get('kind')
    value = body.get('value')
    if not num or num not in known:
        return 404, {'error': 'такого заказа нет в списке – обновите страницу'}
    at = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(now))
    p = path or CRM
    with _lock:
        data = _load_for_write(p)
        entry = data.get(num) if isinstance(data.get(num), dict) else {}
        if kind == 'stage':
            if value not in STAGES:
                return 400, {'error': 'нет такого этапа'}
            entry['stage'] = value
            _push(entry, 'log', {'at': at, 'who': login, 'text': f'Этап: {STAGES[value]}'})
        elif kind == 'status':
            if value not in STATUSES:
                return 400, {'error': 'нет такого статуса'}
            entry['status'] = value
            if value == 'delivered':
                entry['deliveredAt'] = at
            else:
                entry.pop('deliveredAt', None)
            _push(entry, 'log', {'at': at, 'who': login, 'text': f'Статус: {STATUSES[value]}'})
        elif kind == 'test':
            # тестовый заказ (владелец 13.12.2026: «убери тесты»): админка прячет его из «Заявок», «Продаж» и выручки;
            # в базе магазина заказ остаётся – отметку можно снять
            if not isinstance(value, bool):
                return 400, {'error': 'нужно да или нет'}
            if value:
                entry['test'] = True
            else:
                entry.pop('test', None)
            _push(entry, 'log', {'at': at, 'who': login, 'text': 'Отмечен как тестовый' if value else 'Снята отметка «тестовый»'})
        elif kind == 'comment':
            text = str(value or '').strip()[:MAX_TEXT]
            if not text:
                return 400, {'error': 'пустой комментарий'}
            _push(entry, 'comments', {'at': at, 'who': login, 'text': text})
        else:
            return 400, {'error': 'нельзя менять это поле'}
        entry['at'] = at
        data[num] = entry
        _write(data, p)
    return 200, {'num': num, 'crm': entry}


def merge(orders: list, path: str | None = None) -> list:
    """К каждому заказу – то, что с ним делали в админке (поле crm), если делали."""
    data = load(path)
    for o in orders:
        entry = data.get(str(o.get('num')))
        if isinstance(entry, dict):
            o['crm'] = entry
    return orders
