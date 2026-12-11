"""Тест адресов Метрики службы ak-save: python3 docs/server/test_ak_save_metrika.py"""
import fcntl
import importlib.util
import json
import os
import pathlib
import tempfile
import unittest

HERE = pathlib.Path(__file__).parent

try:  # на маке библиотеки может не быть – для этих тестов шифрование не нужно
    import cryptography  # noqa: F401
except ImportError:
    import sys
    import types
    for name in ('cryptography', 'cryptography.hazmat', 'cryptography.hazmat.primitives',
                 'cryptography.hazmat.primitives.ciphers', 'cryptography.hazmat.primitives.ciphers.aead'):
        sys.modules[name] = types.ModuleType(name)
    sys.modules['cryptography.hazmat.primitives.ciphers.aead'].AESGCM = object


def load(tmp: str):
    os.environ['AK_METRIKA'] = os.path.join(tmp, 'out', 'metrika.json')
    os.environ['AK_METRIKA_FLAG'] = os.path.join(tmp, 'refresh', 'flag')
    os.makedirs(os.path.join(tmp, 'out'))
    os.makedirs(os.path.join(tmp, 'refresh'))
    spec = importlib.util.spec_from_file_location('ak_save', HERE / 'ak-save.py')
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class Metrika(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.m = load(self.tmp)

    def test_otdaet_itog_i_status(self):
        json.dump({'fetched_at': 'x', 'views': {'ind:month': '<b>1</b>'}}, open(self.m.METRIKA, 'w'))
        d = self.m.metrika()
        self.assertEqual(d['views']['ind:month'], '<b>1</b>')
        self.assertFalse(d['running'])

    def test_tot_zhe_itog_korotko(self):
        json.dump({'fetched_at': '2026-12-11T05:30', 'views': {'ind:month': '<b>1</b>'}}, open(self.m.METRIKA, 'w'))
        d = self.m.metrika('2026-12-11T05:30')
        self.assertTrue(d['same'])
        self.assertNotIn('views', d)
        self.assertIn('views', self.m.metrika('2026-12-10T05:30'))

    def test_knopka_kladet_flag_i_ne_chashe_pauzy(self):
        code, body = self.m.metrika_refresh(now=1000.0)
        self.assertEqual(code, 202)
        self.assertTrue(os.path.exists(self.m.METRIKA_FLAG))
        os.remove(self.m.METRIKA_FLAG)  # служба сняла флаг
        code, body = self.m.metrika_refresh(now=1000.0 + 10)  # через 10 с – пауза, честно, без «идёт»
        self.assertEqual(code, 429)
        self.assertFalse(os.path.exists(self.m.METRIKA_FLAG))
        os.utime(self.m.METRIKA_FLAG + '.last', (1000, 1000))
        self.m.metrika_refresh(now=1000.0 + self.m.METRIKA_PAUSE + 1)
        self.assertTrue(os.path.exists(self.m.METRIKA_FLAG))

    def test_staryi_flag_ne_idet_i_bityi_itog(self):
        open(self.m.METRIKA_FLAG, 'w').close()
        os.utime(self.m.METRIKA_FLAG, (1, 1))  # служба флаг не забрала давно
        self.assertFalse(self.m.metrika()['running'])
        open(self.m.METRIKA, 'w').write('[1,2')
        d = self.m.metrika()
        self.assertEqual(d['views'], {})
        self.assertIn('повреждён', d['last_error'])

    def test_idet_sbor_po_zamku(self):
        json.dump({'views': {}}, open(self.m.METRIKA, 'w'))
        with open(os.path.join(self.tmp, 'out', '.ak-metrika.lock'), 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertTrue(self.m.metrika()['running'])
        self.assertFalse(self.m.metrika()['running'])


if __name__ == '__main__':
    unittest.main()
