"""Тест сборщика Метрики: заказы магазина → база заявок EV. python3 scripts/test_ak_metrika.py"""
import importlib.util
import json
import os
import pathlib
import sqlite3
import tempfile
import unittest

TMP = tempfile.mkdtemp()
os.environ['AK_METRIKA_OUT'] = os.path.join(TMP, 'metrika.json')
spec = importlib.util.spec_from_file_location('ak_metrika', pathlib.Path(__file__).parent / 'ak-metrika.py')
ak = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ak)


class Leads(unittest.TestCase):
    def test_istochniki(self):
        self.assertEqual(ak.source_to_ref('Яндекс поиск'), ('https://yandex.ru/', ''))
        self.assertEqual(ak.source_to_ref('Google поиск'), ('https://www.google.com/', ''))
        self.assertEqual(ak.source_to_ref('Метка: ig'), ('', 'ig'))
        self.assertEqual(ak.source_to_ref('Прямой заход'), ('', ''))
        self.assertEqual(ak.source_to_ref(''), ('', ''))

    def test_baza_kak_u_ev(self):
        z = os.path.join(TMP, 'zayavki.json')
        json.dump([{'placedAt': '2026-12-10T06:53:18Z', 'source': 'Яндекс поиск', 'page': '/catalog/man/'},
                   {'placedAt': '2026-12-07T16:26:31Z', 'source': 'Метка: ig', 'page': None},
                   {'placedAt': None}], open(z, 'w'))
        db = pathlib.Path(TMP, 'leads.db')
        self.assertEqual(ak.build_leads_db(z, db), 2)
        with sqlite3.connect(db) as c:
            rows = c.execute('SELECT id, created_at, page, referrer, utm FROM leads ORDER BY id').fetchall()
        self.assertEqual(rows[0], (1, '2026-12-07 16:26:31', '/checkout', '', 'ig'))  # раньше – меньший id
        self.assertEqual(rows[1], (2, '2026-12-10 06:53:18', '/catalog/man/', 'https://yandex.ru/', ''))

    def test_prodazhi(self):
        orders = [{'paidAt': '2026-12-01T21:30:00Z', 'total': 5000},   # 2 декабря по Москве
                  {'paidAt': '2026-11-30T10:00:00Z', 'total': 3000},
                  {'paidAt': None, 'total': 9999}]                        # не оплачен – не продажа
        self.assertEqual(ak.sales(orders, '2026-12-02', '2026-12-10', 'Europe/Moscow'), {'n': 1, 'sum': 5000.0})
        self.assertEqual(ak.sales(orders, '2026-11-01', '2026-11-30', 'Europe/Moscow'), {'n': 1, 'sum': 3000.0})
        html = ak.sales_html({'n': 2, 'sum': 8000.0}, 400, {'n': 1, 'sum': 3000.0}, 200)
        self.assertIn('8\u00a0000\u00a0₽', html)
        self.assertIn('▲ +100%', html)          # продаж вдвое больше
        self.assertIn('0,50%', html)            # 2 из 400 визитов
        views = {'ind:month': '<p>x</p>' + ak.SVODKA + '</section>'}
        ak.add_sales(views, {'tz': 'Europe/Moscow', 'periods': {'month': {'date1': '2026-11-01', 'date2': '2026-12-10', 'summary': {'visits': 100}}}}, orders)
        self.assertLess(views['ind:month'].index('aria-label="Продажи"'), views['ind:month'].index('aria-label="Сводка"'))

    def test_net_fayla_zakazov(self):
        self.assertEqual(ak.build_leads_db('', pathlib.Path(TMP, 'pusto.db')), 0)


if __name__ == '__main__':
    unittest.main()
