// Модель «Заявок» и «Продаж» админки: этап по умолчанию, статус продажи, «Вход» словами, «уже обращался».
import test from 'node:test';
import assert from 'node:assert/strict';
import { stageOf, saleStatusOf, entryOf, isPaid, splitSize, goodsLine, samePhone, rub } from '../src/v1/admin/orders-model.ts';

const o = (x = {}) => ({ num: '1', status: 'awaiting_payment', paidAt: null, items: [], phone: null, ...x });

test('этап: неоплаченный – «Новые», оплаченный – «Выполнено», ручной – главнее', () => {
  assert.equal(stageOf(o()), 'new');
  assert.equal(stageOf(o({ status: 'paid', paidAt: '2026-12-07T10:00:00Z' })), 'done');
  assert.equal(stageOf(o({ status: 'cancelled' })), 'lost');
  assert.equal(stageOf(o({ status: 'paid', crm: { stage: 'work' } })), 'work');
  assert.equal(isPaid(o({ status: 'shipped' })), true);
});

test('продажа: по умолчанию «Оплачен», «Доставлен» руками, статусы магазина', () => {
  assert.equal(saleStatusOf(o({ status: 'paid' })), 'paid');
  assert.equal(saleStatusOf(o({ status: 'shipped' })), 'sent');
  assert.equal(saleStatusOf(o({ status: 'settled' })), 'delivered');
  assert.equal(saleStatusOf(o({ status: 'paid', crm: { status: 'delivered' } })), 'delivered');
});

test('вход словами', () => {
  assert.equal(entryOf('Google поиск'), 'Google поиск');
  assert.equal(entryOf(null), 'Прямой заход');
  assert.equal(entryOf('Метка: ig'), 'Instagram (метка ig)');
  assert.equal(entryOf('Метка: spring'), 'Метка в ссылке: spring');
});

test('товары, размер и «уже обращался»', () => {
  assert.deepEqual(splitSize('Худи Black, размер L'), { title: 'Худи Black', size: 'L' });
  assert.equal(goodsLine(o({ items: [{ title: 'Худи Black, размер L', qty: 2, price: 1 }, { title: 'Парфюм', qty: 1, price: 1 }] })), 'Худи Black, L × 2; Парфюм');
  const a = o({ num: '1', phone: '+7 (913) 000-11-22' });
  const b = o({ num: '2', phone: '89130001122' });
  assert.deepEqual(samePhone(a, [a, b, o({ num: '3', phone: '123' })]).map((x) => x.num), ['2']);
  assert.equal(rub(19600), '19 600 ₽');
});
