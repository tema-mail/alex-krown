"""Тесты ak_crm: белый список, неизвестный заказ, «Доставлен» с датой, комментарии, слияние с заказами."""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import ak_crm  # noqa: E402


class Crm(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, 'crm.json')
        self.known = {'101', '102'}

    def ap(self, body, now=1765440000):
        return ak_crm.apply(body, 'admin', self.known, path=self.path, now=now)

    def test_stage_and_log(self):
        code, out = self.ap({'num': '101', 'kind': 'stage', 'value': 'work'})
        self.assertEqual(code, 200)
        self.assertEqual(out['crm']['stage'], 'work')
        self.assertEqual(out['crm']['log'][-1]['text'], 'Этап: В работе')
        self.assertEqual(json.load(open(self.path))['101']['stage'], 'work')

    def test_rejects(self):
        self.assertEqual(self.ap({'num': '999', 'kind': 'stage', 'value': 'work'})[0], 404)
        self.assertEqual(self.ap({'num': '101', 'kind': 'stage', 'value': 'oops'})[0], 400)
        self.assertEqual(self.ap({'num': '101', 'kind': 'total', 'value': 1})[0], 400)
        self.assertEqual(self.ap({'num': '101', 'kind': 'comment', 'value': '   '})[0], 400)
        self.assertEqual(self.ap([1, 2])[0], 400)
        self.assertFalse(os.path.exists(self.path))

    def test_delivered_date(self):
        _, out = self.ap({'num': '102', 'kind': 'status', 'value': 'delivered'})
        self.assertEqual(out['crm']['deliveredAt'], '2025-12-11T08:00:00Z')
        _, out = self.ap({'num': '102', 'kind': 'status', 'value': 'return'})
        self.assertNotIn('deliveredAt', out['crm'])
        self.assertEqual([x['text'] for x in out['crm']['log']], ['Статус: Доставлен', 'Статус: Возврат'])

    def test_comment_and_merge(self):
        self.ap({'num': '101', 'kind': 'comment', 'value': 'перезвонить в 18:00'})
        orders = ak_crm.merge([{'num': 101}, {'num': 102}], path=self.path)
        self.assertEqual(orders[0]['crm']['comments'][0]['text'], 'перезвонить в 18:00')
        self.assertEqual(orders[0]['crm']['comments'][0]['who'], 'admin')
        self.assertNotIn('crm', orders[1])

    def test_broken_file(self):
        open(self.path, 'w').write('{битый')
        self.assertEqual(ak_crm.merge([{'num': 101}], path=self.path), [{'num': 101}])
        code, out = self.ap({'num': '101', 'kind': 'stage', 'value': 'lost'})
        self.assertEqual(code, 200)
        self.assertTrue(any(n.startswith('crm.json.broken-') for n in os.listdir(self.dir)))
        self.assertEqual(oct(os.stat(self.path).st_mode & 0o777), '0o600')

    def test_test_flag(self):
        self.assertEqual(self.ap({'num': '101', 'kind': 'test', 'value': 'да'})[0], 400)
        _, out = self.ap({'num': '101', 'kind': 'test', 'value': True})
        self.assertTrue(out['crm']['test'])
        self.assertEqual(out['crm']['log'][-1]['text'], 'Отмечен как тестовый')
        _, out = self.ap({'num': '101', 'kind': 'test', 'value': False})
        self.assertNotIn('test', out['crm'])

    def test_no_file(self):
        self.assertEqual(ak_crm.merge([{'num': 1}], path=os.path.join(self.dir, 'nope.json')), [{'num': 1}])


if __name__ == '__main__':
    unittest.main()
