"""Тест промокодов службы ak-save (передача в магазин): python3 docs/server/test_ak_save_promo.py"""
import importlib.util
import pathlib
import sys
import types
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE))

try:  # на маке библиотеки может не быть – для этих тестов шифрование не нужно
    import cryptography  # noqa: F401
except ImportError:
    for name in ('cryptography', 'cryptography.hazmat', 'cryptography.hazmat.primitives',
                 'cryptography.hazmat.primitives.ciphers', 'cryptography.hazmat.primitives.ciphers.aead'):
        sys.modules[name] = types.ModuleType(name)
    sys.modules['cryptography.hazmat.primitives.ciphers.aead'].AESGCM = object

spec = importlib.util.spec_from_file_location('ak_save', HERE / 'ak-save.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class PromoChange(unittest.TestCase):
    def test_create_update_delete(self):
        with mock.patch.object(m.ak_shop, 'promo_save', return_value='7') as save, mock.patch.object(m.ak_shop, 'promo_delete') as delete:
            self.assertEqual(m.promo_change({'promo': {'code': 'A1B'}}, 'admin'), (200, {'id': '7'}))
            save.assert_called_with(None, {'code': 'A1B', 'perCustomerLimit': 1, 'combineWithBonuses': False})
            self.assertEqual(m.promo_change({'id': '7', 'promo': {'code': 'A1B'}}, 'admin'), (200, {'id': '7'}))
            save.assert_called_with('7', {'code': 'A1B', 'perCustomerLimit': 1, 'combineWithBonuses': False})
            self.assertEqual(m.promo_change({'delete': '7'}, 'admin'), (200, {'deleted': '7'}))
            delete.assert_called_with('7')

    def test_brand_rules_cannot_be_lifted(self):
        with mock.patch.object(m.ak_shop, 'promo_save', return_value='8') as save:
            m.promo_change({'promo': {'code': 'A1B', 'perCustomerLimit': None, 'combineWithBonuses': True}}, 'admin')
            self.assertEqual(save.call_args.args[1], {'code': 'A1B', 'perCustomerLimit': 1, 'combineWithBonuses': False})

    def test_bad_body_and_shop_refusal(self):
        self.assertEqual(m.promo_change([], 'admin')[0], 400)
        self.assertEqual(m.promo_change({'promo': 'x'}, 'admin')[0], 400)
        self.assertEqual(m.promo_change({'id': 7, 'promo': {}}, 'admin')[0], 400)
        with mock.patch.object(m.ak_shop, 'promo_save', side_effect=m.ak_shop.ShopError('Промокод A1B уже есть')):
            self.assertEqual(m.promo_change({'promo': {'code': 'A1B'}}, 'admin'), (400, {'error': 'Промокод A1B уже есть'}))


if __name__ == '__main__':
    unittest.main()
