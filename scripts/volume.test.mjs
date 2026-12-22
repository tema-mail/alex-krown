// Скидка за сумму заказа на сайте (src/v1/volume.ts) – то же правило, что у сервера магазина (shop-modules quote.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextVolumeStep, stepsOf, volumeDiscountFor, volumeOf, volumeStepFor } from '../src/v1/volume.ts';

const AK = stepsOf({ volumeDiscounts: [{ fromRub: 200000, percent: 10 }, { fromRub: 100000, percent: 7 }] });

test('пороги: по возрастанию, неверные отброшены; нет поля – пусто', () => {
  assert.deepEqual(AK.map((s) => s.fromRub), [100000, 200000]);
  assert.deepEqual(stepsOf({}), []);
  assert.deepEqual(stepsOf({ volumeDiscounts: [{ fromRub: 0, percent: 5 }, { fromRub: 10, percent: 0 }, { fromRub: 10, percent: 101 }] }), []);
});

test('ниже 100 000 – нет; ровно 100 000 – 7 %; 200 000 – 10 %; копейки – вниз, как на сервере', () => {
  assert.equal(volumeDiscountFor(99999.99, AK), 0);
  assert.equal(volumeStepFor(99999.99, AK), null);
  assert.equal(volumeDiscountFor(100000, AK), 7000);
  assert.equal(volumeDiscountFor(199999, AK), 13999.93);
  assert.equal(volumeDiscountFor(200000, AK), 20000);
  assert.equal(volumeDiscountFor(123456.78, AK), 8641.97); // 12 345 678 коп × 7 % = 864 197,46 → 864 197
  assert.equal(volumeDiscountFor(500000, []), 0);
});

test('следующий порог: сколько добрать; взят последний – null', () => {
  assert.deepEqual(nextVolumeStep(60000, AK), { step: { fromRub: 100000, percent: 7 }, leftRub: 40000 });
  assert.deepEqual(nextVolumeStep(150000.5, AK), { step: { fromRub: 200000, percent: 10 }, leftRub: 49999.5 });
  assert.equal(nextVolumeStep(250000, AK), null);
  assert.deepEqual(volumeOf(150000, AK), { percent: 7, rub: 10500, next: { step: { fromRub: 200000, percent: 10 }, leftRub: 50000 } });
});

test('живой файл правил читается: пороги – числа, не больше 5', () => {
  const steps = stepsOf(JSON.parse(readFileSync(new URL('../src/data/v1/loyalty.json', import.meta.url), 'utf8')));
  assert.ok(steps.length <= 5);
  for (const s of steps) assert.ok(s.fromRub > 0 && s.percent > 0);
});
