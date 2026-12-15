"""Тесты ak_shop: какие действия магазина нужны и как связка переживает ответы магазина (без сети)."""
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))
import ak_shop  # noqa: E402


class Steps(unittest.TestCase):
    def test_steps(self):
        self.assertEqual(ak_shop.steps('paid', 'delivered'), ['ship', 'deliver'])
        self.assertEqual(ak_shop.steps('shipped', 'delivered'), ['deliver'])
        self.assertEqual(ak_shop.steps('delivered', 'delivered'), [])
        self.assertEqual(ak_shop.steps('paid', 'sent'), ['ship'])
        self.assertEqual(ak_shop.steps('shipped', 'sent'), [])
        self.assertEqual(ak_shop.steps('awaiting_payment', 'delivered'), [])
        self.assertEqual(ak_shop.steps('paid', 'return'), [])
        self.assertEqual(ak_shop.steps('paid', 'cancelled'), [])


class Sync(unittest.TestCase):
    def setUp(self):
        ak_shop._session['cookie'] = ''
        fd, self.robot = tempfile.mkstemp()
        os.write(fd, b'robot@example.com\nsecret\n')
        os.close(fd)
        self.patch = mock.patch.object(ak_shop, 'ROBOT', self.robot)
        self.patch.start()
        self.calls = []
        self.sent = []

    def tearDown(self):
        self.patch.stop()
        os.unlink(self.robot)

    def fake(self, answers):
        def call(path, body, cookie='', method='POST'):
            self.calls.append((path, cookie))
            self.sent.append((method, path, body))
            return answers.pop(0)
        return mock.patch.object(ak_shop, '_call', side_effect=call)

    def test_paid_to_delivered(self):
        with self.fake([(200, {'ok': True, 'next': 'done'}, 'tok'), (200, {'result': 'ok'}, ''), (200, {'result': 'ok'}, '')]):
            out = ak_shop.sync({'id': '7', 'status': 'paid'}, 'delivered')
        self.assertTrue(out['ok'])
        self.assertEqual([c[0] for c in self.calls], ['/api/admin/login', '/api/admin/orders/7/ship', '/api/admin/orders/7/deliver'])
        self.assertEqual(self.calls[1][1], 'tok')

    def test_relogin_on_401(self):
        ak_shop._session['cookie'] = 'old'
        with self.fake([(401, {}, ''), (200, {'next': 'done'}, 'new'), (200, {}, '')]):
            out = ak_shop.sync({'id': '7', 'status': 'shipped'}, 'delivered')
        self.assertTrue(out['ok'])
        self.assertEqual(self.calls[2], ('/api/admin/orders/7/deliver', 'new'))

    def test_shop_refuses(self):
        with self.fake([(200, {'next': 'done'}, 'tok'), (409, {'message': 'Заказ отменяется'}, '')]):
            out = ak_shop.sync({'id': '7', 'status': 'paid'}, 'sent')
        self.assertFalse(out['ok'])
        self.assertIn('Заказ отменяется', out['message'])

    def test_stale_status_ship_refused_deliver_ok(self):
        with self.fake([(200, {'next': 'done'}, 'tok'), (409, {'message': 'только оплаченный'}, ''), (200, {}, '')]):
            out = ak_shop.sync({'id': '7', 'status': 'paid'}, 'delivered')
        self.assertTrue(out['ok'])

    def test_network_error_is_soft(self):
        import http.client
        with mock.patch.object(ak_shop, '_call', side_effect=http.client.IncompleteRead(b'')):
            out = ak_shop.sync({'id': '7', 'status': 'paid'}, 'sent')
        self.assertFalse(out['ok'])

    def test_bad_login_and_nothing_to_do(self):
        with self.fake([(200, {'next': 'mfa'}, '')]):
            out = ak_shop.sync({'id': '7', 'status': 'paid'}, 'sent')
        self.assertFalse(out['ok'])
        self.assertNotIn('secret', out['message'])
        self.assertIsNone(ak_shop.sync({'id': '7', 'status': 'awaiting_payment'}, 'delivered'))
        self.assertIsNone(ak_shop.sync({'id': '7', 'status': 'paid'}, 'return'))
        with mock.patch.object(ak_shop, 'ROBOT', '/nope/robot'):
            self.assertIsNone(ak_shop.sync({'id': '7', 'status': 'paid'}, 'delivered'))


class Promo(Sync):
    """Промокоды раздела «Бонусы»: методы и адреса API магазина, отказ – текстом магазина."""

    def test_list_with_relogin(self):
        ak_shop._session['cookie'] = 'old'
        with self.fake([(401, {}, ''), (200, {'next': 'done'}, 'new'), (200, {'promotions': [{'id': '3', 'code': 'WINTER20'}]}, '')]):
            self.assertEqual(ak_shop.promo_list(), [{'id': '3', 'code': 'WINTER20'}])
        self.assertEqual(self.sent[2], ('GET', '/api/admin/promotions', None))
        self.assertEqual(self.calls[2][1], 'new')

    def test_create_update_delete(self):
        promo = {'code': 'WINTER20', 'discount': {'kind': 'percent', 'percent': 20}}
        with self.fake([(200, {'next': 'done'}, 'tok'), (201, {'id': '5'}, ''), (200, {'id': '5'}, ''), (200, {'result': 'deleted'}, '')]):
            self.assertEqual(ak_shop.promo_save(None, promo), '5')
            self.assertEqual(ak_shop.promo_save('5', promo), '5')
            ak_shop.promo_delete('5')
        self.assertEqual([x[:2] for x in self.sent[1:]], [('POST', '/api/admin/promotions'), ('PUT', '/api/admin/promotions/5'), ('DELETE', '/api/admin/promotions/5')])
        self.assertEqual(self.sent[1][2], promo)

    def test_refusal_text_and_bad_id(self):
        with self.fake([(200, {'next': 'done'}, 'tok'), (409, {'error': 'promo.code_taken', 'message': 'Промокод WINTER20 уже есть'}, '')]):
            with self.assertRaisesRegex(ak_shop.ShopError, 'уже есть'):
                ak_shop.promo_save(None, {'code': 'WINTER20'})
        with self.assertRaisesRegex(ak_shop.ShopError, 'не найден'):
            ak_shop.promo_save('../orders/1', {})
        with self.assertRaisesRegex(ak_shop.ShopError, 'не найден'):
            ak_shop.promo_delete('1 OR 1')

    def test_no_robot(self):
        with mock.patch.object(ak_shop, 'ROBOT', '/nope/robot'):
            with self.assertRaisesRegex(ak_shop.ShopError, 'не настроена'):
                ak_shop.promo_list()


if __name__ == '__main__':
    unittest.main()
