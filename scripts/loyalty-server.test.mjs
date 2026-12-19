// Правила «Бонусов» → настройки сервера магазина: тот же перевод, что у выкладки стенда (deploy.sh, шаг 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serverSettings } from '../src/v1/loyalty-server.ts';

// Пример – правила, с которыми бой работал до 15.12.2026 (prod-settings.sh). Живой файл сюда не подставлять:
// владелец меняет «Бонусы» в админке, а тест с его цифрами валил бы боевую сборку (npm test в boevaya-avtovykladka).
test('перевод правил в настройки сервера: проценты – в сотые доли, рубли – в копейки', () => {
  const s = serverSettings({ signupBonus: 500, maxRedeemPercent: 30, paymentDays: 7, returnDays: 1, levels: [
    { id: 'silver', title: 'Silver', fromRub: 0, percent: 5 },
    { id: 'gold', title: 'Gold', fromRub: 50000, percent: 7 },
    { id: 'black', title: 'Black', fromRub: 150000, percent: 10 },
  ] });
  assert.deepEqual(s.tiers, { levels: [
    { id: 'silver', title: 'Silver', minSpend: '0', cashbackBp: '500' },
    { id: 'gold', title: 'Gold', minSpend: '5000000', cashbackBp: '700' },
    { id: 'black', title: 'Black', minSpend: '15000000', cashbackBp: '1000' },
  ], period: { kind: 'all' } });
  assert.deepEqual(s.bonus, { pointValue: '100', maxRedeemBp: '3000', expireAfterDays: null, signupBonus: '500', subscribeBonus: '0' });
  assert.deepEqual(s.orders, { paymentMinutes: 10080, returnDays: 1, baseCashbackBp: '500', paymentConfirmation: 'shop' });
});

test('текущий файл правил сайта переводится без ошибок, первый статус – с 0 ₽', () => {
  const s = serverSettings(JSON.parse(readFileSync(new URL('../src/data/v1/loyalty.json', import.meta.url), 'utf8')));
  assert.ok(s.tiers.levels.length > 0);
  assert.equal(s.tiers.levels[0].minSpend, '0');
  assert.equal(s.orders.baseCashbackBp, s.tiers.levels[0].cashbackBp);
});

test('новое название, процент с дробью и порог – в сотые доли и копейки', () => {
  const s = serverSettings({ signupBonus: 300, maxRedeemPercent: 25.5, paymentDays: 3, returnDays: 14,
    levels: [{ id: 'a', title: 'Старт', fromRub: 0, percent: 2.5 }, { id: 'b', title: 'VIP', fromRub: 99999.99, percent: 12 }] });
  assert.deepEqual(s.tiers.levels[1], { id: 'b', title: 'VIP', minSpend: '9999999', cashbackBp: '1200' });
  assert.equal(s.orders.baseCashbackBp, '250');
  assert.equal(s.bonus.maxRedeemBp, '2550');
  assert.equal(s.orders.paymentMinutes, 4320);
  assert.equal('autoAdvanceDays' in s.orders, false); // нет поля – выключено, в настройки сервера не пишется
  assert.equal(serverSettings({ signupBonus: 0, maxRedeemPercent: 0, paymentDays: 7, returnDays: 14, autoAdvanceDays: 3, levels: [{ id: 'a', title: 'A', fromRub: 0, percent: 3 }] }).orders.autoAdvanceDays, 3);
  assert.throws(() => serverSettings({ signupBonus: 0, maxRedeemPercent: 0, paymentDays: 7, returnDays: 14, autoAdvanceDays: 61, levels: [{ id: 'a', title: 'A', fromRub: 0, percent: 3 }] }));
});

test('скидка за сумму заказа: рубли – в копейки, проценты – в сотые доли; нет – в настройки не пишется; неверная – ошибка', () => {
  const base = { signupBonus: 0, maxRedeemPercent: 50, paymentDays: 7, returnDays: 14, levels: [{ id: 'a', title: 'A', fromRub: 0, percent: 3 }] };
  assert.deepEqual(serverSettings({ ...base, volumeDiscounts: [{ fromRub: 100000, percent: 7 }, { fromRub: 200000, percent: 10 }] }).orders.volumeDiscounts, [
    { fromKop: '10000000', bp: '700' },
    { fromKop: '20000000', bp: '1000' },
  ]);
  assert.equal('volumeDiscounts' in serverSettings(base).orders, false);
  assert.equal('volumeDiscounts' in serverSettings({ ...base, volumeDiscounts: [] }).orders, false);
  for (const bad of [[{ fromRub: 0, percent: 7 }], [{ fromRub: 100, percent: 0 }], [{ fromRub: 100, percent: 101 }], [{ fromRub: 100, percent: 5 }, { fromRub: 100, percent: 7 }], [{ fromRub: 0.001, percent: 5 }], [{ fromRub: 100, percent: 0.004 }]]) {
    assert.throws(() => serverSettings({ ...base, volumeDiscounts: bad }));
  }
});

test('без статусов и со сроком оплаты вне 1–7 дней – ошибка, а не тихая запись', () => {
  assert.throws(() => serverSettings({ signupBonus: 0, maxRedeemPercent: 0, paymentDays: 7, returnDays: 1, levels: [] }));
  assert.throws(() => serverSettings({ signupBonus: 0, maxRedeemPercent: 0, paymentDays: 10, returnDays: 1, levels: [{ id: 'a', title: 'A', fromRub: 0, percent: 1 }] }));
});
