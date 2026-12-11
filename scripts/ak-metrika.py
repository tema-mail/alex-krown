"""Раздел «Метрика и каналы» ЛК ALEX KROWN – живой, кодом эталона EV SIBIR без переписывания.

Владелец 11.12.2026: «вот такая метрика нужна на каждом кабинете (evolutioncarservice.ru/admin/metrika)…
без подписок и нейронок: нажимаешь „Обновить“ – обновляется, а так данные раз в сутки сами».

Сбор, периоды и экран – модули EV (metrika, metrika_periods, metrika_report, metrika_view, metrika_view_ind,
gsc, ywm) как есть; здесь только подстановка: счётчик, цели, домен, заказы магазина вместо базы заявок EV
и выкладка всех вкладок в один JSON, который админка берёт у службы ak-save (GET /ak-save/metrika).

На сервере боя (firstvds-msk) запускает служба ak-metrika: таймер раз в сутки и флаг кнопки «Обновить»
(docs/server/ak-metrika.*). Окружение:
  EV_SERVER          папка модулей EV          (по умолчанию ~/Documents/ev-sibir/server)
  AK_METRIKA_OUT     итоговый JSON             (по умолчанию src/data/v1/analytics/metrika-live.json)
  AK_ZAYAVKI         заказы магазина           (файл таймера ak-zayavki; нет файла – блок заявок пустой)
  AK_METRIKA_FLAG    флаг кнопки «Обновить» – удаляется в начале запуска
  METRIKA_ENV        файл с YANDEX_METRIKA_TOKEN (только чтение), GSC_SA – ключ Search Console

На маке: SSL_CERT_FILE=$(python3 -c "import certifi;print(certifi.where())") python3 scripts/ak-metrika.py
"""

from __future__ import annotations

import fcntl
import json
import os
import pathlib
import re
import sqlite3
import sys
import datetime as dt

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_FILE = pathlib.Path(os.environ.get("AK_METRIKA_OUT", ROOT / "src/data/v1/analytics/metrika-live.json"))
OUT = OUT_FILE.parent
EV = pathlib.Path(os.environ.get("EV_SERVER", "~/Documents/ev-sibir/server")).expanduser()
ZAYAVKI = os.environ.get("AK_ZAYAVKI", "")
FLAG = os.environ.get("AK_METRIKA_FLAG", "")
COUNTER = 112281637
SITE = "https://alex-krown.com"
# Цели счётчика ALEX KROWN (автоцели Метрики) → роли целей эталона
GOAL_IDS = {"lead": 608727090, "phone_click": 608727120, "messenger_click": 608727153}

OUT.mkdir(parents=True, exist_ok=True)
LEAD_DB = OUT / "leads.db"
os.environ["LEAD_DB"] = str(LEAD_DB)
os.environ.setdefault("METRIKA_REPORT_CACHE", str(OUT / "metrika_report.json"))
sys.path.insert(0, str(EV))

import gsc  # noqa: E402
import metrika  # noqa: E402
import metrika_periods  # noqa: E402
import metrika_report  # noqa: E402
import metrika_view  # noqa: E402
import ywm  # noqa: E402

metrika.COUNTER = COUNTER
gsc.SITE = "sc-domain:alex-krown.com"
ywm.SITE = "alex-krown.com"


def _counter_info() -> tuple[str, dict]:
    tz = metrika.api(f"/management/v1/counter/{COUNTER}").get("counter", {}).get("time_zone_name") or "Europe/Moscow"
    return tz, dict(GOAL_IDS)


metrika.counter_info = _counter_info
# «сегодня / вчера» у заказов EV по умолчанию считает по Новосибирску – у ALEX KROWN время счётчика московское
_leads_live = metrika.leads_live
metrika.leads_live = lambda tz="Europe/Moscow": _leads_live(tz)


def source_to_ref(source: str) -> tuple[str, str]:
    """Источник заказа магазина («Яндекс поиск», «Метка: ig», «Прямой заход») → (referrer, utm) для EV."""
    s = (source or "").strip()
    low = s.lower()
    if low.startswith("метка"):
        return "", s.split(":", 1)[-1].strip() or s
    if "яндекс" in low or "yandex" in low:
        return "https://yandex.ru/", ""
    if "google" in low or "гугл" in low:
        return "https://www.google.com/", ""
    m = re.search(r"([a-z0-9-]+\.)+[a-z]{2,}", low)
    if m and "alex-krown" not in m.group(0):
        return f"https://{m.group(0)}/", ""
    return "", ""


def build_leads_db(zayavki_path: str, db_path: pathlib.Path) -> int:
    """Заказы и заявки магазина (файл ak-zayavki) → sqlite с таблицей leads, как у базы заявок EV
    (id, created_at в UTC «ГГГГ-ММ-ДД ЧЧ:ММ:СС», page, referrer, utm). Возвращает число строк."""
    orders = json.load(open(zayavki_path, encoding="utf-8")) if zayavki_path and os.path.exists(zayavki_path) else []
    tmp = db_path.with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    with sqlite3.connect(tmp) as conn:
        conn.execute("CREATE TABLE leads (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, page TEXT, referrer TEXT, utm TEXT)")
        rows = []
        for o in orders:
            at = o.get("placedAt")
            if not at:
                continue
            created = dt.datetime.strptime(at, "%Y-%m-%dT%H:%M:%SZ").strftime("%Y-%m-%d %H:%M:%S")
            ref, utm = source_to_ref(o.get("source") or "")
            rows.append((created, o.get("page") or "/checkout", ref, utm))
        rows.sort()  # id растёт со временем – EV берёт последнюю заявку по id
        conn.executemany("INSERT INTO leads (created_at, page, referrer, utm) VALUES (?,?,?,?)", rows)
    tmp.replace(db_path)
    return len(rows)


# Тексты эталона, которые у ALEX KROWN неверны: заявки – это заказы магазина (база боя), а не форма записи EV
FIXES = [
    ("Заявки с форм – все, из базы сайта.", "Заказы и заявки – все, из базы магазина."),
    ("Все заявки из базы сайта – форма записи и окно скидки.", "Все заказы и заявки из базы магазина – оформление заказа и формы."),
    # EV считает «прямо сейчас» при каждом показе, у нас разметка собирается при обновлении – так и пишем
    ("<b>Заявки с форм, прямо сейчас:</b>", "<b>Заказы и заявки на момент обновления:</b>"),
]


def load_orders(path: str) -> list:
    return json.load(open(path, encoding="utf-8")) if path and os.path.exists(path) else []


def sales(orders: list, d1: str, d2: str, tz: str) -> dict:
    """Продажи за дни d1..d2 (время счётчика): оплаченные заказы магазина – есть paidAt (эквайринг)."""
    from zoneinfo import ZoneInfo
    zone, n, total = ZoneInfo(tz), 0, 0.0
    a, b = dt.date.fromisoformat(d1), dt.date.fromisoformat(d2)
    for o in orders:
        if not o.get("paidAt"):
            continue
        day = dt.datetime.strptime(o["paidAt"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc).astimezone(zone).date()
        if a <= day <= b:
            n += 1
            total += float(o.get("total") or 0)
    return {"n": n, "sum": total}


def _num(v: float) -> str:
    return f"{round(v):,}".replace(",", "\u00a0")


def _delta(now: float, prev: float | None) -> str:
    if prev is None:
        return ""
    if not prev:
        return '<span class="mk-d">не с чем сравнить</span>' if now else '<span class="mk-d">0 и 0</span>'
    pct = (now - prev) / prev * 100
    cls, arrow = ("up", "▲") if pct >= 0 else ("down", "▼")
    return f'<span class="mk-d {cls}">{arrow} {"+" if pct >= 0 else "−"}{abs(round(pct))}%</span>'


def sales_html(cur: dict, visits: float | None, prev: dict | None = None, prev_visits: float | None = None) -> str:
    """Строка «Продажи» над сводкой EV (владелец 11.12.2026: «продажи – ключевой показатель интернет-магазина»)."""
    avg = cur["sum"] / cur["n"] if cur["n"] else 0
    pavg = (prev["sum"] / prev["n"] if prev and prev["n"] else 0) if prev else None
    cr = cur["n"] / visits * 100 if visits else None
    pcr = (prev["n"] / prev_visits * 100 if prev and prev_visits else None) if prev else None
    cr_txt = f"{cr:.2f}".replace(".", ",") + "%" if cr is not None else "–"
    cards = [
        ("Продажи – оплаченные заказы", _num(cur["n"]), _delta(cur["n"], prev["n"] if prev else None)),
        ("Выручка", f"{_num(cur['sum'])}\u00a0₽", _delta(cur["sum"], prev["sum"] if prev else None)),
        ("Средний чек", f"{_num(avg)}\u00a0₽" if cur["n"] else "–", _delta(avg, pavg) if cur["n"] else ""),
        ("Конверсия визитов в продажу", cr_txt, _delta(cr, pcr) if cr is not None and pcr is not None else ""),
    ]
    body = "".join(f'<div class="mk-kpi{" main" if i == 0 else ""}"><span class="mk-muted">{t}</span><b>{v}</b>{d}</div>'
                   for i, (t, v, d) in enumerate(cards))
    return (f'<section class="mk-kpis" aria-label="Продажи" style="margin-bottom:12px">{body}</section>')


SVODKA = '<section class="mk-kpis" aria-label="Сводка">'


def add_sales(views: dict, cache: dict, orders: list) -> None:
    """Вставляет строку «Продажи» в каждую вкладку: показатели – за период, сравнение – с прошлым периодом."""
    tz = cache.get("tz") or "Europe/Moscow"
    for key, p in (cache.get("periods") or {}).items():
        k = f"ind:{key}"
        if k in views and p.get("date1"):
            row = sales_html(sales(orders, p["date1"], p["date2"], tz), (p.get("summary") or {}).get("visits"))
            views[k] = views[k].replace(SVODKA, row + SVODKA, 1)
    for key, m in (cache.get("modes") or {}).items():
        k = f"cmp:{key}"
        if k in views and m.get("date1"):
            sm = m.get("summary") or {}
            row = sales_html(sales(orders, m["date1"], m["date2"], tz), (sm.get("now") or {}).get("visits"),
                             sales(orders, m["prev1"], m["prev2"], tz), (sm.get("prev") or {}).get("visits"))
            views[k] = views[k].replace(SVODKA, row + SVODKA, 1)


def render(cache: dict) -> dict:
    views = {}
    for key, *_ in metrika_periods.PERIODS:
        views[f"ind:{key}"] = metrika_view.render(cache, {"v": "ind", "p": key}, SITE)
    for key, *_ in metrika_report.MODES:
        views[f"cmp:{key}"] = metrika_view.render(cache, {"v": "cmp", "c": key}, SITE)
    for k, html in views.items():
        # обёртка <main> и скрипт кнопки – страницы EV; у нас раздел живёт внутри каркаса админки со своим скриптом
        html = html.replace(metrika_view.SCRIPT, "").replace("<main>", "", 1).replace("</main>", "", 1)
        # «· N мин назад» EV считает при каждом показе; у нас разметка собирается заранее – оставляем дату
        html = re.sub(r"(Данные на [0-9.]+, [0-9:]+) · [^<]+", r"\1", html)
        # ссылки на страницы сайта – на alex-krown.com (админка и сайт на одном домене, но так надёжнее)
        html = re.sub(r'href="(/(?!admin/)[^"]*)"', lambda m: f'href="{SITE}{m.group(1)}"', html)
        for a, b in FIXES:
            html = html.replace(a, b)
        views[k] = html
    return views


def main() -> int:
    with open(OUT / ".ak-metrika.lock", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("сбор уже идёт – второй не запускаю")
            return 0
        if FLAG:
            pathlib.Path(FLAG).unlink(missing_ok=True)  # кнопку нажали – флаг снят, служба не зациклится
        n = build_leads_db(ZAYAVKI, LEAD_DB)
        # --cached: только перерисовать из прошлой выгрузки, без запросов к API
        try:
            cache = metrika_report.load_cache() if "--cached" in sys.argv else metrika_report.refresh()
        except metrika.MetrikaError as e:
            cache = metrika_report.load_cache() or {}  # прежние цифры остаются, причина – в last_error
            print("сбой обновления:", e)
        if not cache.get("periods"):
            print("данных нет – итог не пишу, прежний остаётся")
            return 1
        out = {"fetched_at": cache.get("fetched_at"), "last_error": cache.get("last_error"),
               "errors": cache.get("errors") or [], "leads": n, "views": render(cache)}
        add_sales(out["views"], cache, load_orders(ZAYAVKI))
        tmp = OUT_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
        tmp.chmod(0o644)
        tmp.replace(OUT_FILE)
    p = (cache.get("periods") or {}).get("month") or {}
    s = p.get("summary") or {}
    print(f"обновлено {cache.get('fetched_at')}; заказов в базе {n}; месяц {p.get('date1')}…{p.get('date2')}: "
          f"визиты {s.get('visits')}, посетители {s.get('users')}, целевые {s.get('actions')}")
    for e in out["errors"]:
        print("  ошибка:", e)
    return 0


if __name__ == "__main__":
    sys.exit(main())
